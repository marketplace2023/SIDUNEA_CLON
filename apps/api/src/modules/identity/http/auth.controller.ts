import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";
import {
  contextBody,
  loginBody,
  loginResult,
  passwordBody,
  registerBody,
  received,
  sessionParams,
  setupBody,
  setupResult,
  verifyBody,
  confirmBody,
  confirmResult,
} from "@repo/contracts/identity/auth";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import {
  Public,
  PartialSession,
  SessionOnly,
  AllowSuspended,
} from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { IdentityService } from "../application/identity.service.js";
import type { SessionCookies } from "../infrastructure/session.repository.js";

export const AUTH_SECURE_COOKIES = Symbol("auth-secure-cookies");

@Controller("auth")
export class AuthController {
  constructor(
    private readonly identity: IdentityService,
    @Inject(AUTH_SECURE_COOKIES) private readonly secure: boolean,
  ) {}

  @Public()
  @Post("register")
  @HttpCode(202)
  async register(
    @Body(new ZodPipe(registerBody)) body: z.output<typeof registerBody>,
    @Req() request: FastifyRequest,
  ) {
    await this.identity.register(body, request.ip, request.id);
    return received.parse({ status: "recibido" });
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginBody)) body: z.output<typeof loginBody>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.identity.login(
      body,
      request.ip,
      request.headers["user-agent"],
      request.id,
    );
    this.writeCookies(reply, result.cookies);
    return loginResult.parse({ next: result.next });
  }

  @PartialSession()
  @AllowSuspended()
  @Post("mfa/setup")
  @HttpCode(200)
  async setup(
    @CurrentSession() session: SessionContext,
    @Body(new ZodPipe(setupBody)) body: z.output<typeof setupBody>,
  ) {
    return setupResult.parse(
      await this.identity.setupMfa(session, body.password),
    );
  }

  @PartialSession()
  @AllowSuspended()
  @Post("mfa/confirm")
  @HttpCode(200)
  async confirm(
    @CurrentSession() session: SessionContext,
    @Body(new ZodPipe(confirmBody)) body: z.output<typeof confirmBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.identity.verifyMfa(session, body, true);
    this.writeCookies(reply, result.cookies);
    return confirmResult.parse({ recoveryCodes: result.recoveryCodes });
  }

  @PartialSession()
  @AllowSuspended()
  @Post("mfa/verify")
  @HttpCode(204)
  async verify(
    @CurrentSession() session: SessionContext,
    @Body(new ZodPipe(verifyBody)) body: z.output<typeof verifyBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.identity.verifyMfa(session, body, false);
    this.writeCookies(reply, result.cookies);
  }

  @PartialSession()
  @AllowSuspended()
  @Post("password")
  @HttpCode(204)
  async password(
    @CurrentSession() session: SessionContext,
    @Body(new ZodPipe(passwordBody)) body: z.output<typeof passwordBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    this.writeCookies(reply, await this.identity.changePassword(session, body));
  }

  @PartialSession()
  @AllowSuspended()
  @Post("context")
  @HttpCode(200)
  async switchContext(
    @CurrentSession() session: SessionContext,
    @Body(new ZodPipe(contextBody)) body: z.output<typeof contextBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.identity.switchContext(session, body);
    this.writeCookies(reply, result.cookies);
    return result.output;
  }

  @PartialSession()
  @Get("me")
  me(@CurrentSession() session: SessionContext) {
    return this.identity.me(session);
  }

  @SessionOnly()
  @Get("sessions")
  sessions(@CurrentSession() session: SessionContext) {
    return this.identity.listSessions(session);
  }

  @SessionOnly()
  @AllowSuspended()
  @Delete("sessions/:id")
  @HttpCode(204)
  async revoke(
    @CurrentSession() session: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.identity.revokeSession(session, params.id);
    if (params.id === session.sessionId) this.clearCookies(reply);
  }

  @PartialSession()
  @AllowSuspended()
  @Post("logout")
  @HttpCode(204)
  async logout(
    @CurrentSession() session: SessionContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.identity.revokeSession(session, session.sessionId);
    this.clearCookies(reply);
  }

  private writeCookies(reply: FastifyReply, cookies: SessionCookies) {
    const base = { path: "/", secure: this.secure, sameSite: "lax" as const };
    reply.header("Cache-Control", "no-store");
    reply.setCookie("agd_session", cookies.session, {
      ...base,
      httpOnly: true,
    });
    reply.setCookie("agd_csrf", cookies.csrf, base);
  }

  private clearCookies(reply: FastifyReply) {
    reply.header("Cache-Control", "no-store");
    reply.clearCookie("agd_session", { path: "/" });
    reply.clearCookie("agd_csrf", { path: "/" });
  }
}
