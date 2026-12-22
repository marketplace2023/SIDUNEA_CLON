import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { type z } from "zod";
import {
  evidence,
  pilotDetail,
  pilotList,
  pilotReport,
  type scopePlan,
  type pilotAction,
} from "@repo/contracts/ops/pilots";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { pilotSources, type PilotSource } from "../../../platform/db/pilot.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { hash } from "./report-files.js";
import { measure } from "./pilot-metrics.js";

const summary = sql`id,plan,created_by operations,legal_by legal,agreed_at::text "agreedAt",captured_at::text "capturedAt",digest`;
function access(ctx: SessionContext) {
  const operations = ctx.permissions.has("agd.site.manage"),
    legal = ctx.permissions.has("agd.release.waive");
  if (!ctx.orgId || ctx.orgKind !== "agd" || (!operations && !legal))
    throw new AppError(403, "FORBIDDEN");
  const scope = ctx.recintoId
    ? sql`plan->'sites'=jsonb_build_array(${ctx.recintoId}::text)`
    : sql`true`;
  return { operations, legal, scope };
}
function invalid(message: string): never {
  throw new AppError(422, "INVALID_STATE", message);
}
type Pilot = z.output<typeof pilotDetail>;
const method =
  "AGD v1 · Requisitos aplicables por expediente aduanero abierto en el período, autorización, llegada y confirmación por recepción, entrega y puerta por cruce. Diferencias por línea y tipo.";
@Injectable()
export class Pilots extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly files: FileStore,
    @Inject(pilotSources) private readonly sources: PilotSource[],
  ) {
    super(db);
  }
  private locations(ctx: SessionContext) {
    return this.rows<{ id: string; name: string }>(
      sql`select r.id,r.name from core.recintos r join agd.agd_sites s on s.recinto_id=r.id where r.active and r.organization_id=core.current_org() and s.organization_id=core.current_org() and (${ctx.recintoId ?? null}::uuid is null or r.id=${ctx.recintoId ?? null}) order by r.name,r.id`,
    );
  }
  list(ctx: SessionContext) {
    const { scope } = access(ctx);
    return this.db.run(ctx, async () =>
      pilotList.parse({
        sites: await this.locations(ctx),
        items: await this.rows(
          sql`select ${summary} from ops.pilots where organization_id=core.current_org() and ${scope} order by created_at desc`,
        ),
      }),
    );
  }
  async create(ctx: SessionContext, b: z.output<typeof scopePlan>) {
    if (!access(ctx).operations) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const locations = (await this.locations(ctx)).filter((s) =>
        b.sites.includes(s.id),
      );
      if (locations.length !== b.sites.length)
        invalid("Selecciona recintos habilitados de tu organización.");
      if (
        Date.parse(b.from) < Date.now() ||
        Date.parse(b.until) <= Date.parse(b.from)
      )
        invalid("El inicio debe ser futuro y anterior al corte.");
      const { id } = await this.one(
        sql`insert into ops.pilots(organization_id,created_by,plan) values(core.current_org(),core.current_user_id(),${JSON.stringify({ ...b, locations, method })}::jsonb) returning id`,
      );
      await this.log(ctx, id, "create");
      return { id };
    });
  }
  private log(ctx: SessionContext, id: string, name: string) {
    return this.audit.record(ctx, {
      action: "ops.pilot." + name,
      entityType: "pilot",
      entityId: id,
      result: "ok",
    });
  }
  private async load(ctx: SessionContext, id: string, lock = false) {
    const { scope } = access(ctx);
    const row = await this.one<{
      report: string | null;
      digest: string | null;
    }>(
      sql`select ${summary},snapshot,report from ops.pilots where id=${id} and organization_id=core.current_org() and ${scope} ${lock ? sql`for update` : sql``}`,
    );
    if (row.report && hash(row.report) !== row.digest)
      invalid("Falló la verificación del informe.");
    return {
      raw: row.report,
      pilot: pilotDetail.parse({
        ...row,
        report: row.report ? JSON.parse(row.report) : null,
        decisions: await this.rows(
          sql`select responsibility,created_by author,accepted,reason,digest,created_at::text at from ops.pilot_decisions where pilot_id=${id} order by created_at`,
        ),
      }),
    };
  }
  detail(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => (await this.load(ctx, id)).pilot, true);
  }
  download(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const { raw, pilot } = await this.load(ctx, id);
      if (!raw) throw new AppError(404, "NOT_FOUND");
      await this.log(ctx, id, "download");
      return { data: Buffer.from(raw), digest: pilot.digest!, pilot };
    });
  }
  change(ctx: SessionContext, id: string, b: z.output<typeof pilotAction>) {
    const role = access(ctx);
    return this.db.run(
      ctx,
      async () => {
        const { pilot: p } = await this.load(ctx, id, true);
        const owner = role.operations && p.operations === ctx.userId;
        const counsel = role.legal && p.legal === ctx.userId;
        if (b.action === "agree") {
          if (!role.legal || ctx.userId === p.operations)
            throw new AppError(403, "FORBIDDEN");
          if (p.legal || Date.now() >= Date.parse(p.plan.from))
            invalid("Jurídico debe acordar el alcance antes del inicio.");
          await this.rows(
            sql`update ops.pilots set legal_by=core.current_user_id(),agreed_at=clock_timestamp() where id=${id}`,
          );
        } else if (b.action === "capture") {
          if (!owner) throw new AppError(403, "FORBIDDEN");
          if (!p.legal || Date.now() < Date.parse(p.plan.until))
            invalid("Falta el acuerdo jurídico o la fecha de corte.");
          if (!p.snapshot) {
            const data = await this.capture(p);
            await this.rows(
              sql`update ops.pilots set snapshot=${JSON.stringify(data)}::jsonb,captured_at=clock_timestamp() where id=${id}`,
            );
          }
        } else if (b.action === "issue") {
          if (!owner) throw new AppError(403, "FORBIDDEN");
          if (!p.snapshot || p.report)
            invalid("El corte debe estar capturado y sin emitir.");
          const report = pilotReport.parse({
            pilotId: id,
            organization: ctx.orgId,
            plan: p.plan,
            operations: p.operations,
            legal: p.legal,
            agreedAt: p.agreedAt,
            capturedAt: p.capturedAt,
            evidence: p.snapshot,
            truth: b.truth,
            reason: b.reason,
            metrics: measure(p.snapshot, b.truth),
          });
          const raw = JSON.stringify(report, null, 2);
          await this.rows(
            sql`update ops.pilots set report=${raw},digest=${hash(raw)} where id=${id}`,
          );
        } else {
          if (!owner && !counsel) throw new AppError(403, "FORBIDDEN");
          if (
            p.digest !== b.digest ||
            p.decisions.some((d) => d.author === ctx.userId)
          )
            throw new AppError(
              409,
              "CONFLICT",
              "Actualiza el informe y revisa tu decisión.",
            );
          await this.rows(
            sql`insert into ops.pilot_decisions(organization_id,pilot_id,responsibility,digest,accepted,reason,created_by) values(core.current_org(),${id},${owner ? "operaciones" : "juridico"},${b.digest},${b.accepted},${b.reason},core.current_user_id())`,
          );
        }
        await this.log(ctx, id, b.action);
        return { id };
      },
      true,
    );
  }
  private async capture(p: Pilot) {
    const period = {
      start: sql`${p.plan.from}::timestamptz`,
      end: sql`${p.plan.until}::timestamptz`,
      sites: sql`string_to_array(${p.plan.sites.join(",")},',')::uuid[]`,
    };
    const data: z.output<typeof evidence> = {
      documents: [],
      events: [],
      lines: [],
      exits: [],
    };
    const docs = new Map<string, (typeof data.documents)[number]>();
    for (const source of this.sources) {
      const queries = source(period);
      for (const key of ["documents", "events", "lines", "exits"] as const) {
        const query = queries[key];
        if (!query) continue;
        for (const r of await this.rows<Record<string, unknown>>(query)) {
          if (
            r.file &&
            !(await this.files.verify(String(r.file), String(r.hash)))
          ) {
            r.ok = false;
            r.covered = false;
            r.detail += " · Archivo ausente o hash inválido";
          }
          if (key === "documents") {
            const doc = evidence.shape.documents.element.parse(r);
            doc.conforming = doc.covered && doc.conforming;
            const k = doc.operation + "|" + doc.code,
              prev = docs.get(k);
            if (prev) {
              prev.covered ||= doc.covered;
              prev.critical ||= doc.critical;
              prev.conforming ||= doc.conforming;
              prev.detail += " / " + doc.detail;
            } else docs.set(k, doc);
          } else if (key === "events")
            data.events.push(evidence.shape.events.element.parse(r));
          else if (key === "lines")
            data.lines.push(evidence.shape.lines.element.parse(r));
          else data.exits.push(evidence.shape.exits.element.parse(r));
        }
      }
    }
    data.documents = [...docs.values()];
    return data;
  }
}
