import { z } from "zod";
import { pageOf } from "../common/page.js";
import { sessionParams } from "../identity/auth.js";
import { reasonBody } from "../identity/members.js";
import { purchasableListing } from "./purchasing.js";
import {
  availabilityReplace,
  availabilitySlot,
  category,
  categoryBody,
  listing,
  listingBody,
  manageQuery,
  moderateBody,
  publicListing,
  publicSeller,
  searchQuery,
  sellerBody,
  sellerProfile,
  slugParams,
  tariffBody,
} from "./catalog.js";

const open = { access: "public" } as const;
const seller = {
  access: "session",
  permission: "market.seller.manage",
} as const;
const manage = {
  access: "session",
  permission: "market.listing.manage",
} as const;
const moderator = {
  access: "platform",
  permission: "market.listing.moderate",
} as const;
const prices = {
  access: "session",
  permission: "market.price.manage",
} as const;
const personal = { access: "session" } as const;
const get = {
  method: "get",
  status: 200,
  errors: [400, 401, 403, 404],
} as const;
const create = {
  method: "post",
  status: 201,
  errors: [400, 401, 403, 404, 409, 422, 428],
} as const;
const versioned = {
  status: 200,
  errors: create.errors,
  ifMatch: true,
} as const;
const againstListing = {
  ...versioned,
  params: sessionParams,
  response: listing,
};
const favorites = { params: slugParams, status: 204, errors: get.errors };

export const marketRoutes = [
  {
    ...open,
    ...get,
    path: "/v1/market/search",
    query: searchQuery,
    response: pageOf(publicListing),
  },
  {
    ...open,
    ...get,
    path: "/v1/market/services/{slug}",
    params: slugParams,
    response: purchasableListing,
  },
  {
    ...open,
    ...get,
    path: "/v1/market/sellers/{slug}",
    params: slugParams,
    response: publicSeller,
  },
  {
    ...open,
    ...get,
    path: "/v1/market/categories",
    response: z.array(category),
  },
  {
    ...moderator,
    ...create,
    path: "/v1/market/categories",
    request: categoryBody,
    response: category,
  },
  {
    ...moderator,
    ...versioned,
    method: "patch",
    path: "/v1/market/categories/{id}",
    params: sessionParams,
    request: categoryBody,
    response: category,
  },
  {
    ...personal,
    ...get,
    path: "/v1/market/seller-profile",
    response: z.object({ profile: sellerProfile.nullable() }),
  },
  {
    ...seller,
    ...create,
    path: "/v1/market/seller-profile",
    request: sellerBody,
    response: sellerProfile,
  },
  {
    ...seller,
    ...versioned,
    method: "patch",
    path: "/v1/market/seller-profile",
    request: sellerBody,
    response: sellerProfile,
  },
  {
    ...manage,
    ...get,
    path: "/v1/market/listings",
    query: manageQuery,
    response: pageOf(listing),
  },
  {
    ...manage,
    ...create,
    path: "/v1/market/listings",
    request: listingBody,
    response: listing,
  },
  {
    ...manage,
    ...againstListing,
    method: "patch",
    path: "/v1/market/listings/{id}",
    request: listingBody,
  },
  {
    ...manage,
    ...againstListing,
    method: "post",
    path: "/v1/market/listings/{id}/submit",
  },
  {
    ...moderator,
    ...get,
    path: "/v1/market/moderation",
    query: manageQuery,
    response: pageOf(listing),
  },
  {
    ...moderator,
    ...againstListing,
    method: "post",
    path: "/v1/market/listings/{id}/moderate",
    request: moderateBody,
  },
  {
    ...manage,
    ...againstListing,
    method: "post",
    path: "/v1/market/listings/{id}/suspend",
    request: reasonBody,
  },
  {
    ...manage,
    ...againstListing,
    method: "post",
    path: "/v1/market/listings/{id}/resume",
  },
  {
    ...prices,
    ...againstListing,
    ...create,
    path: "/v1/market/listings/{id}/price-lists",
    request: tariffBody,
  },
  {
    ...prices,
    ...againstListing,
    method: "post",
    path: "/v1/market/price-lists/{id}/activate",
  },
  {
    ...prices,
    ...get,
    path: "/v1/market/listings/{id}/availability",
    params: sessionParams,
    response: z.array(availabilitySlot),
  },
  {
    ...prices,
    ...versioned,
    method: "put",
    path: "/v1/market/listings/{id}/availability",
    params: sessionParams,
    request: availabilityReplace,
    response: z.array(availabilitySlot),
  },
  {
    ...personal,
    ...get,
    path: "/v1/market/favorites",
    response: z.array(z.object({ slug: z.string(), title: z.string() })),
  },
  {
    ...personal,
    ...favorites,
    method: "put",
    path: "/v1/market/favorites/{slug}",
  },
  {
    ...personal,
    ...favorites,
    method: "delete",
    path: "/v1/market/favorites/{slug}",
  },
] as const;
