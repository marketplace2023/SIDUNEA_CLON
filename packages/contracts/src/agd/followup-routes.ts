import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
import { contractEvidence } from "./setup.js";
import {
  discrepancyAssignee,
  discrepancyEvidenceQuery,
  discrepancyRecord,
  discrepancyResolution,
  receptionFollowup,
  reconciliation,
} from "./followup.js";

const read = {
  method: "get",
  status: 200,
  access: "permission",
  errors: [400, 401, 403, 404],
} as const;
const command = {
  ...read,
  method: "post",
  params: sessionParams,
  ifMatch: true,
  errors: [...read.errors, 409, 422, 428],
} as const;

export const followupRoutes = [
  {
    ...read,
    path: "/v1/agd/inbound-orders/{id}/follow-up",
    params: sessionParams,
    permission: "agd.custody.read",
    response: receptionFollowup,
  },
  {
    ...read,
    path: "/v1/agd/discrepancy-evidence",
    permission: "agd.discrepancy.resolve",
    query: discrepancyEvidenceQuery,
    response: z.array(contractEvidence),
  },
  {
    ...command,
    method: "patch",
    path: "/v1/agd/discrepancies/{id}",
    permission: "agd.discrepancy.resolve",
    request: discrepancyAssignee,
    response: discrepancyRecord,
  },
  {
    ...command,
    path: "/v1/agd/discrepancies/{id}/resolve",
    permission: "agd.discrepancy.resolve",
    request: discrepancyResolution,
    response: discrepancyRecord,
  },
  {
    ...command,
    path: "/v1/agd/inbound-orders/{id}/close",
    permission: "agd.inbound.authorize",
    response: receptionFollowup,
  },
  {
    ...read,
    path: "/v1/agd/custody-reconciliation",
    permission: "ops.reconcile.manage",
    response: z.array(reconciliation),
  },
] as const;
