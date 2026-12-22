import * as schema from "./selectivity.js";
import * as payments from "./payments.js";
import * as recognition from "./recognition.js";
import { empty, officialNumber } from "./operations.js";
import { sessionParams } from "../identity/auth.js";
const command = {
  method: "post",
  access: "permission",
  status: 201,
  response: schema.saved,
  errors: [400, 401, 403, 404, 409, 422],
} as const;
export const selectivityRoutes = [
  {
    ...command,
    method: "get",
    status: 200,
    permission: "customs.risk.read",
    path: "/v1/customs/selectivity",
    response: schema.selectivityWorkspace,
  },
  {
    ...command,
    permission: "customs.risk.manage",
    path: "/v1/customs/risk-matrices",
    request: schema.matrixInput,
  },
  {
    ...command,
    permission: "customs.risk.approve",
    path: "/v1/customs/risk-matrices/{id}/publish",
    params: sessionParams,
    request: empty,
  },
  {
    ...command,
    permission: "customs.inspection.perform",
    path: "/v1/customs/selectivity/{id}/act",
    params: sessionParams,
    request: recognition.actInput,
  },
  {
    ...command,
    permission: "customs.evidence.record",
    path: "/v1/customs/selectivity/{id}/confrontation",
    params: sessionParams,
    request: recognition.confrontationInput,
  },
  {
    ...command,
    permission: "customs.fine.decide",
    path: "/v1/customs/fines/{id}/decision",
    params: sessionParams,
    request: recognition.fineDecision,
  },
  {
    ...command,
    permission: "customs.risk.manage",
    path: "/v1/customs/selectivity/{id}/inspector",
    params: sessionParams,
    request: schema.inspectorInput,
  },
  {
    ...command,
    permission: "customs.risk.manage",
    path: "/v1/customs/selectivity/{id}/audit",
    params: sessionParams,
    request: schema.auditInput,
  },
  {
    ...command,
    permission: "customs.evidence.record",
    path: "/v1/customs/selectivity/{id}/official",
    params: sessionParams,
    request: schema.officialChannel,
  },
  {
    ...command,
    method: "get",
    status: 200,
    permission: "fiscal.record.read",
    path: "/v1/customs/bulletins",
    response: payments.bulletinList,
  },
  {
    ...command,
    permission: "customs.evidence.record",
    path: "/v1/customs/bulletins/{id}/payment",
    params: sessionParams,
    request: payments.paymentInput,
  },
  {
    ...command,
    permission: "fiscal.evidence.review",
    path: "/v1/customs/duty-payments/{id}/decision",
    params: sessionParams,
    request: payments.paymentDecision,
  },
  {
    ...command,
    permission: "customs.evidence.record",
    path: "/v1/customs/exit-passes/{id}/official",
    params: sessionParams,
    request: officialNumber,
  },
] as const;
