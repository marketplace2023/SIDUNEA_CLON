import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { timingSafeEqual } from "node:crypto";
import { sha256 } from "../../crypto.js";
import {
  ACCESS,
  ALLOW_SUSPENDED,
  RECENT_MFA,
  type AccessPolicy,
} from "../access.js";
import { AppError } from "../app-error.js";
import type { SessionRequest } from "../request-context.js";
import { SESSION_READER, type SessionReader } from "../session-reader.js";

export const WEB_ORIGIN = Symbol("web-origin");

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(SESSION_READER) private readonly sessions: SessionReader,
    @Inject(WEB_ORIGIN) private readonly origin: string,
  ) {}

  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    const policy = this.reflector.getAllAndOverride<AccessPolicy>(
      ACCESS,
      targets,
    );
    if (!policy) throw new AppError(403, "FORBIDDEN");

    const request = context.switchToHttp().getRequest<SessionRequest>();
    const writes = request.method !== "GET" && request.method !== "HEAD";
    if (writes && request.headers.origin !== this.origin)
      throw new AppError(403, "BAD_ORIGIN");
    if (policy.type === "public") return true;

    const rawToken = request.cookies.agd_session;
    const session = rawToken
      ? await this.sessions.readSession(rawToken, request.id, request.ip)
      : undefined;
    if (!session) throw new AppError(401, "UNAUTHENTICATED");
    const token = request.headers["x-csrf-token"];
    if (writes) {
      const candidate =
        typeof token === "string"
          ? Buffer.from(sha256(token), "hex")
          : undefined;
      if (
        !candidate ||
        session.csrfHash.length !== candidate.length ||
        !timingSafeEqual(session.csrfHash, candidate)
      ) {
        throw new AppError(403, "BAD_CSRF");
      }
    }
    if (policy.type !== "partial" && session.next !== "app") {
      throw new AppError(
        403,
        session.next === "change_password"
          ? "PASSWORD_CHANGE_REQUIRED"
          : "MFA_REQUIRED",
      );
    }
    if (
      writes &&
      session.suspended &&
      !this.reflector.getAllAndOverride(ALLOW_SUSPENDED, targets)
    ) {
      throw new AppError(403, "ORGANIZATION_SUSPENDED");
    }
    if ("permission" in policy && !session.permissions.has(policy.permission)) {
      throw new AppError(403, "FORBIDDEN");
    }
    if (policy.type === "platform") {
      if (session.orgKind !== "plataforma")
        throw new AppError(403, "FORBIDDEN");
      session.mode = "platform";
    }
    if (
      this.reflector.getAllAndOverride(RECENT_MFA, targets) &&
      (!session.mfaVerifiedAt ||
        Date.now() - session.mfaVerifiedAt.getTime() >= 900_000)
    ) {
      throw new AppError(403, "MFA_STALE");
    }
    request.sessionContext = session;
    return true;
  }
}
