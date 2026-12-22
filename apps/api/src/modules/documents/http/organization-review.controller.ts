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
  organizationQueue,
  reviewOrganization,
  submitOrganization,
} from "@repo/contracts/documents/organization-review";
import { sessionParams } from "@repo/contracts/identity/auth";
import { reasonBody } from "@repo/contracts/identity/members";
import { PlatformMode, Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { OrganizationVerification } from "../application/organization-verification.js";

@Controller()
export class OrganizationReviewController {
  constructor(private readonly verification: OrganizationVerification) {}

  @Post("organizations/current/submit")
  @HttpCode(200)
  @Requires("identity.org.manage")
  async submit(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(submitOrganization))
    body: z.output<typeof submitOrganization>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const updated = await this.verification.submit(
      ctx,
      ifMatch(tag),
      body.rifVersionId,
    );
    reply.header("ETag", '"' + updated.rowVersion + '"');
    return updated;
  }

  @Get("platform/organizations")
  @PlatformMode("identity.org.verify")
  queue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(organizationQueue))
    params: z.output<typeof organizationQueue>,
  ) {
    return this.verification.queue(ctx, params.status);
  }

  @Post("platform/organizations/:id/review")
  @HttpCode(200)
  @PlatformMode("identity.org.verify")
  async review(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") tag: string | undefined,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(reviewOrganization))
    body: z.output<typeof reviewOrganization>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const updated = await this.verification.review(
      ctx,
      params.id,
      ifMatch(tag),
      body,
    );
    reply.header("ETag", '"' + updated.rowVersion + '"');
    return updated;
  }

  @Post("platform/organizations/:id/suspend")
  @HttpCode(200)
  @PlatformMode("identity.org.verify")
  suspend(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") tag: string | undefined,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(reasonBody)) body: z.output<typeof reasonBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.change(ctx, params.id, tag, body.reason, "suspend", reply);
  }

  @Post("platform/organizations/:id/reactivate")
  @HttpCode(200)
  @PlatformMode("identity.org.verify")
  reactivate(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") tag: string | undefined,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(reasonBody)) body: z.output<typeof reasonBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.change(ctx, params.id, tag, body.reason, "reactivate", reply);
  }

  private async change(
    ctx: SessionContext,
    id: string,
    tag: string | undefined,
    reason: string,
    action: "suspend" | "reactivate",
    reply: FastifyReply,
  ) {
    const updated = await this.verification.change(
      ctx,
      id,
      ifMatch(tag),
      action,
      reason,
    );
    reply.header("ETag", '"' + updated.rowVersion + '"');
    return updated;
  }
}
