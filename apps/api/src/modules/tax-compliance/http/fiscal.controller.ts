import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/fiscal/records";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { FiscalService } from "../application/fiscal.service.js";
@Controller("fiscal")
export class FiscalController {
  constructor(private readonly service: FiscalService) {}
  @Get("workspace")
  @Requires("fiscal.record.read")
  workspace(@CurrentSession() ctx: SessionContext) {
    return this.service.workspace(ctx);
  }
  @Post("rules")
  @Requires("fiscal.rule.draft")
  draft(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.ruleInput))
    body: z.output<typeof schema.ruleInput>,
  ) {
    return this.service.draft(ctx, body);
  }
  @Post("rules/:id/approve")
  @Requires("fiscal.rule.approve")
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.approve(ctx, id);
  }
  @Post("evidence")
  @Requires("fiscal.evidence.record")
  record(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.evidenceInput))
    body: z.output<typeof schema.evidenceInput>,
  ) {
    return this.service.record(ctx, body);
  }
  @Post("evidence/:id/review")
  @Requires("fiscal.evidence.review")
  review(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.decision)) body: z.output<typeof schema.decision>,
  ) {
    return this.service.review(ctx, id, body);
  }
  @Post("evidence/:id/revoke")
  @Requires("fiscal.evidence.review")
  revoke(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.reason)) body: z.output<typeof schema.reason>,
  ) {
    return this.service.revoke(ctx, id, body);
  }
  @Post("obligations")
  @Requires("fiscal.evidence.record")
  createObligation(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.obligationInput))
    body: z.output<typeof schema.obligationInput>,
  ) {
    return this.service.createObligation(ctx, body);
  }
  @Post("obligations/:id/close")
  @Requires("fiscal.evidence.review")
  close(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.close(ctx, id);
  }
  @Post("authority-requests")
  @Requires("fiscal.rule.approve")
  request(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.requestInput))
    body: z.output<typeof schema.requestInput>,
  ) {
    return this.service.request(ctx, body);
  }
  @Post("authority-requests/:id/respond")
  @Requires("fiscal.rule.approve")
  respond(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.responseInput))
    body: z.output<typeof schema.responseInput>,
  ) {
    return this.service.respond(ctx, id, body);
  }
  @Post("authority-requests/:id/close")
  @Requires("fiscal.rule.approve")
  finish(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.finish(ctx, id);
  }
}
