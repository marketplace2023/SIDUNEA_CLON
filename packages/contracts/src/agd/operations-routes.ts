import { pageOf } from "../common/page.js";
import { sessionParams } from "../identity/auth.js";
import { setupPageQuery } from "./setup.js";
import {
  charge,
  chargeInput,
  chargeOptions,
  chargeResult,
  custodyQuery,
  custodyStock,
  inspection,
  inspectionInput,
  inspectionQuery,
  reservation,
  reservationInput,
  reservationQuery,
} from "./operations.js";

const read = {
  method: "get",
  status: 200,
  access: "permission",
  errors: [400, 401, 403, 404],
} as const;
const detail = { ...read, params: sessionParams } as const;
const command = {
  ...read,
  method: "post",
  errors: [...read.errors, 409, 422],
} as const;
const transition = {
  ...command,
  params: sessionParams,
  ifMatch: true,
  errors: [...command.errors, 428],
} as const;

export const custodyOperationsRoutes = [
  {
    ...read,
    path: "/v1/agd/inspections",
    permission: "agd.custody.read",
    query: inspectionQuery,
    response: inspection.array(),
  },
  {
    ...command,
    path: "/v1/agd/inspections",
    permission: "agd.inspection.create",
    request: inspectionInput,
    response: inspection,
    status: 201,
  },
  {
    ...read,
    path: "/v1/agd/custody-stock",
    permission: "agd.custody.read",
    query: custodyQuery,
    response: pageOf(custodyStock),
  },
  {
    ...read,
    path: "/v1/agd/custody-reservations",
    permission: "agd.release.authorize",
    query: reservationQuery,
    response: pageOf(reservation),
  },
  {
    ...command,
    status: 201,
    path: "/v1/agd/custody-reservations",
    permission: "agd.release.authorize",
    request: reservationInput,
    response: reservation,
  },
  {
    ...transition,
    path: "/v1/agd/custody-reservations/{id}/release",
    permission: "agd.release.authorize",
    response: reservation,
  },
  {
    ...detail,
    path: "/v1/agd/contracts/{id}/charge-rates",
    permission: "agd.contract.read",
    response: chargeOptions,
  },
  {
    ...detail,
    path: "/v1/agd/contracts/{id}/charges",
    permission: "agd.contract.read",
    query: setupPageQuery,
    response: pageOf(charge),
  },
  {
    ...command,
    path: "/v1/agd/charges/calculate",
    permission: "agd.charge.manage",
    request: chargeInput,
    response: chargeResult,
  },
  {
    ...transition,
    path: "/v1/agd/charges/{id}/approve",
    permission: "agd.charge.manage",
    response: charge,
  },
] as const;
