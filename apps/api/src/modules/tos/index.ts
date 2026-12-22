import { Module, Controller, Get, Post, Body, Param } from "@nestjs/common";
import type { z } from "zod";
import { inputs } from "@repo/contracts/tos/plan";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../platform/http/request-context.js";
import { ZodPipe } from "../../platform/http/zod.pipe.js";
import { PlanService } from "./application/plan.service.js";
@Controller()
class PlanController {
  constructor(private readonly service: PlanService) {}
  @Get("tos/plan")
  @Requires("tos.call.manage")
  agenda(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, false);
  }
  @Get("tos/approvals")
  @Requires("tos.berth.approve")
  review(@CurrentSession() ctx: SessionContext) {
    return this.service.read(ctx, true);
  }
  @Post("tos/qualifications")
  @Requires("tos.berth.approve")
  qualify(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.qualify)) body: z.output<typeof inputs.qualify>,
  ) {
    return this.service.run(ctx, { kind: "qualify", body, id: "" });
  }
  @Post("tos/terminals")
  @Requires("tos.call.manage")
  site(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.site)) body: z.output<typeof inputs.site>,
  ) {
    return this.service.run(ctx, { kind: "site", body, id: "" });
  }
  @Post("tos/berths")
  @Requires("tos.berth.plan")
  berth(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.berth)) body: z.output<typeof inputs.berth>,
  ) {
    return this.service.run(ctx, { kind: "berth", body, id: "" });
  }
  @Post("tos/announcements/:id/accept")
  @Requires("tos.call.manage")
  announcement(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.announcement))
    body: z.output<typeof inputs.announcement>,
  ) {
    return this.service.run(ctx, { kind: "announcement", body, id });
  }
  @Post("tos/vessel-calls/:id/berth-plans")
  @Requires("tos.berth.plan")
  plan(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.plan)) body: z.output<typeof inputs.plan>,
  ) {
    return this.service.run(ctx, { kind: "plan", body, id: id });
  }
  @Post("tos/berth-plans/:id/approve")
  @Requires("tos.berth.approve")
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.approve)) body: z.output<typeof inputs.approve>,
  ) {
    return this.service.run(ctx, { kind: "approve", body, id: id });
  }
  @Post("tos/equipment")
  @Requires("tos.job.manage")
  equipment(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.equipment))
    body: z.output<typeof inputs.equipment>,
  ) {
    return this.service.run(ctx, { kind: "equipment", body, id: "" });
  }
  @Post("tos/equipment/:id/inspections")
  @Requires("tos.job.manage")
  inspect(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.inspect)) body: z.output<typeof inputs.inspect>,
  ) {
    return this.service.run(ctx, { kind: "inspect", body, id: id });
  }
  @Post("tos/equipment-jobs")
  @Requires("tos.job.manage")
  job(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.job)) body: z.output<typeof inputs.job>,
  ) {
    return this.service.run(ctx, { kind: "job", body, id: "" });
  }
}
import { MessagingModule } from "../messaging/index.js";
import { YardController } from "./http/yard.controller.js";
import { YardService } from "./application/yard.service.js";
import { GateController } from "./http/gate.controller.js";
import { GateService } from "./application/gate.service.js";
import { TransferController } from "./http/transfer.controller.js";
import { Transfers } from "./application/transfers.js";
export { TransferConsumer } from "./application/transfer.consumer.js";
@Module({
  imports: [MessagingModule],
  controllers: [
    PlanController,
    YardController,
    GateController,
    TransferController,
  ],
  providers: [PlanService, YardService, GateService, Transfers],
})
export class TosModule {}

export { terminalDashboard } from "./dashboard.js";
export { transferComparisons } from "./comparisons.js";
