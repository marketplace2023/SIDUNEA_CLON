import * as schema from "./manifests.js";
import { decisionInput } from "./regimes.js";
import { empty } from "./operations.js";
import { sessionParams } from "../identity/auth.js";
const command = {
  method: "post",
  access: "permission",
  status: 201,
  response: schema.saved,
  errors: [400, 401, 403, 404, 409, 422],
} as const;
export const manifestRoutes = [
  {
    ...command,
    method: "get",
    status: 200,
    permission: "customs.manifest.read",
    path: "/v1/customs/manifests",
    response: schema.manifestWorkspace,
  },
  {
    ...command,
    permission: "customs.manifest.file",
    path: "/v1/customs/manifests",
    request: schema.manifestInput,
  },
  {
    ...command,
    permission: "customs.manifest.file",
    path: "/v1/customs/manifests/{id}/bills",
    params: sessionParams,
    request: schema.masterInput,
  },
  {
    ...command,
    permission: "customs.manifest.file",
    path: "/v1/customs/manifests/{id}/transmit",
    params: sessionParams,
    request: empty,
  },
  {
    ...command,
    permission: "customs.manifest.file",
    path: "/v1/customs/manifests/{id}/arrival",
    params: sessionParams,
    request: schema.arrivalInput,
  },
  {
    ...command,
    permission: "customs.manifest.file",
    path: "/v1/customs/manifests/{id}/void",
    params: sessionParams,
    request: schema.voidInput,
  },
  {
    ...command,
    permission: "customs.manifest.house",
    path: "/v1/customs/manifest-bills/{id}/houses",
    params: sessionParams,
    request: schema.houseInput,
  },
  {
    ...command,
    permission: "customs.manifest.read",
    path: "/v1/customs/manifest-bills/{id}/remove",
    params: sessionParams,
    request: empty,
  },
  {
    ...command,
    permission: "customs.manifest.read",
    path: "/v1/customs/manifests/{id}/reshipments",
    params: sessionParams,
    request: schema.reshipmentInput,
  },
  {
    ...command,
    permission: "customs.reshipment.decide",
    path: "/v1/customs/reshipments/{id}/decision",
    params: sessionParams,
    request: decisionInput,
  },
  {
    ...command,
    permission: "customs.manifest.read",
    path: "/v1/customs/reshipments/{id}/shipment",
    params: sessionParams,
    request: schema.shippedInput,
  },
] as const;
