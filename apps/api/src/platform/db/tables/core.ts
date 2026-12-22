// Column mappings. SQL migrations own constraints, indexes, and row policies.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  customType,
  date,
  inet,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const core = pgSchema("core");

export const accessGrants = core.table("access_grants", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  granteeOrgId: uuid("grantee_org_id").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: uuid("resource_id").notNull(),
  scope: text("scope").notNull(),
  reason: text("reason").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: uuid("source_id"),
  validFrom: timestamp("valid_from", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  validUntil: timestamp("valid_until", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  revokedBy: uuid("revoked_by"),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
});

export const currencies = core.table("currencies", {
  code: text("code").notNull().primaryKey(),
  name: text("name").notNull(),
  decimals: smallint("decimals").notNull().default(sql.raw("2")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const exchangeRates = core.table("exchange_rates", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  fromCurrency: text("from_currency").notNull(),
  toCurrency: text("to_currency").notNull(),
  rate: numeric("rate", { precision: 20, scale: 10 }).notNull(),
  validOn: date("valid_on").notNull(),
  source: text("source").notNull(),
  documentId: uuid("document_id"),
  approvedBy: uuid("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const holidays = core.table("holidays", {
  day: date("day").notNull().primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const invitations = core.table("invitations", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  login: text("login").notNull(),
  roleId: uuid("role_id").notNull(),
  recintoId: uuid("recinto_id"),
  codeHash: bytea("code_hash").notNull(),
  expiresAt: timestamp("expires_at", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  membershipValidUntil: timestamp("membership_valid_until", {
    withTimezone: true,
    mode: "string",
  }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "string" }),
  acceptedBy: uuid("accepted_by"),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id").notNull(),
});

export const loginAttempts = core.table("login_attempts", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  login: text("login").notNull(),
  ip: inet("ip").notNull(),
  succeeded: boolean("succeeded").notNull(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const memberships = core.table("memberships", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  userId: uuid("user_id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  roleId: uuid("role_id").notNull(),
  recintoId: uuid("recinto_id"),
  status: text("status").notNull().default(sql.raw("'activa'::text")),
  validUntil: timestamp("valid_until", { withTimezone: true, mode: "string" }),
  revokedBy: uuid("revoked_by"),
  revokedReason: text("revoked_reason"),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
});

export const mfaFactors = core.table("mfa_factors", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  userId: uuid("user_id").notNull(),
  secretEncrypted: bytea("secret_encrypted").notNull(),
  confirmedAt: timestamp("confirmed_at", {
    withTimezone: true,
    mode: "string",
  }),
  lastUsedStep: bigint("last_used_step", { mode: "bigint" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const numberSequences = core.table(
  "number_sequences",
  {
    organizationId: uuid("organization_id").notNull(),
    kind: text("kind").notNull(),
    year: integer("year").notNull(),
    lastValue: bigint("last_value", { mode: "bigint" })
      .notNull()
      .default(sql.raw("0")),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .default(sql.raw("now()")),
    createdBy: uuid("created_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .default(sql.raw("now()")),
    rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.kind, table.year] }),
  ],
);

export const orgAuthorizations = core.table("org_authorizations", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  recintoId: uuid("recinto_id"),
  kind: text("kind").notNull(),
  number: text("number").notNull(),
  issuedBy: text("issued_by").notNull(),
  validFrom: date("valid_from").notNull(),
  validUntil: date("valid_until"),
  documentId: uuid("document_id"),
  documentVersionId: uuid("document_version_id"),
  replacesId: uuid("replaces_id"),
  status: text("status").notNull().default(sql.raw("'pendiente'::text")),
  reviewedBy: uuid("reviewed_by"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id").notNull(),
});

export const organizations = core.table("organizations", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  legalName: text("legal_name").notNull(),
  tradeName: text("trade_name").notNull(),
  taxId: text("tax_id").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull().default(sql.raw("'borrador'::text")),
  submittedBy: uuid("submitted_by"),
  submittedRifVersionId: uuid("submitted_rif_version_id"),
  verifiedBy: uuid("verified_by"),
  verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }),
  statusReason: text("status_reason"),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
});

export const parties = core.table("parties", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  name: text("name").notNull(),
  taxId: text("tax_id"),
  country: char("country", { length: 2 }),
  linkedOrgId: uuid("linked_org_id"),
  address: text("address"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id").notNull(),
});

export const permissions = core.table("permissions", {
  code: text("code").notNull().primaryKey(),
  module: text("module").notNull(),
  description: text("description").notNull(),
  isCritical: boolean("is_critical").notNull().default(sql.raw("false")),
  actsOn: text("acts_on").notNull().default(sql.raw("'participante'::text")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const portFacilities = core.table("port_facilities", {
  facilityId: uuid("facility_id").primaryKey(),
  terminalId: uuid("terminal_id").notNull(),
});

export const recintos = core.table("recintos", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  kind: text("kind").notNull(),
  timezone: text("timezone")
    .notNull()
    .default(sql.raw("'America/Caracas'::text")),
  active: boolean("active").notNull().default(sql.raw("true")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const recoveryCodes = core.table("recovery_codes", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  userId: uuid("user_id").notNull(),
  codeHash: bytea("code_hash").notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const recoveryRequests = core.table("recovery_requests", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  userId: uuid("user_id").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default(sql.raw("'pendiente'::text")),
  reviewedBy: uuid("reviewed_by"),
  tempCodeHash: bytea("temp_code_hash"),
  resetMfa: boolean("reset_mfa").notNull().default(sql.raw("false")),
  reviewReason: text("review_reason"),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
  ip: inet("ip").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const recoveryAttempts = core.table("recovery_attempts", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  ip: inet("ip").notNull(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("clock_timestamp()")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const roleConflicts = core.table(
  "role_conflicts",
  {
    roleA: uuid("role_a").notNull(),
    roleB: uuid("role_b").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .default(sql.raw("now()")),
    createdBy: uuid("created_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .default(sql.raw("now()")),
    rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  },
  (table) => [primaryKey({ columns: [table.roleA, table.roleB] })],
);

export const rolePermissions = core.table(
  "role_permissions",
  {
    roleId: uuid("role_id").notNull(),
    permissionCode: text("permission_code").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .default(sql.raw("now()")),
    createdBy: uuid("created_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .default(sql.raw("now()")),
    rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionCode] })],
);

export const roles = core.table("roles", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  profileCode: text("profile_code"),
  orgKinds: text("org_kinds").array().notNull(),
  requiresMfa: boolean("requires_mfa").notNull().default(sql.raw("false")),
  scope: text("scope").notNull().default(sql.raw("'organizacion'::text")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const sessions = core.table("sessions", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  userId: uuid("user_id").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  csrfHash: bytea("csrf_hash").notNull(),
  activeOrgId: uuid("active_org_id"),
  activeRecintoId: uuid("active_recinto_id"),
  mfaVerifiedAt: timestamp("mfa_verified_at", {
    withTimezone: true,
    mode: "string",
  }),
  mfaFailedAttempts: integer("mfa_failed_attempts")
    .notNull()
    .default(sql.raw("0")),
  mfaFailureWindowAt: timestamp("mfa_failure_window_at", {
    withTimezone: true,
    mode: "string",
  }),
  ip: inet("ip"),
  userAgent: text("user_agent"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  expiresAt: timestamp("expires_at", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  revokedReason: text("revoked_reason"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const uom = core.table("uom", {
  code: text("code").notNull().primaryKey(),
  name: text("name").notNull(),
  dimension: text("dimension").notNull(),
  factorToBase: numeric("factor_to_base", {
    precision: 20,
    scale: 10,
  }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const users = core.table("users", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  login: text("login").notNull(),
  fullName: text("full_name").notNull(),
  nationalId: text("national_id"),
  passwordHash: text("password_hash").notNull(),
  mustChangePassword: boolean("must_change_password")
    .notNull()
    .default(sql.raw("false")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  status: text("status").notNull().default(sql.raw("'pendiente'::text")),
});
