import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  blindReceipt,
  countInput,
  type countList,
  type actCount,
} from "@repo/contracts/agd/reception";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { SequenceService, assertVersion } from "../../identity/index.js";

export function requireWarehouseActor(ctx: SessionContext) {
  if (ctx.orgKind !== "agd" || !ctx.orgId) throw new AppError(403, "FORBIDDEN");
  return ctx.orgId;
}
export const isoTime = (column: ReturnType<typeof sql>) =>
  sql`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
export const itemIsDiscrete = sql`m.uom_code in ('PAL','CAJ','UND')`;

type ReceiptRow = {
  id: string;
  code: string;
  warehouse: string;
  warehouseId: string;
  sourceId: string;
  status: z.output<typeof blindReceipt>["status"];
  rowVersion: number;
  depositorId: string;
  organizationId: string;
};
export type FinalCountLine = {
  receiptLineId: string;
  inboundLineId: string;
  itemId: string;
  lineNo: number;
  description: string;
  uom: string;
  blReference: string | null;
  cargoClass: string;
  expected: string;
  received: string;
  damaged: string;
  difference: string;
  first: z.output<typeof actCount>;
  second: z.output<typeof actCount> | null;
};

const fields = sql`r.id,r.code,r.status,r.warehouse_id as "warehouseId",r.source_id as "sourceId",w.name as warehouse,
  r.row_version as "rowVersion",r.organization_id as "organizationId",r.counterparty_org_id as "depositorId"`;
const counts = sql`left join wms.receipt_counts a on a.receipt_line_id=l.id and a.attempt=1
  left join wms.receipt_counts b on b.receipt_line_id=l.id and b.attempt=2`;
const needsRecount = sql`a.quantity<>l.expected_qty or a.damaged>0`;
const stage = sql`case when a.id is null then 'conteo' when b.id is null and (${needsRecount}) then 'reconteo' else 'completa' end`;

function scope(ctx: SessionContext) {
  return sql`r.organization_id=${requireWarehouseActor(ctx)} and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)`;
}

@Injectable()
export class ReceiptService {
  constructor(
    private readonly db: Database,
    private readonly sequence: SequenceService,
    private readonly audit: AuditWriter,
  ) {}

  async open(
    ctx: SessionContext,
    source: { id: string; recintoId: string; depositorId: string },
    warehouseId: string,
  ) {
    const org = requireWarehouseActor(ctx);
    const tx = this.db.tx();
    const warehouse = await tx.execute(sql`
      select id from wms.warehouses where id=${warehouseId} and organization_id=${org} and recinto_id=${source.recintoId} for share
    `);
    if (!warehouse.rowCount)
      throw new AppError(
        422,
        "WAREHOUSE_NOT_ELIGIBLE",
        "Selecciona un almacén del recinto de la orden.",
      );
    const receiptCode = await this.sequence.nextCode(org, "REC");
    const receipt = await tx.execute<{ id: string }>(sql`
      insert into wms.receipts(organization_id,counterparty_org_id,code,warehouse_id,source_id,created_by)
      values(${org},${source.depositorId},${receiptCode},${warehouseId},${source.id},${ctx.userId}) returning id
    `);
    const id = receipt.rows[0]!.id;
    const opened = await tx.execute(sql`
      with items as (
        insert into wms.items(organization_id,counterparty_org_id,sku,name,uom_code,cargo_class,created_by)
        select ${org},${source.depositorId},'ING-'||l.id,l.description,l.uom_code,l.cargo_class,${ctx.userId}
        from agd.inbound_lines l where l.inbound_order_id=${source.id} and l.cargo_class='general'
        returning id,sku
      )
      insert into wms.receipt_lines(organization_id,counterparty_org_id,receipt_id,source_line_id,line_no,item_id,expected_qty,created_by)
      select ${org},${source.depositorId},${id},l.id,l.line_no,m.id,l.expected_qty,${ctx.userId}
      from agd.inbound_lines l join items m on m.sku='ING-'||l.id where l.inbound_order_id=${source.id}
    `);
    const invalid = await tx.execute(
      sql`select 1 from agd.inbound_lines where inbound_order_id=${source.id} and cargo_class<>'general'`,
    );
    if (!opened.rowCount || invalid.rowCount)
      throw new AppError(
        422,
        "CARGO_NOT_SUPPORTED",
        "La recepción admite líneas con carga general.",
      );
    return id;
  }

  list(ctx: SessionContext, query: z.output<typeof countList>) {
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<ReceiptRow>(sql`
        select ${fields} from wms.receipts r join wms.warehouses w on w.id=r.warehouse_id
        where ${scope(ctx)} and r.status in ('abierta','contada')
          and (${query.cursor ?? null}::uuid is null or r.id<${query.cursor ?? null}::uuid)
        order by r.id desc limit ${query.limit + 1}
      `);
      const items = await Promise.all(
        rows.slice(0, query.limit).map((item) => this.blind(ctx, item)),
      );
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  get(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () =>
      this.blind(ctx, await this.find(ctx, id)),
    );
  }

  async photoEligibility(
    ctx: SessionContext,
    receiptId: string,
    lineId: string,
  ) {
    await this.db.run(ctx, async () => {
      const item = await this.find(ctx, receiptId);
      await this.countable(ctx, item, lineId);
    });
  }

  count(
    ctx: SessionContext,
    id: string,
    expectedVersion: number,
    body: z.output<typeof countInput>,
  ) {
    return this.db.run(ctx, async () => {
      const item = await this.find(ctx, id, true);
      assertVersion(item, expectedVersion);
      const line = await this.countable(ctx, item, body.lineId);
      if (line.stage !== body.stage)
        throw new AppError(
          409,
          "INVALID_STATE",
          "El conteo pendiente cambió. Actualiza la recepción.",
        );
      if (
        line.discrete &&
        [body.quantity, body.damaged].some(
          (quantity) => !Number.isInteger(Number(quantity)),
        )
      )
        throw new AppError(
          422,
          "VALIDATION",
          "Para esta unidad de manejo registra cantidades enteras.",
        );
      if (body.photoVersionIds.length) {
        const photos = await this.db.tx().execute(sql`
          select id from docs.document_versions where id=any(${photoArray(body.photoVersionIds)})
            and organization_id=${item.organizationId} and uploaded_by=${ctx.userId}
            and fields->>'receiptId'=${id} and fields->>'receiptLineId'=${body.lineId}
            and mime_type in ('image/jpeg','image/png') and status in ('normalizado','en_revision','aprobado') for share
        `);
        if (photos.rowCount !== body.photoVersionIds.length)
          throw new AppError(
            422,
            "INVALID_EVIDENCE",
            "Adjunta fotos disponibles de esta línea.",
          );
      }
      await this.db.tx().execute(sql`
        insert into wms.receipt_counts(organization_id,counterparty_org_id,receipt_line_id,attempt,quantity,damaged,counted_by,photo_version_ids,created_by)
        values(${item.organizationId},${item.depositorId},${body.lineId},${body.stage === "conteo" ? 1 : 2},
          ${body.quantity},${body.damaged},${ctx.userId},${photoArray(body.photoVersionIds)},${ctx.userId})
      `);
      const pending = await this.db.tx().execute(sql`
        select 1 from wms.receipt_lines l ${counts}
        where l.receipt_id=${id} and (a.id is null or ((${needsRecount}) and b.id is null)) limit 1
      `);
      await this.db.tx().execute(sql`
        update wms.receipts set status=${pending.rowCount ? "abierta" : "contada"},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action:
          body.stage === "conteo"
            ? "wms.receipt.counted"
            : "wms.receipt.recounted",
        entityType: "wms_receipt_line",
        entityId: body.lineId,
        result: "ok",
      });
      return this.blind(ctx, await this.find(ctx, id));
    });
  }

  async find(ctx: SessionContext, id: string, lock = false) {
    const { rows } = await this.db.tx().execute<ReceiptRow>(sql`
      select ${fields} from wms.receipts r join wms.warehouses w on w.id=r.warehouse_id
      where r.id=${id} and ${scope(ctx)} ${lock ? sql`for update of r` : sql``}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }

  async finalizedLines(receiptId: string) {
    const { rows } = await this.db.tx().execute<FinalCountLine>(sql`
      select l.id as "receiptLineId",l.source_line_id as "inboundLineId",m.id as "itemId",l.line_no as "lineNo",
        m.name as description,m.uom_code as uom,m.cargo_class as "cargoClass",source.bl_reference as "blReference",
        l.expected_qty::text as expected,coalesce(b.quantity,a.quantity)::text as received,
        coalesce(b.damaged,a.damaged)::text as damaged,(coalesce(b.quantity,a.quantity)-l.expected_qty)::text as difference,
        jsonb_build_object('quantity',a.quantity::text,'damaged',a.damaged::text,'photoVersionIds',a.photo_version_ids) as first,
        case when b.id is not null then jsonb_build_object(
          'quantity',b.quantity::text,'damaged',b.damaged::text,'photoVersionIds',b.photo_version_ids) end as second
      from wms.receipt_lines l join wms.items m on m.id=l.item_id join agd.inbound_lines source on source.id=l.source_line_id
      ${counts} where l.receipt_id=${receiptId} order by l.line_no
    `);
    return rows;
  }

  private async blind(ctx: SessionContext, item: ReceiptRow) {
    const result = await this.db.tx().execute(sql`
      select l.id,l.line_no as "lineNo",m.name as description,m.uom_code as uom,${stage} as stage,
        (${item.status === "abierta"} and (a.id is null or (b.id is null and (${needsRecount}) and a.counted_by<>${ctx.userId}))) as "canCount"
      from wms.receipt_lines l join wms.items m on m.id=l.item_id ${counts}
      where l.receipt_id=${item.id} order by l.line_no
    `);
    return blindReceipt.parse({ ...item, lines: result.rows });
  }

  private async countable(
    ctx: SessionContext,
    item: ReceiptRow,
    lineId: string,
  ) {
    if (item.status !== "abierta")
      throw new AppError(
        409,
        "INVALID_STATE",
        "La recepción ya no acepta conteos.",
      );
    const { rows } = await this.db.tx().execute<{
      stage: string;
      firstBy: string | null;
      discrete: boolean;
    }>(sql`
      select ${stage} as stage,a.counted_by as "firstBy",${itemIsDiscrete} as discrete
      from wms.receipt_lines l join wms.items m on m.id=l.item_id ${counts}
      where l.receipt_id=${item.id} and l.id=${lineId}
    `);
    const line = rows[0];
    if (!line) throw new AppError(404, "NOT_FOUND");
    if (line.stage === "completa")
      throw new AppError(
        409,
        "INVALID_STATE",
        "La línea ya tiene un conteo definitivo.",
      );
    if (line.stage === "reconteo" && line.firstBy === ctx.userId)
      throw new AppError(
        422,
        "SAME_PERSON",
        "Otra persona debe hacer el reconteo.",
      );
    return line;
  }
}

function photoArray(ids: string[]) {
  return sql`array[${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`,`,
  )}]::uuid[]`;
}
