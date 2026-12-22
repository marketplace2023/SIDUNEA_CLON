// Column mappings. SQL migrations own constraints, indexes, and row policies.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  date,
  inet,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const ops = pgSchema("ops");

export const auditEvents = ops.table("audit_events", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  organizationId: uuid("organization_id"),
  userId: uuid("user_id"),
  sessionId: uuid("session_id"),
  recintoId: uuid("recinto_id"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id"),
  result: text("result").notNull(),
  reason: text("reason"),
  changes: jsonb("changes"),
  accessMode: text("access_mode").notNull(),
  ip: inet("ip"),
  traceId: text("trace_id").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "string" })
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

export const auditSeals = ops.table("audit_seals", {
  seq: bigint("seq", { mode: "bigint" }).notNull().primaryKey(),
  fromAt: timestamp("from_at", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  toAt: timestamp("to_at", { withTimezone: true, mode: "string" }).notNull(),
  rowCount: bigint("row_count", { mode: "bigint" }).notNull(),
  prevDigest: char("prev_digest", { length: 64 }).notNull(),
  digest: char("digest", { length: 64 }).notNull(),
  sealedAt: timestamp("sealed_at", { withTimezone: true, mode: "string" })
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

export const helpArticles = ops.table("help_articles", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  slug: text("slug").notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  stage: text("stage").notNull().default("E2"),
  status: text("status").notNull().default(sql.raw("'borrador'::text")),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const idempotencyKeys = ops.table(
  "idempotency_keys",
  {
    organizationId: uuid("organization_id").notNull(),
    operation: text("operation").notNull(),
    key: text("key").notNull(),
    requestHash: char("request_hash", { length: 64 }).notNull(),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    expiresAt: timestamp("expires_at", {
      withTimezone: true,
      mode: "string",
    }).notNull(),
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
    primaryKey({ columns: [table.organizationId, table.operation, table.key] }),
  ],
);

export const inboxEvents = ops.table(
  "inbox_events",
  {
    eventId: uuid("event_id").notNull(),
    consumerCode: text("consumer_code").notNull(),
    processedAt: timestamp("processed_at", {
      withTimezone: true,
      mode: "string",
    })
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
  },
  (table) => [primaryKey({ columns: [table.eventId, table.consumerCode] })],
);

export const incidentReports = ops.table("incident_reports", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  code: text("code").notNull(),
  kind: text("kind").notNull(),
  severity: text("severity").notNull(),
  summary: text("summary").notNull(),
  status: text("status").notNull().default(sql.raw("'abierto'::text")),
  correctiveAction: text("corrective_action"),
  ownerId: uuid("owner_id"),
  dedupeKey: text("dedupe_key"),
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

export const internalJobs = ops.table("internal_jobs", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").notNull().default(sql.raw("'{}'::jsonb")),
  runAt: timestamp("run_at", { withTimezone: true, mode: "string" }).notNull(),
  status: text("status").notNull().default(sql.raw("'pendiente'::text")),
  attempts: integer("attempts").notNull().default(sql.raw("0")),
  lockedUntil: timestamp("locked_until", {
    withTimezone: true,
    mode: "string",
  }),
  lastError: text("last_error"),
  uniqueKey: text("unique_key"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const localObservations = ops.table("local_observations", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  recintoId: uuid("recinto_id").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  metric: text("metric").notNull(),
  value: numeric("value", { precision: 18, scale: 4 }),
  unit: text("unit"),
  note: text("note"),
  instrument: text("instrument"),
  instrumentCalibratedUntil: date("instrument_calibrated_until"),
  observedAt: timestamp("observed_at", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  observedBy: uuid("observed_by").notNull(),
  recordedOffline: boolean("recorded_offline")
    .notNull()
    .default(sql.raw("false")),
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

export const notifications = ops.table("notifications", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  userId: uuid("user_id").notNull(),
  organizationId: uuid("organization_id"),
  severity: text("severity").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  entityType: text("entity_type"),
  entityId: uuid("entity_id"),
  dedupeKey: text("dedupe_key"),
  readAt: timestamp("read_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const outboxEvents = ops.table("outbox_events", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  name: text("name").notNull(),
  version: integer("version").notNull().default(sql.raw("1")),
  organizationId: uuid("organization_id"),
  aggregateType: text("aggregate_type").notNull(),
  aggregateId: uuid("aggregate_id").notNull(),
  payload: jsonb("payload").notNull(),
  status: text("status").notNull().default(sql.raw("'pendiente'::text")),
  attempts: integer("attempts").notNull().default(sql.raw("0")),
  nextAttemptAt: timestamp("next_attempt_at", {
    withTimezone: true,
    mode: "string",
  })
    .notNull()
    .default(sql.raw("now()")),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const slaPolicies = ops.table("sla_policies", {
  priority: text("priority").notNull().primaryKey(),
  firstResponseMinutes: integer("first_response_minutes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .default(sql.raw("now()")),
  rowVersion: integer("row_version").notNull().default(sql.raw("1")),
});

export const supportTickets = ops.table("support_tickets", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  code: text("code").notNull(),
  subject: text("subject").notNull(),
  category: text("category").notNull(),
  priority: text("priority").notNull(),
  status: text("status").notNull().default(sql.raw("'abierto'::text")),
  resolution: text("resolution"),
  requesterId: uuid("requester_id").notNull(),
  assigneeId: uuid("assignee_id"),
  firstResponseDue: timestamp("first_response_due", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  firstResponseAt: timestamp("first_response_at", {
    withTimezone: true,
    mode: "string",
  }),
  entityType: text("entity_type"),
  entityId: uuid("entity_id"),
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

export const ticketMessages = ops.table("ticket_messages", {
  id: uuid("id").notNull().default(sql.raw("uuidv7()")).primaryKey(),
  ticketId: uuid("ticket_id").notNull(),
  authorId: uuid("author_id").notNull(),
  body: text("body").notNull(),
  isInternal: boolean("is_internal").notNull().default(sql.raw("false")),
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

const reportBase = () => ({
  id: uuid("id"),
  organization_id: uuid("organization_id"),
  created_by: uuid("created_by"),
  created_at: timestamp("created_at", { withTimezone: true }),
  updated_at: timestamp("updated_at", { withTimezone: true }),
  row_version: integer("row_version"),
});
export const reportRuns = ops.table("report_runs", {
  ...reportBase(),
  requested_by: uuid("requested_by"),
  recinto_id: uuid("recinto_id"),
  definition_code: text("definition_code"),
  definition_version: integer("definition_version"),
  parameters: jsonb("parameters"),
  cutoff_at: timestamp("cutoff_at", { withTimezone: true }),
  status: text("status"),
  row_count: integer("row_count"),
  data_hash: text("data_hash"),
  error: text("error"),
});
export const reportExports = ops.table("report_exports", {
  ...reportBase(),
  run_id: uuid("run_id"),
  format: text("format"),
  content: text("content"),
  sha256: text("sha256"),
  expires_at: timestamp("expires_at", { withTimezone: true }),
  downloads: integer("downloads"),
});

const instant = (name: string) => timestamp(name, { withTimezone: true });
export const reconciliationItems = ops.table("reconciliation_items", {
  ...reportBase(),
  recinto_id: uuid("recinto_id"),
  kind: text("kind"),
  entity_type: text("entity_type"),
  entity_id: uuid("entity_id"),
  reference: text("reference"),
  expected: text("expected"),
  found: text("found"),
  detected_at: instant("detected_at"),
  last_seen: instant("last_seen"),
  status: text("status"),
  explanation: text("explanation"),
  resolved_by: uuid("resolved_by"),
  explained_at: instant("explained_at"),
  corrected_at: instant("corrected_at"),
});
export const reconciliationChecks = ops.table("reconciliation_checks", {
  ...reportBase(),
  kind: text("kind"),
  checked_at: instant("checked_at"),
});

export const pilots = ops.table("pilots", {
  ...reportBase(),
  plan: jsonb("plan"),
  legal_by: uuid("legal_by"),
  agreed_at: instant("agreed_at"),
  snapshot: jsonb("snapshot"),
  captured_at: instant("captured_at"),
  report: text("report"),
  digest: text("digest"),
});
export const pilotDecisions = ops.table("pilot_decisions", {
  ...reportBase(),
  pilot_id: uuid("pilot_id"),
  responsibility: text("responsibility"),
  digest: text("digest"),
  accepted: boolean("accepted"),
  reason: text("reason"),
});

export const messages = ops.table("messages", {
  ...reportBase(),
  counterparty_org_id: uuid("counterparty_org_id"),
  standard: text("standard"),
  type: text("type"),
  reference: text("reference"),
  function: text("function"),
  thread: text("thread"),
  replaces_id: uuid("replaces_id"),
  subject_type: text("subject_type"),
  subject_id: uuid("subject_id"),
  title: text("title"),
  body: text("body"),
  data: jsonb("data"),
  status: text("status"),
  answered_at: instant("answered_at"),
  answered_by: uuid("answered_by"),
  reason: text("reason"),
});
