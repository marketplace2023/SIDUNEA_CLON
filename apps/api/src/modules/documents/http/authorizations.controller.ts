import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import {
  authorizationBody,
  authorizationDecision,
  authorizationQuery,
} from "@repo/contracts/documents/authorizations";
import { sessionParams } from "@repo/contracts/identity/auth";
import { PlatformMode, Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { AuthorizationVerification } from "../application/authorization-verification.js";

@Controller()
export class AuthorizationsController {
  constructor(private readonly service: AuthorizationVerification) {}

  @Get("org-authorizations")
  @Requires("identity.recinto.manage")
  list(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(authorizationQuery))
    query: z.output<typeof authorizationQuery>,
  ) {
    return this.service.list(ctx, query);
  }

  @Post("org-authorizations")
  @Requires("identity.recinto.manage")
  async submit(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(authorizationBody))
    body: z.output<typeof authorizationBody>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const record = await this.service.submit(ctx, body);
    res.header("ETag", '"' + record.rowVersion + '"');
    return record;
  }

  @Get("platform/org-authorizations")
  @PlatformMode("identity.authorization.review")
  queue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(authorizationQuery))
    query: z.output<typeof authorizationQuery>,
  ) {
    return this.service.list(ctx, query, true);
  }

  @Post("org-authorizations/:id/submit")
  @HttpCode(200)
  @Requires("identity.recinto.manage")
  async refresh(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") tag: string | undefined,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const record = await this.service.refresh(ctx, params.id, ifMatch(tag));
    res.header("ETag", '"' + record.rowVersion + '"');
    return record;
  }

  @Post("platform/org-authorizations/:id/review")
  @HttpCode(200)
  @PlatformMode("identity.authorization.review")
  async review(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(authorizationDecision))
    body: z.output<typeof authorizationDecision>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const record = await this.service.review(
      ctx,
      params.id,
      ifMatch(tag),
      body,
    );
    res.header("ETag", '"' + record.rowVersion + '"');
    return record;
  }
}
