// Column mappings. SQL migrations own constraints, indexes, and row policies.
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const market = pgSchema("market");
const range = customType<{ data: string }>({ dataType: () => "tstzrange" });
const id = () =>
  uuid("id")
    .primaryKey()
    .default(sql`uuidv7()`);
const audited = () => ({
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  createdBy: uuid("created_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  rowVersion: integer("row_version").notNull().default(1),
});
const publicable = () => ({
  ...audited(),
  organizationId: uuid("organization_id").notNull(),
  isPublic: boolean("is_public").notNull().default(false),
});

export const categories = market.table("categories", {
  id: id(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  parentId: uuid("parent_id"),
  engine: text("engine").notNull(),
  sort: integer("sort").notNull().default(0),
  ...audited(),
});
export const sellerProfiles = market.table("seller_profiles", {
  id: id(),
  slug: text("slug").notNull(),
  headline: text("headline").notNull(),
  description: text("description").notNull(),
  coverage: text("coverage")
    .array()
    .notNull()
    .default(sql`'{}'`),
  ratingAvg: numeric("rating_avg", { precision: 3, scale: 2 }),
  ratingCount: integer("rating_count").notNull().default(0),
  ...publicable(),
});
export const catalogItems = market.table("catalog_items", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  kind: text("kind").notNull(),
  executor: text("executor").notNull(),
  specs: jsonb("specs").notNull().default({}),
  ...publicable(),
});
export const catalogVariants = market.table("catalog_variants", {
  id: id(),
  catalogItemId: uuid("catalog_item_id").notNull(),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  uomCode: text("uom_code").notNull(),
  ...publicable(),
});
export const listings = market.table("listings", {
  id: id(),
  catalogItemId: uuid("catalog_item_id").notNull(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  recintoId: uuid("recinto_id"),
  mode: text("mode").notNull(),
  status: text("status").notNull().default("borrador"),
  suspendedByOrg: uuid("suspended_by_org"),
  moderationReason: text("moderation_reason"),
  moderatedBy: uuid("moderated_by"),
  searchText: text("search_text").notNull(),
  ...publicable(),
});
export const listingCategories = market.table(
  "listing_categories",
  {
    listingId: uuid("listing_id").notNull(),
    categoryId: uuid("category_id").notNull(),
    ...publicable(),
  },
  (table) => [primaryKey({ columns: [table.listingId, table.categoryId] })],
);
export const priceLists = market.table("price_lists", {
  id: id(),
  listingId: uuid("listing_id").notNull(),
  name: text("name").notNull(),
  currency: text("currency").notNull(),
  versionNo: integer("version_no").notNull(),
  validFrom: date("valid_from").notNull(),
  validUntil: date("valid_until"),
  status: text("status").notNull().default("borrador"),
  ...publicable(),
});
export const offers = market.table("offers", {
  id: id(),
  priceListId: uuid("price_list_id").notNull(),
  listingId: uuid("listing_id").notNull(),
  variantId: uuid("variant_id").notNull(),
  chargeBasis: text("charge_basis").notNull(),
  unitPrice: numeric("unit_price", { precision: 20, scale: 6 }).notNull(),
  minQuantity: numeric("min_quantity", { precision: 18, scale: 4 })
    .notNull()
    .default("1"),
  ...publicable(),
});
export const availabilitySlots = market.table("availability_slots", {
  id: id(),
  listingId: uuid("listing_id").notNull(),
  period: range("period").notNull(),
  capacity: numeric("capacity", { precision: 18, scale: 4 }).notNull(),
  committed: numeric("committed", { precision: 18, scale: 4 })
    .notNull()
    .default("0"),
  ...publicable(),
});
export const favorites = market.table(
  "favorites",
  {
    userId: uuid("user_id").notNull(),
    listingId: uuid("listing_id").notNull(),
    ...audited(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.listingId] })],
);
