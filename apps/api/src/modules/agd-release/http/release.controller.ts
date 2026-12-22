import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/agd/release";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires, RecentMfa } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ReleaseService } from "../application/release.service.js";
@Controller("agd")
export class ReleaseController {
  constructor(private readonly service: ReleaseService) {}
  @Post("non-subject/declare")
  @Requires("customs.case.edit")
  declareExclusion(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.declareExclusion))
    b: z.output<typeof schema.declareExclusion>,
  ) {
    return this.service.exclusion(ctx, b);
  }
  @Post("non-subject/review")
  @Requires("customs.case.review")
  reviewExclusion(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.reviewExclusion))
    b: z.output<typeof schema.reviewExclusion>,
  ) {
    return this.service.exclusion(ctx, b);
  }
  @Get("release-orders")
  @Requires("agd.release.read")
  workspace(@CurrentSession() ctx: SessionContext) {
    return this.service.workspace(ctx);
  }
  @Get("exit-controls")
  @Requires("agd.exit.read")
  exitControls(@CurrentSession() ctx: SessionContext) {
    return this.service.exitControls(ctx);
  }
  @Get("picking-orders")
  @Requires("wms.outbound.execute")
  pickingOrders(@CurrentSession() ctx: SessionContext) {
    return this.service.pickingQueue(ctx);
  }

  @Get("release-orders/:id/picking")
  @Requires("wms.outbound.execute")
  pickingTasks(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.pickingTasks(ctx, id);
  }

  @Post("release-orders/:id/picking")
  @Requires("wms.outbound.execute")
  @HttpCode(200)
  pickingScan(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.pickingScan))
    body: z.output<typeof schema.pickingScan>,
  ) {
    return this.service.confirmPicking(ctx, id, body);
  }
  @Post("release-orders")
  @Requires("agd.release.request")
  request(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.request)) body: z.output<typeof schema.request>,
  ) {
    return this.service.request(ctx, body);
  }
  @Post("release-orders/:id/evaluate")
  @Requires("agd.release.read")
  evaluate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.evaluate)) body: z.output<typeof schema.evaluate>,
  ) {
    return this.service.run(ctx, id, { kind: "evaluate", body });
  }
  @Post("release-orders/:id/waivers")
  @Requires("agd.release.request")
  waiver(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.waiver)) body: z.output<typeof schema.waiver>,
  ) {
    return this.service.run(ctx, id, { kind: "waiver", body });
  }
  @Post("release-waivers/:id/approve")
  @Requires("agd.release.waive")
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.approve)) body: z.output<typeof schema.approve>,
  ) {
    return this.service.run(ctx, id, { kind: "approve", body });
  }
  @Post("release-orders/:id/authorize")
  @Requires("agd.release.authorize")
  @RecentMfa()
  authorize(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.authorize))
    body: z.output<typeof schema.authorize>,
  ) {
    return this.service.run(ctx, id, { kind: "authorize", body });
  }
  @Post("release-orders/:id/prepare")
  @Requires("agd.dispatch.execute")
  prepare(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.prepare)) body: z.output<typeof schema.prepare>,
  ) {
    return this.service.run(ctx, id, { kind: "prepare", body });
  }
  @Post("release-orders/:id/deliver")
  @Requires("agd.dispatch.execute")
  deliver(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.deliver)) body: z.output<typeof schema.deliver>,
  ) {
    return this.service.run(ctx, id, { kind: "deliver", body });
  }
  @Post("gate-passes/:id/inspection")
  @Requires("agd.cini.record")
  inspect(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.inspect)) body: z.output<typeof schema.inspect>,
  ) {
    return this.service.run(ctx, id, { kind: "inspect", body });
  }
  @Post("gate-passes/:id/control")
  @Requires("agd.exit.control")
  control(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.control)) body: z.output<typeof schema.control>,
  ) {
    return this.service.run(ctx, id, { kind: "control", body });
  }
  @Post("gate-passes/:id/resolution")
  @Requires("customs.hold.lift")
  resolve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.resolve)) body: z.output<typeof schema.resolve>,
  ) {
    return this.service.run(ctx, id, { kind: "resolve", body });
  }
  @Post("gate-passes/:id/exit")
  @Requires("agd.gate.operate")
  exit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.exit)) body: z.output<typeof schema.exit>,
  ) {
    return this.service.run(ctx, id, { kind: "exit", body });
  }
  @Post("release-orders/:id/revert")
  @Requires("agd.release.authorize")
  revert(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.revert)) body: z.output<typeof schema.revert>,
  ) {
    return this.service.run(ctx, id, { kind: "revert", body });
  }
  @Post("release-orders/:id/cancel")
  @Requires("agd.release.request")
  cancel(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.cancel)) body: z.output<typeof schema.cancel>,
  ) {
    return this.service.run(ctx, id, { kind: "cancel", body });
  }
}
