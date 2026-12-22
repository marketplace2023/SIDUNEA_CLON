import { inputs, transfers } from "./transfers.js";
import { saved } from "./plan.js";
import { sessionParams } from "../identity/auth.js";
export const transferRoutes = [
  {
    method: "get",
    access: "permission",
    permission: "tos.gate.operate",
    path: "/v1/tos/transfer-orders",
    status: 200,
    response: transfers,
    errors: [400, 401, 403, 404, 409, 422],
  },
  {
    method: "get",
    access: "permission",
    permission: "agd.inbound.create",
    path: "/v1/agd/terminal-intakes",
    status: 200,
    response: transfers,
    errors: [400, 401, 403, 404, 409, 422],
  },
  {
    method: "post",
    access: "permission",
    permission: "agd.inbound.create",
    path: "/v1/agd/terminal-intakes",
    status: 201,
    request: inputs.intake,
    response: saved,
    errors: [400, 401, 403, 404, 409, 422],
  },
  {
    method: "post",
    access: "permission",
    permission: "tos.gate.operate",
    path: "/v1/tos/transfer-orders",
    status: 201,
    request: inputs.prepare,
    response: saved,
    errors: [400, 401, 403, 404, 409, 422],
  },
  {
    method: "post",
    access: "permission",
    permission: "tos.gate.operate",
    path: "/v1/tos/transfer-orders/{id}/depart",
    params: sessionParams,
    status: 201,
    request: inputs.depart,
    response: saved,
    errors: [400, 401, 403, 404, 409, 422],
  },
] as const;
