import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  site,
  siteSetup,
  type siteInput,
  type siteEdit,
} from "@repo/contracts/agd/setup";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";

export const caracasDay = sql`(clock_timestamp() at time zone 'America/Caracas')::date`;
export function requireAgd(ctx: SessionContext) {
  if (ctx.orgKind !== "agd" || !ctx.orgId) throw new AppError(403, "FORBIDDEN");
  return ctx.orgId;
}

const reserved = sql`coalesce((select sum(l.expected_qty) from agd.deposit_contracts c
  join agd.inbound_orders i on i.contract_id=c.id and i.status in ('autorizada','en_recepcion')
  join agd.inbound_lines l on l.inbound_order_id=i.id where c.site_id=s.id),0)`;
const occupied = sql`coalesce((select sum(k.received_qty+k.adjusted_qty-k.released_qty)
  from agd.custody_records k join agd.deposit_contracts c on c.id=k.contract_id where c.site_id=s.id),0)`;

function eligibleAuthorization(day: ReturnType<typeof sql>) {
  return sql`
    from core.org_authorizations a join docs.document_versions v on v.id=a.document_version_id
    where a.organization_id=s.organization_id and a.recinto_id=s.recinto_id
      and a.status='vigente' and a.reviewed_by is not null and v.status='aprobado'
      and v.organization_id=a.organization_id and v.document_id=a.document_id
      and a.valid_from<=least(${caracasDay},${day}) and (a.valid_until is null or a.valid_until>=greatest(${caracasDay},${day}))
      and (v.valid_from is null or v.valid_from<=least(${caracasDay},${day}))
      and (v.valid_until is null or v.valid_until>=greatest(${caracasDay},${day}))
  `;
}

export type LockedSite = {
  id: string;
  recintoId: string;
  recintoName: string;
  capacityUom: string;
  rowVersion: number;
  active: boolean;
};

@Injectable()
export class SiteService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  list(ctx: SessionContext) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const facilities = await this.db.tx().execute(sql`
        select id,code,name from core.recintos where organization_id=${org} and kind='almacen' and active
          and id=coalesce(${ctx.recintoId ?? null}::uuid,id) order by name,id
      `);
      const sites = await this.rows(ctx);
      return siteSetup.parse({ facilities: facilities.rows, sites });
    });
  }

  create(ctx: SessionContext, body: z.output<typeof siteInput>) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const found = await tx.execute(sql`
        select id from core.recintos where id=${body.recintoId} and organization_id=${org} and kind='almacen' and active
          and id=coalesce(${ctx.recintoId ?? null}::uuid,id) for share
      `);
      if (!found.rowCount) throw new AppError(404, "NOT_FOUND");
      await this.checkUom(body.capacityUom);
      const { rows } = await tx.execute<{ id: string }>(sql`
        insert into agd.agd_sites(organization_id,recinto_id,capacity_units,capacity_uom,release_validity_hours,created_by)
        values(${org},${body.recintoId},${body.capacityUnits},${body.capacityUom},${body.releaseValidityHours ?? 24},${ctx.userId}) returning id
      `);
      const id = rows[0]!.id;
      await this.audit.record(ctx, {
        action: "agd.site.created",
        entityType: "agd_site",
        entityId: id,
        result: "ok",
      });
      return (await this.rows(ctx, id))[0]!;
    });
  }

  edit(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof siteEdit>,
  ) {
    return this.db.run(ctx, async () => {
      const current = await this.lock(ctx, id);
      assertVersion(current, expected);
      await this.checkUom(body.capacityUom);
      const tx = this.db.tx();
      const validation = await tx.execute<{
        fits: boolean;
        linked: boolean;
      }>(sql`
        select ${reserved}+${occupied}<=${body.capacityUnits}::numeric as fits,
          exists(select 1 from agd.deposit_contracts c where c.site_id=s.id and c.status in ('en_revision','vigente')) as linked
        from agd.agd_sites s where s.id=${id}
      `);
      const { fits, linked } = validation.rows[0]!;
      if (!fits)
        throw new AppError(
          422,
          "CAPACITY_EXCEEDED",
          "La capacidad no puede quedar por debajo de la ocupación y las reservas.",
        );
      if (linked && current.capacityUom !== body.capacityUom)
        throw new AppError(
          409,
          "INVALID_STATE",
          "La unidad está vinculada a contratos vigentes o en revisión.",
        );
      await tx.execute(sql`
        update agd.agd_sites set release_validity_hours=coalesce(${body.releaseValidityHours ?? null},release_validity_hours),capacity_units=${body.capacityUnits},capacity_uom=${body.capacityUom},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "agd.site.updated",
        entityType: "agd_site",
        entityId: id,
        result: "ok",
      });
      return (await this.rows(ctx, id))[0]!;
    });
  }

  async lock(ctx: SessionContext, id: string) {
    const org = requireAgd(ctx);
    const result = await this.db.tx().execute<LockedSite>(sql`
      select s.id,s.recinto_id as "recintoId",r.name as "recintoName",r.active,s.capacity_uom as "capacityUom",
        s.row_version as "rowVersion"
      from agd.agd_sites s join core.recintos r on r.id=s.recinto_id and r.organization_id=s.organization_id
      where s.id=${id} and s.organization_id=${org} and r.id=coalesce(${ctx.recintoId ?? null}::uuid,r.id)
      for update of s
    `);
    if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
    return result.rows[0];
  }

  async authorize(siteId: string, orderId: string) {
    const tx = this.db.tx();
    const date = sql`(i.expected_at at time zone 'America/Caracas')::date`;
    const result = await tx.execute<{ id: string }>(sql`
      select (select a.id ${eligibleAuthorization(date)} order by a.valid_from desc,a.id desc limit 1 for share of a,v) as id
      from agd.agd_sites s join core.recintos r on r.id=s.recinto_id and r.active
      join agd.inbound_orders i on i.id=${orderId} where s.id=${siteId} for share of r
    `);
    const authorizationId = result.rows[0]?.id;
    if (!authorizationId)
      throw new AppError(
        422,
        "SITE_NOT_AUTHORIZED",
        "El recinto requiere una habilitación vigente para la fecha prevista.",
      );
    const capacity = await tx.execute<{ fits: boolean }>(sql`
      select ${occupied}+${reserved}+(select sum(expected_qty) from agd.inbound_lines where inbound_order_id=${orderId})
        <=s.capacity_units as fits from agd.agd_sites s where s.id=${siteId}
    `);
    if (!capacity.rows[0]?.fits)
      throw new AppError(
        422,
        "CAPACITY_EXCEEDED",
        "La suma de este ingreso y las reservas supera la capacidad del recinto.",
      );
    return authorizationId;
  }

  async checkAdmission(siteId: string) {
    const result = await this.db.tx().execute<{ id: string }>(sql`
      select (select a.id ${eligibleAuthorization(caracasDay)}
        order by a.valid_from desc,a.id desc limit 1 for share of a,v) as id
      from agd.agd_sites s join core.recintos r on r.id=s.recinto_id and r.active
      where s.id=${siteId} for share of r
    `);
    if (!result.rows[0]?.id)
      throw new AppError(
        422,
        "SITE_NOT_AUTHORIZED",
        "El recinto necesita una habilitación vigente para recibir mercancía.",
      );
  }

  async checkReceivedCapacity(
    siteId: string,
    orderId: string,
    receiptId: string,
  ) {
    const result = await this.db.tx().execute<{ fits: boolean }>(sql`
      select ${occupied}+${reserved}
        -(select sum(expected_qty) from agd.inbound_lines where inbound_order_id=${orderId})
        +(select coalesce(sum(coalesce(b.quantity,a.quantity)),0) from wms.receipt_lines l
          join wms.receipt_counts a on a.receipt_line_id=l.id and a.attempt=1
          left join wms.receipt_counts b on b.receipt_line_id=l.id and b.attempt=2
          where l.receipt_id=${receiptId}) <=s.capacity_units as fits
      from agd.agd_sites s where s.id=${siteId}
    `);
    if (!result.rows[0]?.fits)
      throw new AppError(
        422,
        "CAPACITY_EXCEEDED",
        "Lo recibido más lo ocupado y los demás ingresos autorizados supera la capacidad.",
      );
  }

  private async checkUom(uom: string) {
    const result = await this.db
      .tx()
      .execute(sql`select 1 from core.uom where code=${uom}`);
    if (!result.rowCount)
      throw new AppError(
        422,
        "VALIDATION",
        "Selecciona una unidad del catálogo.",
      );
  }

  private async rows(ctx: SessionContext, id?: string) {
    const result = await this.db.tx().execute(sql`
      select s.id,s.recinto_id as "recintoId",r.name as "recintoName",s.release_validity_hours as "releaseValidityHours",s.capacity_units::text as "capacityUnits",
        s.capacity_uom as "capacityUom",${reserved}::text as "reservedUnits",
        ${occupied}::text as "occupiedUnits",s.row_version as "rowVersion",
        (r.active and exists(select 1 ${eligibleAuthorization(caracasDay)})) as authorized
      from agd.agd_sites s join core.recintos r on r.id=s.recinto_id
      where s.organization_id=${ctx.orgId} and r.id=coalesce(${ctx.recintoId ?? null}::uuid,r.id)
        and s.id=coalesce(${id ?? null}::uuid,s.id) order by r.name,s.id
    `);
    return result.rows.map((row) => site.parse(row));
  }
}
