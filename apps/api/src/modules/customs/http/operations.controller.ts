import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/operations";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { OperationsService } from "../application/operations.service.js";
@Controller("customs")
export class OperationsController {
  constructor(private readonly service: OperationsService) {}
  @Get("catalog")
  @Requires("customs.case.read")
  catalog(@CurrentSession() ctx: SessionContext) {
    return this.service.catalog(ctx);
  }
  @Get("cases/:id/operations")
  @Requires("customs.case.read")
  detail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.detail(ctx, id);
  }
  @Post("regimes")
  @Requires("customs.catalog.manage")
  regime(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.regime)) body: z.output<typeof schema.regime>,
  ) {
    return this.service.regime(ctx, body);
  }
  @Post("permit-requirements")
  @Requires("customs.catalog.manage")
  permit(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.permit)) body: z.output<typeof schema.permit>,
  ) {
    return this.service.permit(ctx, body);
  }
  @Post("regimes/:id/approve")
  @Requires("customs.catalog.manage")
  publish(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.publish(ctx, id);
  }
  @Post("permit-requirements/:id/approve")
  @Requires("customs.catalog.manage")
  publishPermit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.publishPermit(ctx, id);
  }
  @Post("cases/:id/regime")
  @Requires("customs.case.edit")
  start(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.selection))
    body: z.output<typeof schema.selection>,
  ) {
    return this.service.start(ctx, id, body);
  }
  @Post("cases/:id/requirements")
  @Requires("customs.case.edit")
  requirement(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.requirement))
    body: z.output<typeof schema.requirement>,
  ) {
    return this.service.requirement(ctx, id, body);
  }
  @Post("requirements/:id/document")
  @Requires("customs.case.edit")
  provide(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.evidence)) body: z.output<typeof schema.evidence>,
  ) {
    return this.service.provide(ctx, id, body);
  }
  @Post("requirements/:id/waiver")
  @Requires("customs.case.edit")
  waiver(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.reason)) body: z.output<typeof schema.reason>,
  ) {
    return this.service.waiver(ctx, id, body);
  }
  @Post("requirements/:id/waiver/approve")
  @Requires("customs.case.review")
  waive(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.waive(ctx, id);
  }
  @Post("cases/:id/official-events")
  @Requires("customs.evidence.record")
  record(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.event)) body: z.output<typeof schema.event>,
  ) {
    return this.service.record(ctx, id, body);
  }
  @Post("official-events/:id/review")
  @Requires("customs.case.review")
  reviewEvent(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.decision)) body: z.output<typeof schema.decision>,
  ) {
    return this.service.reviewEvent(ctx, id, body);
  }
  @Post("holds")
  @Requires("customs.hold.place")
  hold(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.hold)) body: z.output<typeof schema.hold>,
  ) {
    return this.service.hold(ctx, body);
  }
  @Post("holds/:id/lift")
  @Requires("customs.hold.lift")
  lift(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.lift)) body: z.output<typeof schema.lift>,
  ) {
    return this.service.lift(ctx, id, body);
  }
  @Post("discrepancies/:id/resolve")
  @Requires("customs.case.review")
  resolve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.reason)) body: z.output<typeof schema.reason>,
  ) {
    return this.service.resolve(ctx, id, body);
  }
  @Post("cases/:id/approve")
  @Requires("customs.case.review")
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.approve(ctx, id);
  }
}
