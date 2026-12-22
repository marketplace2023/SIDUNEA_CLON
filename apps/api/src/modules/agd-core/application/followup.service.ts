import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  discrepancyRecord,
  receptionFollowup,
  type discrepancyAssignee,
  type discrepancyResolution,
} from "@repo/contracts/agd/followup";
import { contractEvidence } from "@repo/contracts/agd/setup";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";
import { isoTime } from "../../wms/index.js";
import { contractScope } from "./contracts.service.js";
import { requireAgd } from "./site.service.js";

const inboundFields = sql`i.id,i.code,i.status,i.row_version as "rowVersion",
  i.organization_id as "organizationId",${isoTime(sql`i.closed_at`)} as "closedAt"`;
const discrepancyFields = sql`d.id,d.code,l.line_no as "lineNo",d.kind,d.quantity::text,l.uom_code as uom,
  d.status,d.responsible,d.resolution,d.evidence_version_id as "evidenceVersionId",d.row_version as "rowVersion"`;
const inboundJoin = sql`join agd.deposit_contracts c on c.id=i.contract_id`;
const discrepancyJoin = sql`from agd.discrepancies d join agd.inbound_lines l on l.id=d.inbound_line_id`;
const evidence = sql`from docs.document_versions v join docs.documents d on d.id=v.document_id
  where d.organization_id=core.current_org() and v.organization_id=d.organization_id
    and d.type_code='AGD-AGD-DOC-INF-014' and v.status in ('en_revision','aprobado','normalizado')`;
type Order = {
  id: string;
  code: string;
  status: string;
  rowVersion: number;
  closedAt: string | null;
  organizationId: string;
};

@Injectable()
export class FollowupService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  followup(ctx: SessionContext, id: string) {
    return this.db.run(ctx, () => this.read(ctx, id));
  }

  evidence(ctx: SessionContext, search?: string) {
    requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select v.id,d.id as "documentId",d.title,v.version_no as version ${evidence}
          and position(lower(${search ?? ""}) in lower(d.title || ' ' || d.code))>0
        order by v.id desc limit 50
      `);
      return rows.map((row) => contractEvidence.parse(row));
    });
  }

  assign(
    ctx: SessionContext,
    id: string,
    version: number,
    input: z.output<typeof discrepancyAssignee>,
  ) {
    return this.changeDiscrepancy(ctx, id, version, "assigned", async () => {
      await this.db.tx().execute(sql`
        update agd.discrepancies set responsible=${input.responsible},status='en_analisis',
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
    });
  }

  resolve(
    ctx: SessionContext,
    id: string,
    version: number,
    input: z.output<typeof discrepancyResolution>,
  ) {
    return this.changeDiscrepancy(ctx, id, version, "resolved", async () => {
      const tx = this.db.tx();
      const document = await tx.execute<{ id: string }>(sql`
        select d.id ${evidence} and v.id=${input.evidenceVersionId} for share of v
      `);
      if (!document.rows[0])
        throw new AppError(
          422,
          "INVALID_EVIDENCE",
          "Selecciona una versión disponible de un acta de diferencias de tu organización.",
        );
      await tx.execute(sql`
        update agd.discrepancies set resolution=${input.resolution},evidence_version_id=${input.evidenceVersionId},
          resolved_by=${ctx.userId},status='resuelta',row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await tx.execute(sql`
        insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose,created_by)
        values (${ctx.orgId},${document.rows[0].id},'discrepancy',${id},'resolucion',${ctx.userId})
        on conflict do nothing
      `);
    });
  }

  close(ctx: SessionContext, id: string, version: number) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const order = await this.order(ctx, id, org);
      if (order.status === "cerrada") return this.read(ctx, id);
      assertVersion(order, version);
      if (order.status !== "recibida")
        throw new AppError(
          409,
          "INVALID_STATE",
          "La orden debe estar recibida para cerrarla.",
        );
      const tx = this.db.tx();
      const pending = await tx.execute(sql`
        select 1 ${discrepancyJoin} where l.inbound_order_id=${id}
          and d.responsible='por_determinar' and d.status<>'resuelta' limit 1
      `);
      if (pending.rowCount)
        throw new AppError(
          422,
          "UNASSIGNED_DISCREPANCIES",
          "Asigna un responsable o resuelve cada discrepancia antes de cerrar el ingreso.",
        );
      await tx.execute(sql`
        update agd.inbound_orders set status='cerrada',closed_at=clock_timestamp(),closed_by=${ctx.userId},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "agd.inbound.closed",
        entityType: "inbound_order",
        entityId: id,
        result: "ok",
      });
      return this.read(ctx, id);
    });
  }

  private changeDiscrepancy(
    ctx: SessionContext,
    id: string,
    version: number,
    action: "assigned" | "resolved",
    work: () => Promise<void>,
  ) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const parent = await this.db.tx().execute<{ id: string }>(sql`
        select l.inbound_order_id as id ${discrepancyJoin} where d.id=${id} and d.organization_id=${org}
      `);
      if (!parent.rows[0]) throw new AppError(404, "NOT_FOUND");
      const order = await this.order(ctx, parent.rows[0].id, org);
      if (order.status !== "recibida" && order.status !== "cerrada")
        throw new AppError(
          409,
          "INVALID_STATE",
          "La recepción debe estar confirmada.",
        );
      const tx = this.db.tx();
      const result = await tx.execute(
        sql`select ${discrepancyFields} ${discrepancyJoin} where d.id=${id} for update of d`,
      );
      const record = discrepancyRecord.parse(result.rows[0]);
      assertVersion(record, version);
      if (record.status === "resuelta")
        throw new AppError(
          409,
          "INVALID_STATE",
          "La discrepancia ya está resuelta.",
        );
      await work();
      await this.audit.record(ctx, {
        action: `agd.discrepancy.${action}`,
        entityType: "discrepancy",
        entityId: id,
        result: "ok",
      });
      const updated = await tx.execute(
        sql`select ${discrepancyFields} ${discrepancyJoin} where d.id=${id}`,
      );
      return discrepancyRecord.parse(updated.rows[0]);
    });
  }

  private async read(ctx: SessionContext, id: string) {
    const order = await this.order(ctx, id);
    if (order.status !== "recibida" && order.status !== "cerrada")
      throw new AppError(404, "NOT_FOUND");
    const { rows } = await this.db.tx().execute(sql`
      select ${discrepancyFields} ${discrepancyJoin} where l.inbound_order_id=${id} order by l.line_no,d.id
    `);
    const discrepancies = rows.map((row) => {
      const record = discrepancyRecord.parse(row);
      if (order.organizationId !== ctx.orgId) record.evidenceVersionId = null;
      return record;
    });
    return receptionFollowup.parse({ ...order, discrepancies });
  }

  private async order(ctx: SessionContext, id: string, owner?: string) {
    const { rows } = await this.db.tx().execute<Order>(sql`
      select ${inboundFields} from agd.inbound_orders i ${inboundJoin}
      where i.id=${id} and ${contractScope(ctx)}
        ${owner ? sql`and i.organization_id=${owner} for update of i` : sql``}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }
}
