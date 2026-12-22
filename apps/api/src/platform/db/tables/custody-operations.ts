// Column mappings. SQL migrations own constraints, indexes, defaults, and row policies.
import {
  boolean,
  customType,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const agd = pgSchema("agd");
const wms = pgSchema("wms");
const qty = (name: string) => numeric(name, { precision: 18, scale: 4 });
const money = (name: string) => numeric(name, { precision: 18, scale: 2 });
const price = (name: string) => numeric(name, { precision: 20, scale: 6 });
const stamp = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "string" });
const dateRange = customType<{ data: string }>({ dataType: () => "daterange" });

export const custodyInspections = agd.table("custody_inspections", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  custodyId: uuid("custody_id").notNull(),
  result: text("result").notNull(),
  notes: text("notes").notNull(),
  createdBy: uuid("created_by").notNull(),
  createdAt: stamp("created_at").notNull(),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const countSessions = wms.table("count_sessions", {
  id: uuid("id").primaryKey(),
  warehouseId: uuid("warehouse_id").notNull(),
  zoneId: uuid("zone_id"),
  locationId: uuid("location_id"),
  depositorId: uuid("depositor_id"),
  status: text("status").notNull(),
  closedAt: stamp("closed_at"),
  closedBy: uuid("closed_by"),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const countLines = wms.table("count_lines", {
  id: uuid("id").primaryKey(),
  sessionId: uuid("session_id").notNull(),
  locationId: uuid("location_id").notNull(),
  handlingUnitId: uuid("handling_unit_id").notNull(),
  unitVersion: integer("unit_version").notNull(),
  systemQty: qty("system_qty").notNull(),
  firstQty: qty("first_qty"),
  firstBy: uuid("first_by"),
  firstAt: stamp("first_at"),
  secondQty: qty("second_qty"),
  secondBy: uuid("second_by"),
  secondAt: stamp("second_at"),
  staleAtClose: boolean("stale_at_close"),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const adjustments = wms.table("adjustments", {
  id: uuid("id").primaryKey(),
  countLineId: uuid("count_line_id").notNull(),
  delta: qty("delta").notNull(),
  cause: text("cause").notNull(),
  versionId: uuid("version_id").notNull(),
  requestedBy: uuid("requested_by").notNull(),
  approvedBy: uuid("approved_by"),
  approvedAt: stamp("approved_at"),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const custodyReservations = agd.table("custody_reservations", {
  id: uuid("id").primaryKey(),
  requestId: uuid("request_id").notNull(),
  custodyId: uuid("custody_id").notNull(),
  quantity: qty("quantity").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull(),
  expiresAt: stamp("expires_at").notNull(),
  endedAt: stamp("ended_at"),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const reservations = wms.table("reservations", {
  id: uuid("id").primaryKey(),
  handlingUnitId: uuid("handling_unit_id").notNull(),
  quantity: qty("quantity").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: uuid("source_id").notNull(),
  status: text("status").notNull(),
  expiresAt: stamp("expires_at").notNull(),
  quarantineCaseId: uuid("quarantine_case_id"),
  pickedAt: stamp("picked_at"),
  pickedBy: uuid("picked_by"),
  pickedLabel: text("picked_label"),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const custodyCharges = agd.table("custody_charges", {
  id: uuid("id").primaryKey(),
  contractId: uuid("contract_id").notNull(),
  custodyId: uuid("custody_id").notNull(),
  rateId: uuid("rate_id").notNull(),
  sourceId: uuid("source_id").notNull(),
  concept: text("concept").notNull(),
  chargeBasis: text("charge_basis").notNull(),
  period: dateRange("period"),
  quantity: qty("quantity").notNull(),
  days: integer("days"),
  unitPrice: price("unit_price").notNull(),
  currency: text("currency").notNull(),
  amount: money("amount").notNull(),
  calculation: jsonb("calculation").notNull(),
  status: text("status").notNull(),
  approvedBy: uuid("approved_by"),
  approvedAt: stamp("approved_at"),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});
