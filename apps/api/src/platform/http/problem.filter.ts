import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { STATUS_CODES } from "node:http";
import type { FastifyReply } from "fastify";
import type { Problem } from "@repo/contracts/common/problem";
import { AppError } from "./app-error.js";
import type { CrossAccessDetector } from "./not-found.js";
import type { SessionRequest } from "./request-context.js";

const sqlProblems: Record<string, [number, string]> = {
  "23505": [409, "CONFLICT"],
  "23P01": [409, "CONFLICT"],
  "23514": [422, "RULE_VIOLATION"],
  "40001": [409, "CONCURRENT_UPDATE"],
  "40P01": [409, "CONCURRENT_UPDATE"],
  "42501": [404, "NOT_FOUND"],
};

export function databaseErrorCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 8 && current instanceof Error; depth += 1) {
    const code = "code" in current ? current.code : undefined;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = current.cause;
  }
}

export function toProblem(error: unknown, traceId: string): Problem {
  const code = databaseErrorCode(error);
  const known = code ? sqlProblems[code] : undefined;
  const status =
    error instanceof AppError
      ? error.status
      : error instanceof HttpException
        ? error.getStatus()
        : (known?.[0] ?? 500);

  const problemCode =
    error instanceof AppError
      ? error.code
      : (known?.[1] ??
        (status === 404
          ? "NOT_FOUND"
          : status === 400
            ? "VALIDATION"
            : status >= 500
              ? "INTERNAL"
              : "HTTP_ERROR"));

  return {
    type: "about:blank",
    title: STATUS_CODES[status] ?? "Error",
    status,
    code: problemCode,
    traceId,
    ...(error instanceof AppError && error.detail
      ? { detail: error.detail }
      : {}),
    ...(error instanceof AppError && error.errors
      ? { errors: error.errors }
      : {}),
    ...(error instanceof AppError && error.priceChanges
      ? { priceChanges: error.priceChanges }
      : {}),
  };
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  constructor(private readonly crossAccess?: CrossAccessDetector) {}

  async catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<SessionRequest>();
    const reply = http.getResponse<FastifyReply>();
    const problem = toProblem(error, request.id);
    if (problem.status === 404)
      await this.crossAccess?.record(request.sessionContext, error);
    if (problem.code === "INTERNAL") {
      this.logger.error({
        traceId: request.id,
        error: error instanceof Error ? error.name : typeof error,
        sqlstate: databaseErrorCode(error),
      });
    }
    void reply
      .code(problem.status)
      .type("application/problem+json")
      .send(problem);
  }
}
