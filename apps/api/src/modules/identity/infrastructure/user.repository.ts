import { Injectable } from "@nestjs/common";
import { type SQL, sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import type { Membership } from "../domain/effective-permissions.js";

export type UserRecord = {
  id: string;
  login: string;
  full_name: string;
  password_hash: string;
  status: string;
  must_change_password: boolean;
};

const current = sql`m.status='activa' and (m.valid_until is null or m.valid_until>clock_timestamp())`;
export const membershipsOf = (userId: SQL) => sql`
  select m.id, m.organization_id, o.trade_name, o.kind, o.status as org_status,
    m.recinto_id, r.code as role_code, r.requires_mfa, m.valid_until
  from core.memberships m join core.roles r on r.id=m.role_id join core.organizations o on o.id=m.organization_id
  where m.user_id=${userId} and ${current}
  order by m.id`;
export const permissionsOf = (userId: SQL, orgId: SQL, recintoId: SQL) => sql`
  select distinct p.permission_code as code from core.memberships m
  join core.role_permissions p on p.role_id=m.role_id
  where m.user_id=${userId} and m.organization_id=${orgId} and ${current}
  and (m.recinto_id is null or m.recinto_id=${recintoId}) order by code`;

@Injectable()
export class UserRepository {
  constructor(private readonly db: Database) {}

  async byLogin(login: string) {
    return (
      await this.db.tx().execute<UserRecord>(sql`
      select id,login,full_name,password_hash,status,must_change_password
      from core.users where lower(login)=${login}
    `)
    ).rows[0];
  }

  async memberships(userId: string) {
    return (
      await this.db
        .tx()
        .execute<Membership & Record<string, unknown>>(
          membershipsOf(sql`${userId}`),
        )
    ).rows;
  }

  async permissions(
    userId: string,
    organizationId: string | null,
    recintoId: string | null,
  ) {
    if (!organizationId) return [];
    const { rows } = await this.db
      .tx()
      .execute<{ code: string }>(
        permissionsOf(
          sql`${userId}`,
          sql`${organizationId}`,
          sql`${recintoId}`,
        ),
      );
    return rows.map((row) => row.code);
  }
}
