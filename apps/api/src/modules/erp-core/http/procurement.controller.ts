import { Controller, Get, Post, Param, Body } from "@nestjs/common";
import { type z } from "zod";
import { inputs } from "@repo/contracts/erp/procurement";
import { sessionParams } from "@repo/contracts/identity/auth";
import { RecentMfa, Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ProcurementService } from "../application/procurement.service.js";
@Controller()
export class ProcurementController {
  constructor(private readonly service: ProcurementService) {}
  @Get("erp/procurement")
  @Requires("erp.ledger.read")
  overview(@CurrentSession() ctx: SessionContext) {
    return this.service.overview(ctx, false);
  }
  @Get("erp/purchase-requests")
  @Requires("erp.purchase.request")
  mine(@CurrentSession() ctx: SessionContext) {
    return this.service.overview(ctx, true);
  }
  @Post("erp/approval-limits")
  @Requires("erp.account.manage")
  limit(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.limit)) body: z.output<typeof inputs.limit>,
  ) {
    return this.service.run(ctx, { kind: "limit", body, id: "" });
  }
  @Post("erp/suppliers")
  @Requires("payments.order.prepare")
  supplier(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.supplier)) body: z.output<typeof inputs.supplier>,
  ) {
    return this.service.run(ctx, { kind: "supplier", body, id: "" });
  }
  @Post("erp/purchase-requests")
  @Requires("erp.purchase.request")
  request(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.request)) body: z.output<typeof inputs.request>,
  ) {
    return this.service.run(ctx, { kind: "request", body, id: "" });
  }
  @Post("erp/purchase-orders")
  @Requires("payments.order.prepare")
  order(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.order)) body: z.output<typeof inputs.order>,
  ) {
    return this.service.run(ctx, { kind: "order", body, id: "" });
  }
  @Post("erp/purchase-orders/:id/approve")
  @Requires("erp.purchase.approve")
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.approve)) body: z.output<typeof inputs.approve>,
  ) {
    return this.service.run(ctx, { kind: "approve", body, id: id });
  }
  @Post("erp/purchase-orders/:id/acceptances")
  @Requires("erp.purchase.request")
  receive(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.receive)) body: z.output<typeof inputs.receive>,
  ) {
    return this.service.run(ctx, { kind: "receive", body, id: id });
  }
  @Post("erp/vendor-bills")
  @Requires("payments.order.prepare")
  bill(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.bill)) body: z.output<typeof inputs.bill>,
  ) {
    return this.service.run(ctx, { kind: "bill", body, id: "" });
  }
  @Post("erp/vendor-bills/:id/approve")
  @Requires("erp.purchase.approve")
  approveBill(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.approveBill))
    body: z.output<typeof inputs.approveBill>,
  ) {
    return this.service.run(ctx, { kind: "approveBill", body, id: id });
  }
  @Post("erp/payment-orders")
  @Requires("payments.order.prepare")
  prepare(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.prepare)) body: z.output<typeof inputs.prepare>,
  ) {
    return this.service.run(ctx, { kind: "prepare", body, id: "" });
  }
  @Post("erp/payment-orders/:id/authorize")
  @Requires("payments.order.authorize")
  @RecentMfa()
  authorize(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.authorize))
    body: z.output<typeof inputs.authorize>,
  ) {
    return this.service.run(ctx, { kind: "authorize", body, id: id });
  }
  @Post("erp/payment-orders/:id/execute")
  @Requires("payments.order.prepare")
  execute(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.execute)) body: z.output<typeof inputs.execute>,
  ) {
    return this.service.run(ctx, { kind: "execute", body, id: id });
  }
  @Post("erp/budgets")
  @Requires("erp.account.manage")
  budget(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.budget)) body: z.output<typeof inputs.budget>,
  ) {
    return this.service.run(ctx, { kind: "budget", body, id: "" });
  }
  @Post("erp/budgets/:id/approve")
  @Requires("erp.purchase.approve")
  approveBudget(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.approveBudget))
    body: z.output<typeof inputs.approveBudget>,
  ) {
    return this.service.run(ctx, { kind: "approveBudget", body, id: id });
  }
}
