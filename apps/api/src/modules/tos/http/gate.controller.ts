import { Controller, Get, Post, Body, Param } from "@nestjs/common";
import type { z } from "zod";
import { inputs } from "@repo/contracts/tos/gate";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { GateService } from "../application/gate.service.js";
@Controller()
export class GateController {
  constructor(private readonly service: GateService) {}
  @Get("tos/gate")
  @Requires("tos.gate.operate")
  desk(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, "desk");
  }
  @Get("tos/gate/agenda")
  @Requires("tos.gate.book")
  agenda(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, "agenda");
  }
  @Get("tos/gate/controls")
  @Requires("tos.hold.place")
  controls(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, "controls");
  }
  @Post("tos/gate-windows")
  @Requires("tos.call.manage")
  window(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.window)) body: z.output<typeof inputs.window>,
  ) {
    return this.service.run(ctx, { kind: "window", body, id: "" });
  }
  @Post("tos/gate-assignments")
  @Requires("tos.call.manage")
  assign(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.assign)) body: z.output<typeof inputs.assign>,
  ) {
    return this.service.run(ctx, { kind: "assign", body, id: "" });
  }
  @Post("tos/gate-deliveries")
  @Requires("tos.call.manage")
  delivery(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.delivery)) body: z.output<typeof inputs.delivery>,
  ) {
    return this.service.run(ctx, { kind: "delivery", body, id: "" });
  }
  @Post("tos/gate-appointments")
  @Requires("tos.gate.book")
  book(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.book)) body: z.output<typeof inputs.book>,
  ) {
    return this.service.run(ctx, { kind: "book", body, id: "" });
  }
  @Post("tos/gate-appointments/:id/cancel")
  @Requires("tos.gate.book")
  cancel(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.cancel)) body: z.output<typeof inputs.cancel>,
  ) {
    return this.service.run(ctx, { kind: "cancel", body, id: id });
  }
  @Post("tos/gate/in")
  @Requires("tos.gate.operate")
  enter(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.enter)) body: z.output<typeof inputs.enter>,
  ) {
    return this.service.run(ctx, { kind: "enter", body, id: "" });
  }
  @Post("tos/gate/out")
  @Requires("tos.gate.operate")
  exit(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.exit)) body: z.output<typeof inputs.exit>,
  ) {
    return this.service.run(ctx, { kind: "exit", body, id: "" });
  }
  @Post("tos/weighings")
  @Requires("tos.gate.operate")
  weigh(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.weigh)) body: z.output<typeof inputs.weigh>,
  ) {
    return this.service.run(ctx, { kind: "weigh", body, id: "" });
  }
  @Post("tos/eir-records")
  @Requires("tos.gate.operate")
  eir(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.eir)) body: z.output<typeof inputs.eir>,
  ) {
    return this.service.run(ctx, { kind: "eir", body, id: "" });
  }
  @Post("tos/container-visits/:id/holds")
  @Requires("tos.hold.place")
  hold(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.hold)) body: z.output<typeof inputs.hold>,
  ) {
    return this.service.run(ctx, { kind: "hold", body, id: id });
  }
  @Post("tos/container-holds/:id/lift")
  @Requires("tos.hold.place")
  lift(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.lift)) body: z.output<typeof inputs.lift>,
  ) {
    return this.service.run(ctx, { kind: "lift", body, id: id });
  }
}
