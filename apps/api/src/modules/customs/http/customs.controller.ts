import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
} from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/cases";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { CustomsService } from "../application/customs.service.js";
@Controller("customs")
export class CustomsController {
  constructor(private readonly service: CustomsService) {}
  @Get("mandate-options")
  @Requires("customs.mandate.create")
  options(@CurrentSession() ctx: SessionContext) {
    return this.service.options(ctx);
  }
  @Get("cases")
  @Requires("customs.case.read")
  workspace(@CurrentSession() ctx: SessionContext) {
    return this.service.workspace(ctx);
  }
  @Post("mandates")
  @Requires("customs.mandate.create")
  createMandate(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.mandateInput))
    body: z.output<typeof schema.mandateInput>,
  ) {
    return this.service.createMandate(ctx, body);
  }
  @Post("mandates/:id/review")
  @Requires("customs.mandate.review")
  @HttpCode(200)
  reviewMandate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(schema.decision)) body: z.output<typeof schema.decision>,
  ) {
    return this.service.reviewMandate(ctx, id, ifMatch(tag), body);
  }
  @Post("cases")
  @Requires("customs.case.create")
  createCase(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.caseInput))
    body: z.output<typeof schema.caseInput>,
  ) {
    return this.service.createCase(ctx, body);
  }
  @Post("cases/:id/bills-of-lading")
  @Requires("customs.case.edit")
  bill(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.billInput))
    body: z.output<typeof schema.billInput>,
  ) {
    return this.service.bill(ctx, id, body);
  }
  @Post("custody-dossiers")
  @Requires("customs.case.edit")
  propose(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.dossierInput))
    body: z.output<typeof schema.dossierInput>,
  ) {
    return this.service.propose(ctx, body);
  }
  @Post("custody-dossiers/:id/review")
  @Requires("customs.case.review")
  @HttpCode(200)
  reviewLink(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(schema.decision)) body: z.output<typeof schema.decision>,
  ) {
    return this.service.reviewLink(ctx, id, ifMatch(tag), body);
  }
}
