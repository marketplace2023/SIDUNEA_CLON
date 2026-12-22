// Column mappings. SQL migrations own constraints, indexes, defaults, and row policies.
import {
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const agd = pgSchema("agd");
const wms = pgSchema("wms");
const qty = (name: string) => numeric(name, { precision: 18, scale: 4 });
const stamp = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "string" });
const digest = (name: string) => char(name, { length: 64 });
const uuidArray = (name: string) => uuid(name).array();

export const receipts = wms.table("receipts", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  warehouseId: uuid("warehouse_id").notNull(),
  sourceId: uuid("source_id").notNull(),
  status: text("status").notNull(),
  startedAt: stamp("started_at").notNull(),
  confirmedAt: stamp("confirmed_at"),
  confirmedBy: uuid("confirmed_by"),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const items = wms.table("items", {
  id: uuid("id").primaryKey(),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  uomCode: text("uom_code").notNull(),
  cargoClass: text("cargo_class").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const receiptLines = wms.table("receipt_lines", {
  id: uuid("id").primaryKey(),
  receiptId: uuid("receipt_id").notNull(),
  sourceLineId: uuid("source_line_id").notNull(),
  lineNo: integer("line_no").notNull(),
  itemId: uuid("item_id").notNull(),
  expectedQty: qty("expected_qty").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const receiptCounts = wms.table("receipt_counts", {
  id: uuid("id").primaryKey(),
  receiptLineId: uuid("receipt_line_id").notNull(),
  attempt: smallint("attempt").notNull(),
  quantity: qty("quantity").notNull(),
  damaged: qty("damaged").notNull(),
  countedBy: uuid("counted_by").notNull(),
  countedAt: stamp("counted_at").notNull(),
  photoVersionIds: uuidArray("photo_version_ids").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const lots = wms.table("lots", {
  id: uuid("id").primaryKey(),
  itemId: uuid("item_id").notNull(),
  code: text("code").notNull(),
  receiptLineId: uuid("receipt_line_id").notNull(),
  externalRef: text("external_ref"),
  receivedAt: stamp("received_at").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const handlingUnits = wms.table("handling_units", {
  id: uuid("id").primaryKey(),
  lpn: text("lpn").notNull(),
  sscc: text("sscc"),
  lotId: uuid("lot_id").notNull(),
  quantity: qty("quantity").notNull(),
  reserved: qty("reserved").notNull(),
  grossWeightKg: qty("gross_weight_kg"),
  stockStatus: text("stock_status").notNull(),
  locationId: uuid("location_id"),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const stockMoves = wms.table("stock_moves", {
  id: uuid("id").primaryKey(),
  handlingUnitId: uuid("handling_unit_id").notNull(),
  lotId: uuid("lot_id").notNull(),
  kind: text("kind").notNull(),
  delta: qty("delta").notNull(),
  fromLocationId: uuid("from_location_id"),
  toLocationId: uuid("to_location_id"),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  sourceType: text("source_type").notNull(),
  sourceId: uuid("source_id").notNull(),
  reason: text("reason"),
  performedBy: uuid("performed_by").notNull(),
  performedAt: stamp("performed_at").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const quarantineCases = wms.table("quarantine_cases", {
  id: uuid("id").primaryKey(),
  handlingUnitId: uuid("handling_unit_id").notNull(),
  reason: text("reason").notNull(),
  openedBy: uuid("opened_by").notNull(),
  resolvedBy: uuid("resolved_by"),
  resolvedAt: stamp("resolved_at"),
  resolution: text("resolution"),
  resolutionVersionId: uuid("resolution_version_id"),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const custodyRecords = agd.table("custody_records", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  contractId: uuid("contract_id").notNull(),
  inboundLineId: uuid("inbound_line_id").notNull(),
  lotId: uuid("lot_id").notNull(),
  receivedQty: qty("received_qty").notNull(),
  releasedQty: qty("released_qty").notNull(),
  adjustedQty: qty("adjusted_qty").notNull(),
  uomCode: text("uom_code").notNull(),
  status: text("status").notNull(),
  custodianId: uuid("custodian_id").notNull(),
  startedAt: stamp("started_at").notNull(),
  endedAt: stamp("ended_at"),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const discrepancies = agd.table("discrepancies", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  inboundLineId: uuid("inbound_line_id").notNull(),
  custodyId: uuid("custody_id"),
  kind: text("kind").notNull(),
  expectedQty: qty("expected_qty").notNull(),
  foundQty: qty("found_qty").notNull(),
  quantity: qty("quantity").notNull(),
  description: text("description").notNull(),
  responsible: text("responsible").notNull(),
  status: text("status").notNull(),
  resolution: text("resolution"),
  resolvedBy: uuid("resolved_by"),
  evidenceVersionId: uuid("evidence_version_id"),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});

export const custodyReconciliations = agd.table("custody_reconciliations", {
  id: uuid("id").primaryKey(),
  siteId: uuid("site_id").notNull(),
  localDay: date("local_day").notNull(),
  checkedLots: integer("checked_lots").notNull(),
  differences: jsonb("differences").notNull(),
  incidentId: uuid("incident_id"),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const receptionActs = agd.table("reception_acts", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  inboundOrderId: uuid("inbound_order_id").notNull(),
  receiptId: uuid("receipt_id").notNull(),
  receivedBy: uuid("received_by").notNull(),
  carrierRepresentative: text("carrier_representative").notNull(),
  remarks: text("remarks"),
  confirmedAt: stamp("confirmed_at").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  pdfVersionId: uuid("pdf_version_id"),
  pdfRef: text("pdf_ref"),
  pdfSha256: digest("pdf_sha256"),
  signedVersionId: uuid("signed_version_id"),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});
