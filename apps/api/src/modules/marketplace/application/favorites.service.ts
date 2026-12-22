import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

@Injectable()
export class FavoritesService {
  constructor(private readonly db: Database) {}
  list(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute<{
        slug: string;
        title: string;
      }>(sql`
        select l.slug,l.title from market.favorites f join market.listings l on l.id=f.listing_id
        where f.user_id=${ctx.userId} and l.is_public and core.market_seller_verified(l.organization_id)
        order by f.created_at desc,l.id desc limit 200
      `);
      return result.rows;
    });
  }
  async save(ctx: SessionContext, slug: string) {
    await this.db.run(ctx, async () => {
      const rows = await this.db.tx().execute<{ id: string }>(sql`
        select id from market.listings where slug=${slug} and is_public and core.market_seller_verified(organization_id)
      `);
      if (!rows.rows[0]) throw new AppError(404, "NOT_FOUND");
      await this.db.tx().execute(sql`
        insert into market.favorites(user_id,listing_id) values(${ctx.userId},${rows.rows[0].id})
        on conflict(user_id,listing_id) do nothing
      `);
    });
  }
  async remove(ctx: SessionContext, slug: string) {
    await this.db.run(ctx, async () => {
      await this.db.tx().execute(sql`
        delete from market.favorites f using market.listings l
        where f.user_id=${ctx.userId} and l.is_public and f.listing_id=l.id and l.slug=${slug}
      `);
    });
  }
}
