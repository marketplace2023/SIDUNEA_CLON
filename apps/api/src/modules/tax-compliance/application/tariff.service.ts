import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/fiscal/tariff";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

const today = sql`(now() at time zone 'America/Caracas')::date`;
const pageSize = 50;
function reject(message: string): never {
  throw new AppError(422, "INVALID_STATE", message);
}
function own(ctx: SessionContext) {
  if (ctx.orgKind !== "agd" || !ctx.orgId) throw new AppError(403, "FORBIDDEN");
  return ctx.orgId;
}

@Injectable()
export class TariffService extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
  ) {
    super(db);
  }
  /** Consulta abierta: solo ve ediciones publicadas y vigentes hoy. */
  search(q: z.output<typeof schema.tariffQuery>) {
    return this.db.run({ mode: "public" }, async () => {
      const current = sql`e.status<>'borrador' and e.is_public and ${today} between e.valid_from and coalesce(e.valid_until,'infinity')`;
      const publishers = await this.rows<{ id: string; name: string }>(
        sql`select distinct e.organization_id as id,d.trade_name as name from fiscal.tariff_editions e join core.organization_directory d on d.id=e.organization_id where ${current} order by name,id`,
      );
      const org = q.org ?? publishers[0]?.id ?? null;
      const [edition] = await this.rows<{ id: string }>(
        sql`select e.id,e.organization_id as org,e.name,e.legal_source as source,e.valid_from::text as "from",e.valid_until::text as until from fiscal.tariff_editions e where ${current} and e.organization_id=${org}`,
      );
      if (!edition)
        return schema.tariffPage.parse({
          publishers,
          edition: null,
          chapters: [],
          items: [],
          next: null,
        });
      const chapters = await this.rows<{ code: string }>(
        sql`select distinct left(code,2) as code from fiscal.tariff_lines where edition_id=${edition.id} order by code`,
      );
      const digits = (q.q ?? "").replace(/[.\s]/g, "");
      const byCode = /^\d+$/.test(digits);
      const words = byCode ? [] : (q.q ?? "").split(/\s+/).filter(Boolean);
      const items = await this.rows<{ code: string }>(
        sql`select l.code,l.description,l.unit,coalesce(l.rate,p.rate)::float8::text as rate,case when l.rate is null then p.code end as inherited
from fiscal.tariff_lines l left join lateral (select t.rate,t.code from fiscal.tariff_lines t where t.edition_id=l.edition_id and t.rate is not null and l.code like t.code||'%' and t.code<>l.code order by length(t.code) desc limit 1) p on l.rate is null
where l.edition_id=${edition.id} and l.code like ${byCode ? digits + "%" : "%"} and l.code like ${(q.chapter ?? "") + "%"}
and not exists(select from unnest(${sql.param(words)}::text[]) w where position(translate(lower(w),'áéíóúü','aeiouu') in translate(lower(l.description),'áéíóúü','aeiouu'))=0)
and l.code>${q.after ?? ""} order by l.code limit ${pageSize + 1}`,
      );
      const shown = items.slice(0, pageSize);
      return schema.tariffPage.parse({
        publishers,
        edition,
        chapters: chapters.map((row) => row.code),
        items: shown,
        next: items.length > pageSize ? shown.at(-1)!.code : null,
      });
    });
  }
  editions(ctx: SessionContext) {
    return this.db.run(ctx, async () =>
      schema.editionList.parse({
        editions: await this.rows(
          sql`select e.id,e.name,e.legal_source as source,e.valid_from::text as "from",e.valid_until::text as until,e.status,e.drafted_by=${ctx.userId} as mine,
(select count(*)::int from fiscal.tariff_lines l where l.edition_id=e.id) as lines from fiscal.tariff_editions e where e.organization_id=core.current_org() order by e.valid_from desc,e.id desc`,
        ),
      }),
    );
  }
  draft(ctx: SessionContext, b: z.output<typeof schema.editionInput>) {
    const org = own(ctx);
    return this.db.run(ctx, async () =>
      this.saved(
        ctx,
        "drafted",
        await this.one<{ id: string }>(
          sql`insert into fiscal.tariff_editions(organization_id,name,legal_source,valid_from,valid_until,drafted_by) values(${org},${b.name},${b.source},${b.from},${b.until ?? null},${ctx.userId}) returning id`,
        ),
      ),
    );
  }
  /** Agrega partidas al borrador. Un código que ya estaba toma los datos nuevos. */
  lines(
    ctx: SessionContext,
    id: string,
    b: z.output<typeof schema.linesInput>,
  ) {
    own(ctx);
    if (new Set(b.lines.map((line) => line.code)).size < b.lines.length)
      reject("El archivo repite un código.");
    return this.db.run(ctx, async () => {
      await this.open(id);
      await this.rows(
        sql`insert into fiscal.tariff_lines(organization_id,edition_id,code,description,unit,rate) select core.current_org(),${id},x.code,x.description,x.unit,x.rate
from jsonb_to_recordset(${JSON.stringify(b.lines)}::jsonb) x(code text,description text,unit text,rate numeric)
on conflict(edition_id,code) do update set description=excluded.description,unit=excluded.unit,rate=excluded.rate`,
      );
      return { id };
    });
  }
  remove(ctx: SessionContext, id: string) {
    own(ctx);
    return this.db.run(ctx, async () => {
      await this.open(id);
      await this.rows(
        sql`delete from fiscal.tariff_lines where edition_id=${id}`,
      );
      return this.saved(
        ctx,
        "discarded",
        await this.one<{ id: string }>(
          sql`delete from fiscal.tariff_editions where id=${id} returning id`,
        ),
      );
    });
  }
  publish(ctx: SessionContext, id: string) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      await this.rows(
        sql`select pg_advisory_xact_lock(hashtextextended(${org},86))`,
      );
      const edition = await this.open(id);
      if (edition.drafter === ctx.userId)
        reject("El arancel lo publica otra persona, no quien lo cargó.");
      const [gap] = await this.rows<{ total: number; codes: string | null }>(
        sql`select count(*)::int as total,(select string_agg(code,', ') from (select l.code from fiscal.tariff_lines l where ${this.unrated(id)} order by l.code limit 5) x) as codes from fiscal.tariff_lines where edition_id=${id}`,
      );
      if (!gap?.total) reject("La edición no tiene partidas.");
      if (gap.codes)
        reject(`Hay partidas sin tarifa propia ni heredada: ${gap.codes}.`);
      const later = await this.rows(
        sql`select from fiscal.tariff_editions where organization_id=${org} and status<>'borrador' and valid_from>=${edition.from}`,
      );
      if (later.length)
        reject("La edición nueva debe empezar después de la anterior.");
      await this.rows(
        sql`update fiscal.tariff_editions set status='reemplazada',valid_until=least(valid_until,${edition.from}::date-1),updated_at=now() where organization_id=${org} and status='vigente'`,
      );
      await this.rows(
        sql`update fiscal.tariff_lines set is_public=true where edition_id=${id}`,
      );
      return this.saved(
        ctx,
        "published",
        await this.one<{ id: string }>(
          sql`update fiscal.tariff_editions set status='vigente',is_public=true,approved_by=${ctx.userId},updated_at=now() where id=${id} returning id`,
        ),
      );
    });
  }
  /** Partidas finales que no tienen tarifa ni la heredan de un nivel superior. */
  private unrated(id: string) {
    return sql`l.edition_id=${id} and l.rate is null
and not exists(select from fiscal.tariff_lines c where c.edition_id=l.edition_id and c.code like l.code||'%' and c.code<>l.code)
and not exists(select from fiscal.tariff_lines p where p.edition_id=l.edition_id and p.rate is not null and l.code like p.code||'%')`;
  }
  private open(id: string) {
    return this.one<{ drafter: string; from: string }>(
      sql`select drafted_by as drafter,valid_from::text as "from" from fiscal.tariff_editions where id=${id} and organization_id=core.current_org() and status='borrador' for update`,
      "Solo se puede cambiar una edición en borrador de tu organización.",
    );
  }
  private async saved(
    ctx: SessionContext,
    action: string,
    row: { id: string },
  ) {
    await this.audit.record(ctx, {
      action: "fiscal.tariff." + action,
      entityType: "tariff_edition",
      entityId: row.id,
      result: "ok",
    });
    return row;
  }
}
