// Column mappings for 0008. Constraints and policies live in the migration.
import { sql } from "drizzle-orm";
import {
  char,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
const market = pgSchema("market");
const id = () =>
  uuid("id")
    .primaryKey()
    .default(sql`uuidv7()`);
const time = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "string" });
const owned = () => ({
  organizationId: uuid("organization_id").notNull(),
  createdBy: uuid("created_by"),
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
  rowVersion: integer("row_version").notNull().default(1),
});
const bilateral = () => ({
  ...owned(),
  counterpartyOrgId: uuid("counterparty_org_id").notNull(),
});
const quantity = () =>
  numeric("quantity", { precision: 18, scale: 4 }).notNull();
const price = () =>
  numeric("unit_price", { precision: 20, scale: 6 }).notNull();
const total = (name = "total") =>
  numeric(name, { precision: 18, scale: 2 }).notNull();

export const rfqs = market.table("rfqs", {
  id: id(),
  code: text("code").notNull(),
  subject: text("subject").notNull(),
  requirements: text("requirements").notNull(),
  respondBy: time("respond_by").notNull(),
  status: text("status").notNull(),
  ...owned(),
});
export const invitations = market.table("rfq_invitations", {
  id: id(),
  rfqId: uuid("rfq_id").notNull(),
  code: text("code").notNull(),
  subject: text("subject").notNull(),
  requirements: text("requirements").notNull(),
  respondBy: time("respond_by").notNull(),
  status: text("status").notNull(),
  ...bilateral(),
});
export const quotations = market.table("quotations", {
  id: id(),
  rfqId: uuid("rfq_id").notNull(),
  invitationId: uuid("rfq_invitation_id").notNull(),
  code: text("code").notNull(),
  version: integer("version_no").notNull(),
  previousId: uuid("previous_id"),
  currency: text("currency").notNull(),
  total: total(),
  validUntil: time("valid_until").notNull(),
  terms: text("terms").notNull(),
  status: text("status").notNull(),
  acceptedBy: uuid("accepted_by"),
  acceptedAt: time("accepted_at"),
  ...bilateral(),
});
export const quotationLines = market.table("quotation_lines", {
  id: id(),
  quotationId: uuid("quotation_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description").notNull(),
  chargeBasis: text("charge_basis").notNull(),
  quantity: quantity(),
  days: integer("days"),
  unitPrice: price(),
  lineTotal: total("line_total"),
  ...bilateral(),
});
export const carts = market.table("carts", {
  id: id(),
  userId: uuid("user_id").notNull(),
  currency: text("currency").notNull(),
  status: text("status").notNull(),
  ...owned(),
});
export const cartItems = market.table("cart_items", {
  id: id(),
  cartId: uuid("cart_id").notNull(),
  listingId: uuid("listing_id"),
  offerId: uuid("offer_id"),
  quotationId: uuid("quotation_id"),
  slotId: uuid("slot_id"),
  sellerId: uuid("seller_id").notNull(),
  sellerName: text("seller_name").notNull(),
  description: text("description").notNull(),
  quantity: quantity(),
  days: integer("days"),
  price: jsonb("price"),
  ...owned(),
});
export const orders = market.table("orders", {
  id: id(),
  cartId: uuid("cart_id").notNull(),
  code: text("code").notNull(),
  currency: text("currency").notNull(),
  total: total(),
  status: text("status").notNull(),
  confirmedBy: uuid("confirmed_by").notNull(),
  confirmedAt: time("confirmed_at").notNull(),
  termsHash: char("terms_hash", { length: 64 }).notNull(),
  ...owned(),
});
export const sellerOrders = market.table("seller_orders", {
  id: id(),
  orderId: uuid("order_id").notNull(),
  code: text("code").notNull(),
  sellerName: text("seller_name").notNull(),
  customerName: text("customer_name").notNull(),
  currency: text("currency").notNull(),
  total: total(),
  status: text("status").notNull(),
  cancelReason: text("cancel_reason"),
  fulfilledAt: time("fulfilled_at"),
  ...bilateral(),
});
export const orderItems = market.table("order_items", {
  id: id(),
  sellerOrderId: uuid("seller_order_id").notNull(),
  listingId: uuid("listing_id"),
  quotationLineId: uuid("quotation_line_id"),
  slotId: uuid("slot_id"),
  executor: text("executor").notNull(),
  description: text("description").notNull(),
  chargeBasis: text("charge_basis").notNull(),
  quantity: quantity(),
  days: integer("days"),
  uomCode: text("uom_code"),
  unitPrice: price(),
  lineTotal: total("line_total"),
  ...bilateral(),
});
