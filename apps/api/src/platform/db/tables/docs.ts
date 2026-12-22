// Column mappings. SQL migrations own constraints, indexes, and row policies.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const docs = pgSchema("docs");

export const documentLinks = docs.table("document_links", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  documentId: uuid("document_id").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  purpose: text("purpose").notNull(),
  isRequired: boolean("is_required").notNull().default(sql.raw("false")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id"),
});

export const documentTypes = docs.table("document_types", {
  code: text("code").notNull().primaryKey(),
  engine: text("engine").notNull(),
  name: text("name").notNull(),
  sensitivity: text("sensitivity")
    .notNull()
    .default(sql.raw("'interno'::text")),
  requiresExpiry: boolean("requires_expiry")
    .notNull()
    .default(sql.raw("false")),
  requiresIssuer: boolean("requires_issuer").notNull().default(sql.raw("true")),
  defaultRetentionCode: text("default_retention_code"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const documentVersions = docs.table("document_versions", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  documentId: uuid("document_id").notNull(),
  versionNo: integer("version_no").notNull(),
  sha256: char("sha256", { length: 64 }).notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "bigint" }).notNull(),
  storageRef: text("storage_ref").notNull(),
  originalName: text("original_name").notNull(),
  issuedOn: date("issued_on"),
  validFrom: date("valid_from"),
  validUntil: date("valid_until"),
  fields: jsonb("fields").notNull().default(sql.raw("'{}'::jsonb")),
  status: text("status").notNull().default(sql.raw("'recibido'::text")),
  uploadedBy: uuid("uploaded_by").notNull(),
  statusReason: text("status_reason"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id"),
});

export const documents = docs.table("documents", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  code: text("code").notNull(),
  typeCode: text("type_code").notNull(),
  title: text("title").notNull(),
  issuerName: text("issuer_name"),
  issuerPartyId: uuid("issuer_party_id"),
  externalNumber: text("external_number"),
  currentVersionId: uuid("current_version_id"),
  retentionCode: text("retention_code"),
  retainUntil: date("retain_until"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id"),
});

export const evidenceReviews = docs.table("evidence_reviews", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  documentVersionId: uuid("document_version_id").notNull(),
  documentId: uuid("document_id").notNull(),
  reviewerId: uuid("reviewer_id").notNull(),
  uploadedBy: uuid("uploaded_by").notNull(),
  result: text("result").notNull(),
  reason: text("reason"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" })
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
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id"),
});

export const retentionPolicies = docs.table("retention_policies", {
  code: text("code").notNull().primaryKey(),
  name: text("name").notNull(),
  years: integer("years").notNull(),
  legalBasis: text("legal_basis"),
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
