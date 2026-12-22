import { z } from "zod";
import { pageOf, pageQuerySchema } from "./common/page.js";
import { received, sessionParams } from "./identity/auth.js";
import { reasonBody } from "./identity/members.js";
import { organizationResult } from "./identity/organizations.js";
import { createDocumentGrant, grantResult } from "./identity/grants.js";
import {
  approveRecovery,
  completeRecovery,
  recoveryCodeResult,
  recoveryRequested,
  recoveryRequestRow,
} from "./identity/recovery.js";
import {
  documentDetail,
  documentRecord,
  documentVersion,
  docQuery,
  docTypePatch,
  docTypeValue,
  linkBody,
  reviewBody,
  uploadedDocument,
  uploadMetadata,
} from "./documents/documents.js";
import {
  organizationQueue,
  reviewOrganization,
  submitOrganization,
} from "./documents/organization-review.js";
import {
  authorizationBody,
  authorizationDecision,
  authorizationQuery,
  authorizationRecord,
} from "./documents/authorizations.js";
import {
  auditEvent,
  auditQuery,
  auditSeal,
  incidentBody,
  incidentPatch,
  incidentQuery,
  incidentRecord,
  notificationRecord,
  queueEntry,
  queueQuery,
} from "./ops/operations.js";

type Route = {
  method: "get" | "post" | "patch";
  path: `/v1/${string}`;
  access: "public" | "session" | "platform";
  permission?: string;
  request?: z.ZodType;
  response?: z.ZodType;
  params?: z.ZodObject;
  query?: z.ZodObject;
  ifMatch?: true;
  status: number;
  errors: readonly number[];
  content?: "file" | "csv";
  multipart?: true;
};
const standard = [400, 401, 403, 404] as const;
const change = [400, 401, 403, 404, 409, 422, 428] as const;
const versioned = { status: 200, ifMatch: true, errors: change } as const;
const record = { params: sessionParams, ...versioned };
const platform = { access: "platform" } as const;
const session = { access: "session" } as const;
const docRead = { ...session, permission: "docs.document.read" };
const docWrite = { ...session, permission: "docs.document.create" };
const docReview = { ...session, permission: "docs.evidence.review" };
const orgReview = { ...platform, permission: "identity.org.verify" };
const authSubmit = { ...session, permission: "identity.recinto.manage" };
const authReview = { ...platform, permission: "identity.authorization.review" };
const grantManage = { ...session, permission: "identity.grant.manage" };
const recovery = { ...platform, permission: "identity.recovery.approve" };
const queueManage = { ...platform, permission: "ops.job.manage" };
const read = { method: "get", status: 200, errors: standard } as const;
const upload = {
  method: "post",
  request: uploadMetadata,
  response: uploadedDocument,
  status: 201,
  multipart: true,
  errors: [400, 401, 403, 404, 409, 413, 422, 503],
} as const;

export const platformRoutes = [
  {
    ...docRead,
    ...read,
    path: "/v1/documents",
    query: docQuery,
    response: pageOf(documentRecord),
  },
  { ...docWrite, ...upload, path: "/v1/documents" },
  {
    ...docRead,
    ...read,
    path: "/v1/documents/{id}",
    params: sessionParams,
    response: documentDetail,
  },
  {
    ...docWrite,
    ...upload,
    path: "/v1/documents/{id}/versions",
    params: sessionParams,
  },
  {
    ...docWrite,
    method: "post",
    path: "/v1/documents/{id}/links",
    params: sessionParams,
    request: linkBody,
    status: 204,
    errors: change,
  },
  {
    ...docRead,
    ...read,
    path: "/v1/document-versions/{id}/content",
    params: sessionParams,
    query: z.object({ inline: z.literal("1").optional() }),
    content: "file",
  },
  {
    ...docReview,
    ...record,
    method: "post",
    path: "/v1/document-versions/{id}/review",
    request: reviewBody,
    response: documentVersion,
  },
  {
    ...docReview,
    ...record,
    method: "post",
    path: "/v1/document-versions/{id}/revoke",
    request: reasonBody,
    response: documentVersion,
  },
  {
    ...session,
    ...read,
    path: "/v1/document-types",
    query: z.object({ engine: z.string().trim().max(40).optional() }),
    response: z.array(docTypeValue),
  },
  {
    ...platform,
    ...versioned,
    method: "patch",
    path: "/v1/document-types/{code}",
    permission: "docs.type.manage",
    params: z.object({ code: z.string().min(1).max(180) }),
    request: docTypePatch,
    response: docTypeValue,
  },
  {
    ...session,
    ...versioned,
    method: "post",
    path: "/v1/organizations/current/submit",
    permission: "identity.org.manage",
    request: submitOrganization,
    response: organizationResult,
  },
  {
    ...orgReview,
    ...read,
    path: "/v1/platform/organizations",
    query: organizationQueue,
    response: z.array(
      organizationResult.extend({
        rifVersionId: z.uuid().nullable(),
        documentId: z.uuid().optional(),
        evidenceRowVersion: z.number().int().optional(),
      }),
    ),
  },
  {
    ...orgReview,
    ...record,
    method: "post",
    path: "/v1/platform/organizations/{id}/review",
    request: reviewOrganization,
    response: organizationResult,
  },
  {
    ...orgReview,
    ...record,
    method: "post",
    path: "/v1/platform/organizations/{id}/suspend",
    request: reasonBody,
    response: organizationResult,
  },
  {
    ...orgReview,
    ...record,
    method: "post",
    path: "/v1/platform/organizations/{id}/reactivate",
    request: reasonBody,
    response: organizationResult,
  },
  {
    ...authSubmit,
    ...read,
    path: "/v1/org-authorizations",
    query: authorizationQuery,
    response: pageOf(authorizationRecord),
  },
  {
    ...authSubmit,
    method: "post",
    path: "/v1/org-authorizations",
    request: authorizationBody,
    response: authorizationRecord,
    status: 201,
    errors: change,
  },
  {
    ...authSubmit,
    ...record,
    method: "post",
    path: "/v1/org-authorizations/{id}/submit",
    response: authorizationRecord,
  },
  {
    ...authReview,
    ...read,
    path: "/v1/platform/org-authorizations",
    query: authorizationQuery,
    response: pageOf(authorizationRecord),
  },
  {
    ...authReview,
    ...record,
    method: "post",
    path: "/v1/platform/org-authorizations/{id}/review",
    request: authorizationDecision,
    response: authorizationRecord,
  },
  {
    ...grantManage,
    ...read,
    path: "/v1/access-grants",
    response: z.array(grantResult),
  },
  {
    ...grantManage,
    method: "post",
    path: "/v1/access-grants",
    request: createDocumentGrant,
    response: grantResult,
    status: 201,
    errors: change,
  },
  {
    ...grantManage,
    ...record,
    method: "post",
    path: "/v1/access-grants/{id}/revoke",
    status: 204,
  },
  {
    access: "public",
    method: "post",
    path: "/v1/auth/recovery-requests",
    request: recoveryRequested,
    response: received,
    status: 202,
    errors: [400, 403, 422, 429],
  },
  {
    access: "public",
    method: "post",
    path: "/v1/auth/recovery/complete",
    request: completeRecovery,
    status: 204,
    errors: [400, 403, 422, 429],
  },
  {
    ...recovery,
    ...read,
    path: "/v1/platform/recovery-requests",
    response: z.array(recoveryRequestRow),
  },
  {
    ...recovery,
    method: "post",
    path: "/v1/platform/recovery-requests/{id}/approve",
    params: sessionParams,
    request: approveRecovery,
    response: recoveryCodeResult,
    status: 200,
    errors: change,
  },
  {
    ...recovery,
    method: "post",
    path: "/v1/platform/recovery-requests/{id}/reject",
    params: sessionParams,
    request: reasonBody,
    status: 204,
    errors: change,
  },
  {
    ...session,
    ...read,
    path: "/v1/audit-events",
    permission: "ops.audit.read",
    query: auditQuery,
    response: pageOf(auditEvent),
    content: "csv",
  },
  {
    ...session,
    ...read,
    path: "/v1/notifications",
    query: pageQuerySchema,
    response: pageOf(notificationRecord),
  },
  {
    ...session,
    method: "post",
    path: "/v1/notifications/{id}/read",
    status: 204,
    errors: standard,
    params: sessionParams,
  },
  {
    ...session,
    ...read,
    path: "/v1/incidents",
    permission: "ops.incident.create",
    query: incidentQuery,
    response: pageOf(incidentRecord),
  },
  {
    ...session,
    method: "post",
    path: "/v1/incidents",
    permission: "ops.incident.create",
    request: incidentBody,
    response: incidentRecord,
    status: 201,
    errors: change,
  },
  {
    ...session,
    ...record,
    method: "patch",
    path: "/v1/incidents/{id}",
    permission: "ops.incident.manage",
    request: incidentPatch,
    response: incidentRecord,
  },
  {
    ...queueManage,
    ...read,
    path: "/v1/platform/events",
    query: queueQuery,
    response: pageOf(queueEntry),
  },
  {
    ...queueManage,
    ...read,
    path: "/v1/platform/jobs",
    query: queueQuery,
    response: pageOf(queueEntry),
  },
  {
    ...queueManage,
    method: "post",
    path: "/v1/platform/events/{id}/retry",
    status: 204,
    errors: standard,
    params: sessionParams,
  },
  {
    ...queueManage,
    method: "post",
    path: "/v1/platform/jobs/{id}/retry",
    status: 204,
    errors: standard,
    params: sessionParams,
  },
  {
    ...platform,
    ...read,
    path: "/v1/platform/audit-seals",
    permission: "ops.audit.read",
    response: z.array(auditSeal),
  },
] satisfies Route[];
