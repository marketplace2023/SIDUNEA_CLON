import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/payments";
import { officialNumber } from "@repo/contracts/customs/operations";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { PaymentService } from "../application/payment.service.js";
type Params = z.output<typeof sessionParams>;
@Controller("customs")
export class PaymentController {
  constructor(private readonly service: PaymentService) {}
  @Get("bulletins")
  @Requires("fiscal.record.read")
  list(@CurrentSession() ctx: SessionContext) {
    return this.service.list(ctx);
  }
  @Post("bulletins/:id/payment")
  @Requires("customs.evidence.record")
  record(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.paymentInput))
    body: z.output<typeof schema.paymentInput>,
  ) {
    return this.service.record(ctx, id, body);
  }
  @Post("duty-payments/:id/decision")
  @Requires("fiscal.evidence.review")
  decide(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.paymentDecision))
    body: z.output<typeof schema.paymentDecision>,
  ) {
    return this.service.decide(ctx, id, body);
  }
  @Post("exit-passes/:id/official")
  @Requires("customs.evidence.record")
  official(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(officialNumber)) body: z.output<typeof officialNumber>,
  ) {
    return this.service.official(ctx, id, body);
  }
}
