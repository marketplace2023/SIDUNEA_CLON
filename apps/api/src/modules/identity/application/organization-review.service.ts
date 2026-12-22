import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { organizationResult } from "@repo/contracts/identity/organizations";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import { assertVersion } from "./organization.service.js";

type OrganizationReviewRow = {
  id: string;
  status: string;
  submitted_by: string | null;
  submitted_rif_version_id: string | null;
  rowVersion: number;
};
const response = sql`id,legal_name as "legalName",trade_name as "tradeName",kind,status,tax_id as "taxId",row_version as "rowVersion"`;

@Injectable()
export class OrganizationReviewService {
  constructor(private readonly db: Database) {}

  async lock(id: string, version: number) {
    const result = await this.db.tx().execute<OrganizationReviewRow>(sql`
      select id,status,submitted_by,submitted_rif_version_id,row_version as "rowVersion"
      from core.organizations where id=${id} and kind<>'plataforma' for update
    `);
    const row = result.rows[0];
    if (!row) throw new AppError(404, "NOT_FOUND");
    assertVersion(row, version);
    return row;
  }

  async queue(status: string) {
    const result = await this.db.tx().execute(sql`
      select ${response},submitted_rif_version_id as "rifVersionId" from core.organizations
      where kind<>'plataforma' and status=${status} order by updated_at,id limit 200
    `);
    return result.rows;
  }

  async submit(id: string, userId: string, versionId: string) {
    const result = await this.db.tx().execute(sql`
      update core.organizations set status='en_revision',submitted_by=${userId},submitted_rif_version_id=${versionId},
        verified_by=null,verified_at=null,status_reason=null,row_version=row_version+1,updated_at=clock_timestamp()
      where id=${id} returning ${response}
    `);
    return organizationResult.parse(result.rows[0]);
  }

  async setStatus(
    id: string,
    actor: string,
    status: "verificada" | "observada" | "suspendida",
    reason?: string,
  ) {
    const result = await this.db.tx().execute(sql`
      update core.organizations set status=${status},status_reason=${reason ?? null},
      verified_by=case when ${status === "verificada"} then ${actor}::uuid else verified_by end,
      verified_at=case when ${status === "verificada"} then clock_timestamp() else verified_at end,
      row_version=row_version+1,updated_at=clock_timestamp() where id=${id} returning ${response}
    `);
    return organizationResult.parse(result.rows[0]);
  }

  async platformId() {
    const row = (
      await this.db.withMode("auth", "verificar_empresa", () =>
        this.db.tx().execute<{ id: string }>(sql`
      select id from core.organizations where kind='plataforma' and tax_id='J-00000000-0'
    `),
      )
    ).rows[0];
    if (!row) throw new Error("PLATFORM_NOT_SEEDED");
    return row.id;
  }

  async hasActiveReview(
    organizationId: string,
    platformId: string,
    sourceId: string,
    documentId?: string,
  ) {
    return Boolean(
      (
        await this.db.tx().execute(sql`
      select id from core.access_grants where organization_id=${organizationId} and grantee_org_id=${platformId}
        and resource_type='document' and source_type='revision' and scope='write' and source_id=${sourceId}
        and (${documentId ?? null}::uuid is null or resource_id=${documentId ?? null}::uuid)
        and revoked_at is null and valid_from<=clock_timestamp() and valid_until>clock_timestamp()
      limit 1
    `)
      ).rowCount,
    );
  }

  async openReview(
    owner: string,
    platform: string,
    source: string,
    doc: string,
  ) {
    await this.db.tx().execute(sql`
      insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,
        source_type,source_id,valid_until)
      values(${owner},${platform},'document',${doc},'write','Verificación de evidencia','revision',${source},
        clock_timestamp()+interval '30 days')
    `);
  }

  async closeReview(owner: string, source: string, actor: string) {
    await this.db.withOrganization(owner, "verificar_empresa", async () => {
      await this.db.tx().execute(sql`
        update core.access_grants set revoked_at=clock_timestamp(),revoked_by=${actor},
          row_version=row_version+1,updated_at=clock_timestamp()
        where organization_id=${owner} and source_id=${source} and source_type='revision' and revoked_at is null
      `);
    });
  }
}
