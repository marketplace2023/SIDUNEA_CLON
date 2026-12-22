// Column mappings. SQL migrations own constraints, indexes, defaults, and row policies.
import {
  date,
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
const stamp = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "string" });

export const agdSites = agd.table("agd_sites", {
  id: uuid("id").primaryKey(),
  recintoId: uuid("recinto_id").notNull(),
  releaseValidityHours: integer("release_validity_hours"),
  capacityUnits: qty("capacity_units").notNull(),
  capacityUom: text("capacity_uom").notNull(),
  allowedCargoClasses: text("allowed_cargo_classes").array().notNull(),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const warehouses = wms.table("warehouses", {
  id: uuid("id").primaryKey(),
  recintoId: uuid("recinto_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const zones = wms.table("zones", {
  id: uuid("id").primaryKey(),
  warehouseId: uuid("warehouse_id").notNull(),
  code: text("code").notNull(),
  kind: text("kind").notNull(),
  allowedCargoClasses: text("allowed_cargo_classes").array().notNull(),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const locations = wms.table("locations", {
  id: uuid("id").primaryKey(),
  zoneId: uuid("zone_id").notNull(),
  code: text("code").notNull(),
  maxHandlingUnits: integer("max_handling_units").notNull(),
  maxWeightKg: qty("max_weight_kg"),
  blockedReason: text("blocked_reason"),
  organizationId: uuid("organization_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const depositContracts = agd.table("deposit_contracts", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  siteId: uuid("site_id"),
  siteName: text("site_name"),
  capacityUom: text("capacity_uom"),
  sellerOrderId: uuid("seller_order_id").notNull(),
  versionNo: integer("version_no").notNull(),
  previousId: uuid("previous_id"),
  goodsDescription: text("goods_description").notNull(),
  cargoClass: text("cargo_class").notNull(),
  declaredValue: numeric("declared_value", { precision: 18, scale: 2 }),
  currency: text("currency").notNull(),
  startsOn: date("starts_on"),
  endsOn: date("ends_on"),
  dayCountRule: text("day_count_rule").notNull(),
  sourceTerms: jsonb("source_terms").notNull(),
  signedDocumentId: uuid("signed_document_id"),
  signedDocumentVersionId: uuid("signed_document_version_id"),
  status: text("status").notNull(),
  draftedBy: uuid("drafted_by"),
  approvedBy: uuid("approved_by"),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const contractRates = agd.table("contract_rates", {
  id: uuid("id").primaryKey(),
  contractId: uuid("contract_id").notNull(),
  sourceItemId: uuid("source_item_id").notNull(),
  concept: text("concept").notNull(),
  chargeBasis: text("charge_basis").notNull(),
  unitPrice: numeric("unit_price", { precision: 20, scale: 6 }).notNull(),
  uomCode: text("uom_code"),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const inboundOrders = agd.table("inbound_orders", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  contractId: uuid("contract_id").notNull(),
  expectedAt: stamp("expected_at").notNull(),
  origin: text("origin").notNull(),
  status: text("status").notNull(),
  authorizedBy: uuid("authorized_by"),
  authorizedAt: stamp("authorized_at"),
  authorizationId: uuid("authorization_id"),
  arrivedAt: stamp("arrived_at"),
  closedAt: stamp("closed_at"),
  closedBy: uuid("closed_by"),
  arrivedBy: uuid("arrived_by"),
  vehiclePlate: text("vehicle_plate"),
  driverName: text("driver_name"),
  driverNationalId: text("driver_national_id"),
  transportDocument: text("transport_document"),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});

export const inboundLines = agd.table("inbound_lines", {
  id: uuid("id").primaryKey(),
  inboundOrderId: uuid("inbound_order_id").notNull(),
  lineNo: integer("line_no").notNull(),
  blReference: text("bl_reference"),
  description: text("description").notNull(),
  uomCode: text("uom_code").notNull(),
  expectedQty: qty("expected_qty").notNull(),
  cargoClass: text("cargo_class").notNull(),
  organizationId: uuid("organization_id").notNull(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
  createdAt: stamp("created_at").notNull(),
  createdBy: uuid("created_by"),
  updatedAt: stamp("updated_at").notNull(),
  rowVersion: integer("row_version").notNull(),
});
