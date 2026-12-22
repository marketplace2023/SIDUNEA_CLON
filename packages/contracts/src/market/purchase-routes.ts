import { z } from "zod";
import { pageOf } from "../common/page.js";
import { sessionParams } from "../identity/auth.js";
import { reasonBody } from "../identity/members.js";
import {
  cart,
  cartItemBody,
  confirmBody,
  order,
  priceUpdate,
  purchaseList,
  receivedRfq,
  invitationRecord,
  quotationBody,
  rfqBody,
  rfqDetail,
  rfqRecord,
  sellerOrder,
  supplierOption,
} from "./purchasing.js";

const buyer = { access: "session", permission: "market.rfq.create" } as const;
const seller = {
  access: "session",
  permission: "market.quotation.issue",
} as const;
const shopping = {
  access: "session",
  permission: "market.cart.manage",
} as const;
const orderRead = {
  access: "session",
  permission: "market.order.read",
} as const;
const read = {
  method: "get",
  status: 200,
  errors: [400, 401, 403, 404],
} as const;
const create = {
  method: "post",
  status: 201,
  errors: [400, 401, 403, 404, 409, 422, 428],
} as const;
const edit = {
  status: 200,
  params: sessionParams,
  ifMatch: true,
  errors: create.errors,
} as const;
export const purchaseRoutes = [
  {
    ...buyer,
    ...read,
    path: "/v1/market/quote-suppliers",
    response: z.array(supplierOption),
  },
  {
    ...buyer,
    ...read,
    path: "/v1/market/rfqs",
    query: purchaseList,
    response: pageOf(rfqRecord),
  },
  {
    ...buyer,
    ...create,
    path: "/v1/market/rfqs",
    request: rfqBody,
    response: rfqDetail,
  },
  {
    ...buyer,
    ...read,
    path: "/v1/market/rfqs/{id}",
    params: sessionParams,
    response: rfqDetail,
  },
  {
    ...buyer,
    ...edit,
    method: "post",
    path: "/v1/market/rfqs/{id}/cancel",
    response: rfqDetail,
  },
  {
    ...seller,
    ...read,
    path: "/v1/market/rfq-invitations",
    query: purchaseList,
    response: pageOf(invitationRecord),
  },
  {
    ...seller,
    ...read,
    path: "/v1/market/rfq-invitations/{id}",
    params: sessionParams,
    response: receivedRfq,
  },
  {
    ...seller,
    ...edit,
    ...create,
    path: "/v1/market/rfq-invitations/{id}/quotations",
    request: quotationBody,
    response: receivedRfq,
  },
  {
    ...edit,
    access: "session",
    permission: "market.quotation.accept",
    method: "post",
    path: "/v1/market/quotations/{id}/accept",
    response: rfqDetail,
  },
  { ...shopping, ...read, path: "/v1/market/cart", response: z.array(cart) },
  {
    ...shopping,
    ...create,
    path: "/v1/market/cart/items",
    request: cartItemBody,
    response: cart,
  },
  {
    ...shopping,
    ...edit,
    method: "put",
    path: "/v1/market/cart/items/{id}",
    request: priceUpdate,
    response: cart,
  },
  {
    ...shopping,
    ...edit,
    method: "delete",
    path: "/v1/market/cart/items/{id}",
    response: cart,
  },
  {
    ...create,
    access: "session",
    permission: "market.order.confirm",
    path: "/v1/market/orders/confirm",
    request: confirmBody,
    response: order,
    idempotent: true,
  },
  {
    ...orderRead,
    ...read,
    path: "/v1/market/orders",
    query: purchaseList,
    response: pageOf(order),
  },
  {
    ...orderRead,
    ...read,
    path: "/v1/market/orders/{id}",
    params: sessionParams,
    response: order,
  },
  {
    ...orderRead,
    ...read,
    path: "/v1/market/seller-orders",
    query: purchaseList,
    response: pageOf(sellerOrder),
  },
  {
    ...orderRead,
    ...read,
    path: "/v1/market/seller-orders/{id}",
    params: sessionParams,
    response: sellerOrder,
  },
  {
    ...edit,
    access: "session",
    permission: "market.order.cancel",
    method: "post",
    path: "/v1/market/seller-orders/{id}/cancel",
    request: reasonBody,
    response: sellerOrder,
  },
] as const;
