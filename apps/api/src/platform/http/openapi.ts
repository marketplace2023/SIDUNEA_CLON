import { Controller, Get } from "@nestjs/common";
import { z } from "zod";
import { problemSchema } from "@repo/contracts/common/problem";
import { healthSchema } from "@repo/contracts/system/health";
import { authRoutes } from "@repo/contracts/identity/auth";
import { organizationRoutes } from "@repo/contracts/identity/organization-routes";
import { platformRoutes } from "@repo/contracts/platform-routes";
import { marketRoutes } from "@repo/contracts/market/routes";
import { purchaseRoutes } from "@repo/contracts/market/purchase-routes";
import { supportRoutes } from "@repo/contracts/ops/support-routes";
import { exchangeRoutes } from "@repo/contracts/customs/exchange";
import { messageRoutes } from "@repo/contracts/ops/messages";
import { operationRoutes } from "@repo/contracts/customs/operation-routes";
import { fileRoutes } from "@repo/contracts/agd/files";
import { releaseRoutes } from "@repo/contracts/agd/release-routes";
import { procurementRoutes } from "@repo/contracts/erp/procurement-routes";
import { dashboardRoutes } from "@repo/contracts/ops/dashboards";
import { reconciliationRoutes } from "@repo/contracts/ops/reconciliation";
import { pilotRoutes } from "@repo/contracts/ops/pilots";
import { reportRoutes } from "@repo/contracts/ops/reports";
import { certificateRoutes } from "@repo/contracts/lms/certificates";
import { examRoutes } from "@repo/contracts/lms/exams";
import { lmsRoutes } from "@repo/contracts/lms/courses";
import { transferRoutes } from "@repo/contracts/tos/transfer-routes";
import { gateRoutes } from "@repo/contracts/tos/gate-routes";
import { yardRoutes } from "@repo/contracts/tos/yard-routes";
import { tosRoutes } from "@repo/contracts/tos/routes";
import { erpRoutes } from "@repo/contracts/erp/routes";
import { fiscalRoutes } from "@repo/contracts/fiscal/routes";
import { tariffRoutes } from "@repo/contracts/fiscal/tariff";
import { regimeRoutes } from "@repo/contracts/customs/regime-routes";
import { selectivityRoutes } from "@repo/contracts/customs/selectivity-routes";
import { manifestRoutes } from "@repo/contracts/customs/manifest-routes";
import { customsRoutes } from "@repo/contracts/customs/routes";
import { agdRoutes } from "@repo/contracts/agd/routes";
import { receptionRoutes } from "@repo/contracts/agd/reception-routes";
import { followupRoutes } from "@repo/contracts/agd/followup-routes";
import { custodyOperationsRoutes } from "@repo/contracts/agd/operations-routes";
import { Public } from "./access.js";

const json = (schema: z.ZodType) => ({
  "application/json": { schema: z.toJSONSchema(schema) },
});
const problem = {
  "application/problem+json": { schema: z.toJSONSchema(problemSchema) },
};

const binary = { schema: { type: "string", format: "binary" } };

function applicationPaths() {
  const paths: Record<string, Record<string, object>> = {};
  for (const route of [
    ...authRoutes,
    ...organizationRoutes,
    ...platformRoutes,
    ...marketRoutes,
    ...purchaseRoutes,
    ...supportRoutes,
    ...messageRoutes,
    ...exchangeRoutes,
    ...agdRoutes,
    ...customsRoutes,
    ...manifestRoutes,
    ...selectivityRoutes,
    ...regimeRoutes,
    ...releaseRoutes,
    ...fileRoutes,
    ...erpRoutes,
    ...tosRoutes,
    ...yardRoutes,
    ...gateRoutes,
    ...transferRoutes,
    ...lmsRoutes,
    ...examRoutes,
    ...dashboardRoutes,
    ...reconciliationRoutes,
    ...pilotRoutes,
    ...reportRoutes,
    ...certificateRoutes,
    ...procurementRoutes,
    ...fiscalRoutes,
    ...tariffRoutes,
    ...operationRoutes,
    ...receptionRoutes,
    ...followupRoutes,
    ...custodyOperationsRoutes,
  ]) {
    const responses: Record<string, object> = {};
    for (const code of route.errors)
      responses[code] = {
        description: "Solicitud rechazada",
        content: problem,
      };
    const responseContent = {
      ...("response" in route && route.response ? json(route.response) : {}),
      ...("content" in route &&
      (route.content === "report" || route.content === "pilot")
        ? {
            ...(route.content === "pilot"
              ? { "application/json": binary }
              : {}),
            "application/pdf": binary,
            "text/csv": binary,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
              binary,
          }
        : {}),
      ...("content" in route && route.content === "file"
        ? { "application/octet-stream": binary }
        : {}),
      ...("content" in route && route.content === "pdf"
        ? { "application/pdf": binary }
        : {}),
      ...("content" in route && route.content === "csv"
        ? { "text/csv": binary }
        : {}),
    };
    responses[route.status] = {
      description: "Operación completada",
      ...(Object.keys(responseContent).length
        ? { content: responseContent }
        : {}),
    };
    paths[route.path] ??= {};
    paths[route.path]![route.method] = {
      security: route.access === "public" ? [] : [{ session: [] }],
      "x-agd-access": route.access,
      ...("permission" in route
        ? { "x-agd-permission": route.permission }
        : {}),
      ...("request" in route && route.request
        ? {
            requestBody: {
              required: true,
              content:
                "multipart" in route
                  ? {
                      "multipart/form-data": {
                        schema: {
                          type: "object",
                          properties: {
                            ...(route.multipart === "file"
                              ? {}
                              : {
                                  metadata: {
                                    type: "string",
                                    contentMediaType: "application/json",
                                    contentSchema: z.toJSONSchema(
                                      route.request,
                                      {
                                        io: "input",
                                      },
                                    ),
                                  },
                                }),
                            file: binary.schema,
                          },
                          required:
                            route.multipart === "file"
                              ? ["file"]
                              : ["metadata", "file"],
                        },
                      },
                    }
                  : {
                      "application/json": {
                        schema: z.toJSONSchema(route.request, { io: "input" }),
                      },
                    },
            },
          }
        : {}),
      parameters: [
        ...("params" in route && route.params
          ? Object.entries(route.params.shape).map(([name, schema]) => ({
              name,
              in: "path",
              required: true,
              schema: z.toJSONSchema(schema as z.ZodType),
            }))
          : []),
        ...("query" in route && route.query
          ? Object.entries(route.query.shape).map(([name, shape]) => {
              const schema = shape as z.ZodType;
              return {
                name,
                in: "query",
                required: !schema.isOptional(),
                schema: z.toJSONSchema(schema, { io: "input" }),
              };
            })
          : []),
        ...("multipart" in route || "idempotent" in route
          ? [
              {
                name: "Idempotency-Key",
                in: "header",
                required: true,
                schema: { type: "string" },
              },
            ]
          : []),
        ...("ifMatch" in route && route.ifMatch
          ? [
              {
                name: "If-Match",
                in: "header",
                required: true,
                schema: { type: "string" },
              },
            ]
          : []),
        ...(route.access !== "public" && route.method !== "get"
          ? [
              {
                name: "X-CSRF-Token",
                in: "header",
                required: true,
                schema: { type: "string" },
              },
            ]
          : []),
      ],
      responses,
    };
  }
  return paths;
}

@Controller("openapi.json")
export class OpenApiController {
  @Get()
  @Public()
  describe() {
    return {
      openapi: "3.1.0",
      info: {
        title: "AGD",
        version: "1.0.0",
        description: "API del ecosistema AGD",
      },
      components: {
        securitySchemes: {
          session: { type: "apiKey", in: "cookie", name: "agd_session" },
        },
      },
      paths: {
        "/v1/health": {
          get: {
            responses: {
              "200": {
                description: "Estado de dependencias",
                content: json(healthSchema),
              },
              "503": {
                description: "Base de datos no disponible",
                content: problem,
              },
            },
          },
        },
        "/v1/openapi.json": {
          get: { responses: { "200": { description: "Contrato OpenAPI" } } },
        },
        ...applicationPaths(),
      },
    };
  }
}
