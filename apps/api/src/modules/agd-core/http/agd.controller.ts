import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import type { z } from "zod";
import {
  contractEdit,
  contractSourceInput,
  inboundEdit,
  inboundInput,
  setupPageQuery,
  siteEdit,
  siteInput,
} from "@repo/contracts/agd/setup";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ContractsService } from "../application/contracts.service.js";
import { InboundService } from "../application/inbound.service.js";
import { SiteService } from "../application/site.service.js";
type Output<T extends z.ZodType> = z.output<T>;
type Params = Output<typeof sessionParams>;

@Controller("agd")
export class AgdController {
  constructor(
    private readonly sites: SiteService,
    private readonly contracts: ContractsService,
    private readonly inbound: InboundService,
  ) {}

  @Get("sites")
  @Requires("agd.contract.read")
  siteList(@CurrentSession() ctx: SessionContext) {
    return this.sites.list(ctx);
  }

  @Post("sites")
  @Requires("agd.site.manage")
  createSite(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(siteInput)) body: Output<typeof siteInput>,
  ) {
    return this.sites.create(ctx, body);
  }

  @Patch("sites/:id")
  @Requires("agd.site.manage")
  editSite(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") match: string | undefined,
    @Body(new ZodPipe(siteEdit)) body: Output<typeof siteEdit>,
  ) {
    return this.sites.edit(ctx, id, ifMatch(match), body);
  }

  @Get("contract-sources")
  @Requires("agd.contract.draft")
  sources(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(setupPageQuery)) query: Output<typeof setupPageQuery>,
  ) {
    return this.contracts.sources(ctx, query);
  }

  @Get("contract-evidence")
  @Requires("agd.contract.draft")
  evidence(@CurrentSession() ctx: SessionContext) {
    return this.contracts.evidence(ctx);
  }

  @Get("contracts")
  @Requires("agd.contract.read")
  list(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(setupPageQuery)) query: Output<typeof setupPageQuery>,
  ) {
    return this.contracts.list(ctx, query);
  }

  @Get("contracts/:id")
  @Requires("agd.contract.read")
  get(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.contracts.get(ctx, id);
  }

  @Post("contracts")
  @Requires("agd.contract.draft")
  draft(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(contractSourceInput))
    body: Output<typeof contractSourceInput>,
  ) {
    return this.contracts.create(ctx, body.sellerOrderId);
  }

  @Patch("contracts/:id")
  @Requires("agd.contract.draft")
  edit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") match: string | undefined,
    @Body(new ZodPipe(contractEdit)) body: Output<typeof contractEdit>,
  ) {
    return this.contracts.edit(ctx, id, ifMatch(match), body);
  }

  @Post("contracts/:id/submit")
  @Requires("agd.contract.draft")
  @HttpCode(200)
  submit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") match: string | undefined,
  ) {
    return this.contracts.submit(ctx, id, ifMatch(match));
  }

  @Post("contracts/:id/approve")
  @Requires("agd.contract.approve")
  @HttpCode(200)
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") match: string | undefined,
  ) {
    return this.contracts.approve(ctx, id, ifMatch(match));
  }

  @Get("inbound-orders")
  @Requires("agd.contract.read")
  inbounds(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(setupPageQuery)) query: Output<typeof setupPageQuery>,
  ) {
    return this.inbound.list(ctx, query);
  }

  @Get("inbound-orders/:id")
  @Requires("agd.contract.read")
  inboundDetail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.inbound.get(ctx, id);
  }

  @Post("inbound-orders")
  @Requires("agd.inbound.create")
  createInbound(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inboundInput)) body: Output<typeof inboundInput>,
  ) {
    return this.inbound.create(ctx, body);
  }

  @Patch("inbound-orders/:id")
  @Requires("agd.inbound.create")
  editInbound(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") match: string | undefined,
    @Body(new ZodPipe(inboundEdit)) body: Output<typeof inboundEdit>,
  ) {
    return this.inbound.edit(ctx, id, ifMatch(match), body);
  }

  @Post("inbound-orders/:id/authorize")
  @Requires("agd.inbound.authorize")
  @HttpCode(200)
  authorize(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") match: string | undefined,
  ) {
    return this.inbound.authorize(ctx, id, ifMatch(match));
  }
}
