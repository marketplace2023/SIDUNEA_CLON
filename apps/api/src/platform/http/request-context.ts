import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { NextStep } from "@repo/contracts/identity/auth";
import type { CommandContext } from "../audit/audit-writer.js";
import { AppError } from "./app-error.js";

export interface SessionContext extends CommandContext {
  userId: string;
  sessionId: string;
  csrfHash: Buffer;
  orgKind?: string;
  suspended: boolean;
  next: NextStep;
  permissions: Set<string>;
  mfaVerifiedAt: Date | null;
}

export type SessionRequest = FastifyRequest & {
  sessionContext?: SessionContext;
};
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const session = context
      .switchToHttp()
      .getRequest<SessionRequest>().sessionContext;
    if (!session) throw new AppError(401, "UNAUTHENTICATED");
    return session;
  },
);
