import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import { sessionParams } from "@repo/contracts/identity/auth";
import {
  acceptInvitation,
  invitationRequest,
  reasonBody,
} from "@repo/contracts/identity/members";
import { Requires, SessionOnly } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { MembershipService } from "../application/membership.service.js";

@Controller()
export class MembersController {
  constructor(private readonly memberships: MembershipService) {}

  @Get("organizations/current/members")
  @Requires("identity.member.read")
  members(@CurrentSession() ctx: SessionContext) {
    return this.memberships.list(ctx);
  }

  @Get("roles")
  @Requires("identity.member.read")
  roles(@CurrentSession() ctx: SessionContext) {
    return this.memberships.roles(ctx);
  }

  @Post("organizations/current/invitations")
  @Requires("identity.member.manage")
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(invitationRequest))
    body: z.output<typeof invitationRequest>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header("Cache-Control", "no-store");
    return this.memberships.createInvitation(ctx, body);
  }

  @Get("organizations/current/invitations")
  @Requires("identity.member.manage")
  invitations(@CurrentSession() ctx: SessionContext) {
    return this.memberships.invitations(ctx);
  }

  @Delete("organizations/current/invitations/:id")
  @HttpCode(204)
  @Requires("identity.member.manage")
  delete(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
  ) {
    return this.memberships.revokeInvitation(ctx, params.id);
  }

  @Post("invitations/accept")
  @HttpCode(204)
  @SessionOnly()
  accept(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(acceptInvitation))
    body: z.output<typeof acceptInvitation>,
  ) {
    return this.memberships.accept(ctx, body.code);
  }

  @Post("memberships/:id/revoke")
  @HttpCode(204)
  @Requires("identity.member.manage")
  revoke(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ) {
    return this.memberships.revoke(
      ctx,
      params.id,
      ifMatch(version),
      body.reason,
    );
  }
}
