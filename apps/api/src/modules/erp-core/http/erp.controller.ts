import { Controller, Get, Post, Param, Body } from "@nestjs/common";
import { type z } from "zod";
import { inputs } from "@repo/contracts/erp/records";
import { sessionParams } from "@repo/contracts/identity/auth";
import { PlatformMode, Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ErpService } from "../application/erp.service.js";
@Controller()
export class ErpController {
  constructor(private readonly service: ErpService) {}
  @Get("agd/title-workspace") @Requires("agd.title.read") titles(
    @CurrentSession() ctx: SessionContext,
  ) {
    return this.service.extra(ctx, "titles");
  }
  @Get("market/finance-moderation")
  @PlatformMode("market.dispute.manage")
  moderation(@CurrentSession() ctx: SessionContext) {
    return this.service.extra(ctx, "moderation");
  }
  @Post("fiscal/withholdings") @Requires("fiscal.book.close") withhold(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.withhold)) body: z.output<typeof inputs.withhold>,
  ) {
    return this.service.run(ctx, { kind: "withhold", body, id: "" });
  }
  @Post("fiscal/books") @Requires("fiscal.book.close") book(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.book)) body: z.output<typeof inputs.book>,
  ) {
    return this.service.run(ctx, { kind: "book", body, id: "" });
  }
  @Post("fiscal/books/:id/close") @Requires("fiscal.book.close") seal(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.seal)) body: z.output<typeof inputs.seal>,
  ) {
    return this.service.run(ctx, { kind: "seal", body, id: id });
  }
  @Post("fiscal/returns") @Requires("fiscal.book.close") file(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.file)) body: z.output<typeof inputs.file>,
  ) {
    return this.service.run(ctx, { kind: "file", body, id: "" });
  }
  @Post("agd/certificates") @Requires("agd.title.prepare") certificate(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.certificate))
    body: z.output<typeof inputs.certificate>,
  ) {
    return this.service.run(ctx, { kind: "certificate", body, id: "" });
  }
  @Post("agd/certificates/:id/issue")
  @Requires("agd.title.approve")
  issueCertificate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.issueCertificate))
    body: z.output<typeof inputs.issueCertificate>,
  ) {
    return this.service.run(ctx, { kind: "issueCertificate", body, id: id });
  }
  @Post("agd/pledges") @Requires("agd.title.prepare") pledge(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.pledge)) body: z.output<typeof inputs.pledge>,
  ) {
    return this.service.run(ctx, { kind: "pledge", body, id: "" });
  }
  @Post("agd/pledges/:id/activate") @Requires("agd.title.approve") activate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.activate)) body: z.output<typeof inputs.activate>,
  ) {
    return this.service.run(ctx, { kind: "activate", body, id: id });
  }
  @Post("agd/pledges/:id/release") @Requires("agd.title.approve") release(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.release)) body: z.output<typeof inputs.release>,
  ) {
    return this.service.run(ctx, { kind: "release", body, id: id });
  }
  @Post("market/seller-orders/:id/reviews")
  @Requires("market.review.create")
  rating(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.rating)) body: z.output<typeof inputs.rating>,
  ) {
    return this.service.run(ctx, { kind: "rating", body, id: id });
  }
  @Post("market/seller-orders/:id/disputes")
  @Requires("market.order.cancel")
  dispute(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.dispute)) body: z.output<typeof inputs.dispute>,
  ) {
    return this.service.run(ctx, { kind: "dispute", body, id: id });
  }
  @Post("market/disputes/:id/resolve")
  @PlatformMode("market.dispute.manage")
  resolve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.resolve)) body: z.output<typeof inputs.resolve>,
  ) {
    return this.service.run(ctx, { kind: "resolve", body, id: id });
  }
  @Post("market/reviews/:id/moderate")
  @PlatformMode("market.dispute.manage")
  moderate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.moderate)) body: z.output<typeof inputs.moderate>,
  ) {
    return this.service.run(ctx, { kind: "moderate", body, id: id });
  }
  @Get("erp/workspace") @Requires("market.order.read") workspace(
    @CurrentSession() ctx: SessionContext,
  ) {
    return this.service.workspace(ctx);
  }
  @Post("erp/periods") @Requires("erp.account.manage") period(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.period)) body: z.output<typeof inputs.period>,
  ) {
    return this.service.run(ctx, { kind: "period", body, id: "" });
  }
  @Post("erp/accounts") @Requires("erp.account.manage") account(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.account)) body: z.output<typeof inputs.account>,
  ) {
    return this.service.run(ctx, { kind: "account", body, id: "" });
  }
  @Post("erp/cost-centers") @Requires("erp.account.manage") center(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.center)) body: z.output<typeof inputs.center>,
  ) {
    return this.service.run(ctx, { kind: "center", body, id: "" });
  }
  @Post("erp/posting-rules") @Requires("erp.account.manage") rule(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.rule)) body: z.output<typeof inputs.rule>,
  ) {
    return this.service.run(ctx, { kind: "rule", body, id: "" });
  }
  @Post("erp/bank-accounts") @Requires("erp.account.manage") bank(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.bank)) body: z.output<typeof inputs.bank>,
  ) {
    return this.service.run(ctx, { kind: "bank", body, id: "" });
  }
  @Post("market/commission-rules") @Requires("market.settlement.review") rate(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.rate)) body: z.output<typeof inputs.rate>,
  ) {
    return this.service.run(ctx, { kind: "rate", body, id: "" });
  }
  @Post("market/seller-orders/:id/executions")
  @Requires("market.execution.register")
  execute(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.execute)) body: z.output<typeof inputs.execute>,
  ) {
    return this.service.run(ctx, { kind: "execute", body, id: id });
  }
  @Post("market/executions/:id/accept")
  @Requires("market.execution.accept")
  accept(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.accept)) body: z.output<typeof inputs.accept>,
  ) {
    return this.service.run(ctx, { kind: "accept", body, id: id });
  }
  @Post("erp/invoices/from-charges") @Requires("erp.invoice.create") charges(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.charges)) body: z.output<typeof inputs.charges>,
  ) {
    return this.service.run(ctx, { kind: "charges", body, id: "" });
  }
  @Post("erp/invoices/from-executions")
  @Requires("erp.invoice.create")
  executions(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.executions))
    body: z.output<typeof inputs.executions>,
  ) {
    return this.service.run(ctx, { kind: "executions", body, id: "" });
  }
  @Post("erp/invoices/:id/issue") @Requires("erp.invoice.issue") issue(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.issue)) body: z.output<typeof inputs.issue>,
  ) {
    return this.service.run(ctx, { kind: "issue", body, id: id });
  }
  @Post("erp/invoices/:id/credit-notes") @Requires("erp.invoice.issue") credit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.credit)) body: z.output<typeof inputs.credit>,
  ) {
    return this.service.run(ctx, { kind: "credit", body, id: id });
  }
  @Post("erp/invoices/:id/debit-notes") @Requires("erp.invoice.issue") debit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.debit)) body: z.output<typeof inputs.debit>,
  ) {
    return this.service.run(ctx, { kind: "debit", body, id: id });
  }
  @Post("erp/payment-evidence") @Requires("payments.evidence.create") payment(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.payment)) body: z.output<typeof inputs.payment>,
  ) {
    return this.service.run(ctx, { kind: "payment", body, id: "" });
  }
  @Post("erp/payments/:id/review") @Requires("payments.payment.review") review(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.review)) body: z.output<typeof inputs.review>,
  ) {
    return this.service.run(ctx, { kind: "review", body, id: id });
  }
  @Post("erp/bank-statements") @Requires("payments.bank.reconcile") statement(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.statement))
    body: z.output<typeof inputs.statement>,
  ) {
    return this.service.run(ctx, { kind: "statement", body, id: "" });
  }
  @Post("erp/reconciliations") @Requires("payments.bank.reconcile") reconcile(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.reconcile))
    body: z.output<typeof inputs.reconcile>,
  ) {
    return this.service.run(ctx, { kind: "reconcile", body, id: "" });
  }
  @Post("erp/journal-entries/:id/post") @Requires("erp.entry.post") post(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.post)) body: z.output<typeof inputs.post>,
  ) {
    return this.service.run(ctx, { kind: "post", body, id: id });
  }
  @Post("erp/journal-entries/:id/reverse") @Requires("erp.entry.post") reverse(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.reverse)) body: z.output<typeof inputs.reverse>,
  ) {
    return this.service.run(ctx, { kind: "reverse", body, id: id });
  }
  @Post("erp/periods/:id/close") @Requires("erp.period.close") close(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.close)) body: z.output<typeof inputs.close>,
  ) {
    return this.service.run(ctx, { kind: "close", body, id: id });
  }
  @Post("market/settlements") @Requires("erp.invoice.issue") settle(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.settle)) body: z.output<typeof inputs.settle>,
  ) {
    return this.service.run(ctx, { kind: "settle", body, id: "" });
  }
  @Post("market/settlements/:id/review")
  @Requires("market.settlement.review")
  confirm(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.confirm)) body: z.output<typeof inputs.confirm>,
  ) {
    return this.service.run(ctx, { kind: "confirm", body, id: id });
  }
}
