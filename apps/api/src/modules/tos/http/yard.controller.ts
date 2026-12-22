import { Controller, Get, Post, Body, Param } from "@nestjs/common";
import type { z } from "zod";
import { inputs } from "@repo/contracts/tos/yard";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { YardService } from "../application/yard.service.js";
@Controller()
export class YardController {
  constructor(private readonly service: YardService) {}
  @Get("tos/yard")
  @Requires("tos.yard.operate")
  yard(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, false);
  }
  @Get("tos/yard/planning")
  @Requires("tos.call.manage")
  planning(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, false);
  }
  @Get("tos/yard/approvals")
  @Requires("tos.berth.approve")
  review(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, true);
  }
  @Post("tos/yard-blocks")
  @Requires("tos.berth.plan")
  block(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.block)) body: z.output<typeof inputs.block>,
  ) {
    return this.service.run(ctx, { kind: "block", body, id: "" });
  }
  @Post("tos/cargo-lists/:id/accept")
  @Requires("tos.call.manage")
  list(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.list)) body: z.output<typeof inputs.list>,
  ) {
    return this.service.run(ctx, { kind: "list", body, id: id });
  }
  @Post("tos/stowage-plans/:id/approve")
  @Requires("tos.berth.approve")
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.approve)) body: z.output<typeof inputs.approve>,
  ) {
    return this.service.run(ctx, { kind: "approve", body, id: id });
  }
  @Post("tos/vessel-calls/:id/dock")
  @Requires("tos.call.manage")
  dock(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.dock)) body: z.output<typeof inputs.dock>,
  ) {
    return this.service.run(ctx, { kind: "dock", body, id: id });
  }
  @Post("tos/container-visits/:id/discharge")
  @Requires("tos.cargo.operate")
  discharge(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.discharge))
    body: z.output<typeof inputs.discharge>,
  ) {
    return this.service.run(ctx, { kind: "discharge", body, id: id });
  }
  @Post("tos/container-visits/:id/place")
  @Requires("tos.yard.operate")
  place(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.place)) body: z.output<typeof inputs.place>,
  ) {
    return this.service.run(ctx, { kind: "place", body, id: id });
  }
  @Post("tos/container-visits/:id/load")
  @Requires("tos.cargo.operate")
  load(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.load)) body: z.output<typeof inputs.load>,
  ) {
    return this.service.run(ctx, { kind: "load", body, id: id });
  }
  @Post("tos/equipment-jobs/:id/finish")
  @Requires("tos.cargo.operate")
  finish(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.finish)) body: z.output<typeof inputs.finish>,
  ) {
    return this.service.run(ctx, { kind: "finish", body, id: id });
  }
}
