import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  articleRecord,
  articleSummary,
  publicArticle,
  type articleDraft,
  type articleEdit,
  type editorialQuery,
} from "@repo/contracts/ops/support";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";

const summary = sql`slug,category,title,stage,left(regexp_replace(body,'[[:space:]]+',' ','g'),220) as summary`;
const fields = sql`id,${summary},body,status,row_version as "rowVersion"`;
type StoredArticle = z.output<typeof articleRecord> & { id: string };
const searchText = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
const normalizedSql = sql`lower(translate(title||' '||category||' '||body,'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'))`;

@Injectable()
export class HelpService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  list(query: z.output<typeof editorialQuery>, ctx?: SessionContext) {
    const search = searchText(query.q ?? "");
    const filter = ctx ? (query.status ?? null) : "publicado";
    return this.db.run(ctx ?? { mode: "public" }, async () => {
      const result = await this.db.tx().execute<{ id: string }>(sql`
        select id,${ctx ? sql`${summary},body,status,row_version as "rowVersion"` : summary} from ops.help_articles
        where (${filter}::text is null or status=${filter})
          and (${query.stage ?? null}::text is null or stage=${query.stage ?? null})
          and (${query.category ?? null}::text is null or category=${query.category ?? null})
          and (${query.cursor ?? null}::uuid is null or id<${query.cursor ?? null}::uuid)
          and position(${search} in ${normalizedSql})>0
        order by id desc limit ${query.limit + 1}
      `);
      const rows = result.rows.slice(0, query.limit);
      return {
        items: rows.map((row) =>
          ctx ? articleRecord.parse(row) : articleSummary.parse(row),
        ),
        nextCursor: result.rows.length > query.limit ? rows.at(-1)!.id : null,
      };
    });
  }

  detail(slug: string) {
    return this.db.run({ mode: "public" }, async () => {
      const result = await this.db.tx().execute(sql`
        select ${summary},body from ops.help_articles where slug=${slug} and status='publicado'
      `);
      if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
      return publicArticle.parse(result.rows[0]);
    });
  }

  create(ctx: SessionContext, input: z.output<typeof articleDraft>) {
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute<StoredArticle>(sql`
        insert into ops.help_articles(slug,title,category,body,stage,created_by)
        values(${input.slug},${input.title},${input.category},${input.body},${input.stage},${ctx.userId})
        returning ${fields}
      `);
      return this.record(ctx, result.rows[0]!, "ops.help.create");
    });
  }

  update(
    ctx: SessionContext,
    slug: string,
    expected: number,
    input: z.output<typeof articleEdit>,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const current = (
        await tx.execute<StoredArticle>(
          sql`select ${fields} from ops.help_articles where slug=${slug} for update`,
        )
      ).rows[0];
      if (!current) throw new AppError(404, "NOT_FOUND");
      assertVersion(current, expected);
      const status = input.status ?? current.status;
      const title = input.title ?? current.title;
      const category = input.category ?? current.category;
      const body = input.body ?? current.body;
      const stage = input.stage ?? current.stage;
      if (
        status === "publicado" &&
        (title.trim().length < 3 || body.trim().length < 10 || !stage)
      )
        throw new AppError(
          422,
          "VALIDATION",
          "Completa el título, el contenido y la etapa antes de publicar.",
        );
      const saved = await tx.execute<StoredArticle>(sql`
        update ops.help_articles set title=${title},category=${category},body=${body},stage=${stage},status=${status},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${current.id} returning ${fields}
      `);
      const action =
        status !== current.status && status === "publicado"
          ? "ops.help.publish"
          : status !== current.status && status === "retirado"
            ? "ops.help.withdraw"
            : "ops.help.update";
      return this.record(ctx, saved.rows[0]!, action);
    });
  }

  private async record(
    ctx: SessionContext,
    row: StoredArticle,
    action: string,
  ) {
    await this.audit.record(ctx, {
      action,
      entityType: "help_article",
      entityId: row.id,
      result: "ok",
    });
    return articleRecord.parse(row);
  }
}
