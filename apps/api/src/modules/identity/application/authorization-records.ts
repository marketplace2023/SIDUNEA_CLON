import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import { authorizationRecord } from "@repo/contracts/documents/authorizations";
import type { authorizationBody } from "@repo/contracts/documents/authorizations";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import { ResourceNotFound } from "../../../platform/http/not-found.js";

const fields = sql`id,organization_id as "organizationId",recinto_id as "recintoId",kind,number,
  issued_by as "issuedBy",valid_from as "validFrom",valid_until as "validUntil",document_id as "documentId",
  document_version_id as "documentVersionId",replaces_id as "replacesId",status,row_version as "rowVersion"`;

@Injectable()
export class AuthorizationRecords {
  constructor(private readonly database: Database) {}

  async list(
    org: string | null,
    recinto: string | null,
    status: string | null,
    cursor: string | null,
    limit: number,
  ) {
    const result = await this.database.tx().execute(sql`
      select ${fields} from core.org_authorizations where
      (${org}::uuid is null or organization_id=${org}::uuid)
        and (${recinto}::uuid is null or recinto_id=${recinto}::uuid)
        and (${status}::text is null or status=${status}::text)
        and (${cursor}::uuid is null or id<${cursor}::uuid)
      order by id desc limit ${limit}
    `);
    return result.rows.map((row) => authorizationRecord.parse(row));
  }

  async lock(id: string) {
    const result = await this.database.tx().execute<{
      created_by: string | null;
    }>(sql`
      select ${fields},created_by from core.org_authorizations where id=${id} for update
    `);
    const row = result.rows[0];
    if (!row) throw new ResourceNotFound("org_authorization", id);
    return { ...authorizationRecord.parse(row), submitter: row.created_by };
  }

  async eligibleRecinto(org: string, id: string) {
    const result = await this.database.tx().execute(sql`
      select id from core.recintos where organization_id=${org} and id=${id} and active
    `);
    return Boolean(result.rowCount);
  }

  async create(
    org: string,
    userId: string,
    documentId: string,
    body: z.output<typeof authorizationBody>,
  ) {
    const result = await this.database.tx().execute(sql`
      insert into core.org_authorizations(organization_id,created_by,document_id,document_version_id,recinto_id,
        kind,number,issued_by,valid_from,valid_until,replaces_id)
      values(${org},${userId},${documentId},${body.documentVersionId},${body.recintoId},
        ${body.kind},${body.number},${body.issuedBy},${body.validFrom},${body.validUntil},${body.replacesId ?? null})
      on conflict do nothing returning ${fields}
    `);
    if (!result.rows[0]) throw new AppError(409, "INVALID_STATE");
    return authorizationRecord.parse(result.rows[0]);
  }

  async decide(id: string, userId: string, status: "vigente" | "revocada") {
    const result = await this.database.tx().execute(sql`
      update core.org_authorizations set reviewed_by=${userId},status=${status},
        row_version=row_version+1,updated_at=clock_timestamp()
      where id=${id} returning ${fields}
    `);
    return authorizationRecord.parse(result.rows[0]);
  }

  async refresh(id: string) {
    const result = await this.database.tx().execute(sql`
      update core.org_authorizations set row_version=row_version+1,updated_at=clock_timestamp()
      where id=${id} returning ${fields}
    `);
    return authorizationRecord.parse(result.rows[0]);
  }
}
