import { Controller, Get, Post, Body, Param } from "@nestjs/common";
import type { z } from "zod";
import { inputs } from "@repo/contracts/tos/transfers";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { Transfers } from "../application/transfers.js";
@Controller()
export class TransferController {
  constructor(private readonly service: Transfers) {}
  @Get("tos/transfer-orders")
  @Requires("tos.gate.operate")
  terminal(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, false);
  }
  @Get("agd/terminal-intakes")
  @Requires("agd.inbound.create")
  receiving(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, true);
  }
  @Post("agd/terminal-intakes")
  @Requires("agd.inbound.create")
  intake(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.intake)) body: z.output<typeof inputs.intake>,
  ) {
    return this.service.run(ctx, { kind: "intake", body, id: "" });
  }
  @Post("tos/transfer-orders")
  @Requires("tos.gate.operate")
  prepare(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.prepare)) body: z.output<typeof inputs.prepare>,
  ) {
    return this.service.run(ctx, { kind: "prepare", body, id: "" });
  }
  @Post("tos/transfer-orders/:id/depart")
  @Requires("tos.gate.operate")
  depart(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.depart)) body: z.output<typeof inputs.depart>,
  ) {
    return this.service.run(ctx, { kind: "depart", body, id: id });
  }
}
