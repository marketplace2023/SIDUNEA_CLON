import type { SessionContext } from "./request-context.js";

export const SESSION_READER = Symbol("session-reader");
export interface SessionReader {
  readSession(
    rawToken: string,
    traceId: string,
    ip: string,
  ): Promise<SessionContext | undefined>;
}
