import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import { createDocumentGrant } from "@repo/contracts/identity/grants";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { DocumentGrants } from "../application/document-grants.js";

@Controller("access-grants")
export class DocumentGrantsController {
  constructor(private readonly grants: DocumentGrants) {}
  @Get()
  @Requires("identity.grant.manage")
  list(@CurrentSession() ctx: SessionContext) {
    return this.grants.list(ctx);
  }
  @Post()
  @Requires("identity.grant.manage")
  async create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(createDocumentGrant))
    body: z.output<typeof createDocumentGrant>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const grant = await this.grants.create(ctx, body);
    reply.header("ETag", '"' + grant.rowVersion + '"');
    return grant;
  }
  @Post(":id/revoke")
  @HttpCode(204)
  @Requires("identity.grant.manage")
  revoke(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") tag: string | undefined,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
  ) {
    return this.grants.revoke(ctx, params.id, ifMatch(tag));
  }
}
