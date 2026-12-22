import { definitions, auditFilter } from "./report-definitions.js";
import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import { history, reportInput } from "@repo/contracts/ops/reports";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { Outbox, type InternalEvent } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { hash, render, types } from "./report-files.js";
type Input = z.output<typeof reportInput>;
const scope = (ctx: SessionContext) =>
  sql`r.organization_id=core.current_org() and r.requested_by=core.current_user_id() and r.recinto_id is not distinct from ${ctx.recintoId ?? null}::uuid`;
@Injectable()
export class Reports extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }
  request(ctx: SessionContext, p: Input) {
    if (!ctx.orgId) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const cutoff = p.to ?? new Date().toISOString();
      if (
        Date.parse(cutoff) > Date.now() ||
        (p.from && Date.parse(p.from) > Date.parse(cutoff))
      )
        throw new AppError(
          422,
          "INVALID_STATE",
          "Revisa las fechas. El corte no puede estar en el futuro.",
        );
      const { id } = await this.one(
        sql`insert into ops.report_runs(organization_id,requested_by,recinto_id,definition_code,definition_version,parameters,cutoff_at,created_by) values(core.current_org(),core.current_user_id(),${ctx.recintoId ?? null},${p.code},${definitions[p.code].version},${JSON.stringify({ ...p, to: cutoff })}::jsonb,${cutoff},core.current_user_id()) returning id`,
      );
      await this.events.emit({
        name: "ops.report.requested",
        version: 1,
        organizationId: ctx.orgId!,
        aggregateType: "report_run",
        aggregateId: id,
        payload: { userId: ctx.userId },
      });
      await this.audit.record(ctx, {
        action: "report.request",
        entityType: "report_run",
        entityId: id,
        result: "ok",
      });
      return { id };
    });
  }
  list(ctx: SessionContext) {
    return this.db.run(ctx, async () =>
      history.parse(
        await this.rows(
          sql`select r.id,r.parameters,r.definition_version version,r.parameters->>'to' cutoff,r.data_hash hash,r.row_count count,r.error,case when r.status='listo' and f.files is null then 'caducado' else r.status end status,coalesce(f.files,'[]') files from ops.report_runs r left join lateral(select jsonb_agg(jsonb_build_object('id',id,'format',format,'expires',expires_at) order by format) files from ops.report_exports where run_id=r.id and expires_at>now()) f on true where ${scope(ctx)} order by r.created_at desc limit 50`,
        ),
      ),
    );
  }
  download(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const file = await this.one<{
        format: keyof typeof types;
        content: string;
        sha256: string;
      }>(
        sql`update ops.report_exports e set downloads=e.downloads+1 from ops.report_runs r where e.id=${id} and r.id=e.run_id and ${scope(ctx)} and r.status='listo' and e.expires_at>now() returning e.content,e.format,e.sha256`,
      );
      const data = Buffer.from(file.content, "base64");
      if (hash(data) !== file.sha256)
        throw new AppError(
          422,
          "INVALID_STATE",
          "El archivo no supera la verificación de integridad.",
        );
      await this.audit.record(ctx, {
        action: "report.download",
        entityType: "report_export",
        entityId: id,
        result: "ok",
      });
      return { data, type: types[file.format], format: file.format };
    });
  }
}

@Injectable()
export class ReportWorker extends CommandQueries {
  constructor(
    db: Database,
    private readonly registry: EventRegistry,
  ) {
    super(db);
  }
  onModuleInit() {
    this.registry.add({
      name: "ops.report.requested",
      version: 1,
      code: "ops.report.generate",
      receive: (e) => this.process(e),
    });
  }
  async expire() {
    await this.rows(
      sql`delete from ops.report_exports where expires_at<=now()`,
    );
  }
  private async process(e: InternalEvent) {
    const ctx = {
      mode: "tenant" as const,
      orgId: e.organizationId,
      userId: String(e.payload.userId),
    };
    const id = e.aggregateId;
    await this.db.runIndependent(
      ctx,
      async () => {
        const [run] = await this.rows<{
          parameters: Input;
          recinto_id: string | null;
          definition_version: number;
        }>(
          sql`select parameters,recinto_id,definition_version from ops.report_runs where id=${id} and requested_by=core.current_user_id() and status='pendiente' for update`,
        );
        if (!run) return;
        const p = reportInput.parse(run.parameters);
        const [allowed] = await this.rows(
          sql`select m.id from core.memberships m join core.role_permissions rp on rp.role_id=m.role_id join core.users u on u.id=m.user_id where m.organization_id=core.current_org() and m.user_id=core.current_user_id() and m.status='activa' and u.status='activo' and (m.valid_until is null or m.valid_until>now()) and m.recinto_id is not distinct from ${run.recinto_id}::uuid and rp.permission_code='ops.audit.read'`,
        );
        const finish = async (
          error: string | null,
          count: number | null = null,
          digest: string | null = null,
        ) => {
          await this.rows(
            sql`update ops.report_runs set status=${error ? "fallido" : "listo"},error=${error},row_count=${count},data_hash=${digest},updated_at=now() where id=${id}`,
          );
          await this.rows(
            sql`insert into ops.notifications(user_id,organization_id,severity,title,body,entity_type,entity_id,dedupe_key) values(core.current_user_id(),core.current_org(),'info',${error ? "Reporte fallido" : "Reporte listo"},${error ?? "Descarga el informe en Bitácora."},'report_run',${id},${"report:" + id})`,
          );
        };
        if (!allowed) return finish("Permiso de auditoría no disponible.");
        const definition = definitions[p.code];
        if (definition.version !== run.definition_version)
          return finish("Versión de informe no disponible.");
        const { columns, title } = definition;
        const result = await this.rows<{ cells: string[] }>(
          definition.query(auditFilter(p, run.recinto_id)),
        );
        if (result.length > 10000)
          return finish(
            "Más de 10 000 filas. Acota el período o usa el resumen.",
          );
        const rows = result.map((x) => x.cells);
        const digest = hash(
          JSON.stringify([
            ctx.orgId,
            run.recinto_id,
            run.definition_version,
            p,
            columns,
            rows,
          ]),
        );
        let files;
        try {
          files = await render(
            [
              title,
              "Organización " +
                ctx.orgId +
                " · Versión " +
                run.definition_version,
              "Autor " + ctx.userId + " · Corte " + p.to,
              "SHA-256 " + digest,
            ],
            columns,
            rows,
          );
        } catch {
          return finish("No se pudieron generar los archivos.");
        }
        for (const [format, data] of Object.entries(files))
          await this.rows(
            sql`insert into ops.report_exports(organization_id,run_id,format,content,sha256,created_by) values(core.current_org(),${id},${format},${data.toString("base64")},${hash(data)},core.current_user_id())`,
          );
        await finish(null, rows.length, digest);
      },
      true,
    );
  }
}
