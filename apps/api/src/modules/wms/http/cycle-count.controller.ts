import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import type { z } from "zod";
import {
  cycleCountInput,
  cycleCountReading,
} from "@repo/contracts/agd/cycle-counts";
import { setupPageQuery } from "@repo/contracts/agd/setup";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { CycleCountService } from "../application/cycle-count.service.js";
import { AdjustmentService } from "../application/adjustment.service.js";
import {
  adjustmentApproval,
  adjustmentInput,
} from "@repo/contracts/agd/cycle-counts";

type Params = z.output<typeof sessionParams>;
@Controller("wms")
export class CycleCountController {
  constructor(
    private readonly service: CycleCountService,
    private readonly adjustments: AdjustmentService,
  ) {}

  @Get("adjustments")
  @Requires("wms.stock.read")
  listAdjustments(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(setupPageQuery)) query: z.output<typeof setupPageQuery>,
  ) {
    return this.adjustments.list(ctx, query);
  }

  @Get("adjustment-evidence")
  @Requires("wms.adjustment.request")
  adjustmentEvidence(@CurrentSession() ctx: SessionContext) {
    return this.adjustments.evidence(ctx);
  }

  @Post("adjustments")
  @Requires("wms.adjustment.request")
  requestAdjustment(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(adjustmentInput)) body: z.output<typeof adjustmentInput>,
  ) {
    return this.adjustments.request(ctx, body);
  }

  @Post("adjustments/:id/approve")
  @Requires("wms.adjustment.approve")
  @HttpCode(200)
  approveAdjustment(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(adjustmentApproval))
    body: z.output<typeof adjustmentApproval>,
  ) {
    return this.adjustments.approve(ctx, id, ifMatch(tag), body);
  }

  @Get("count-sessions")
  @Requires("wms.stock.read")
  list(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(setupPageQuery)) query: z.output<typeof setupPageQuery>,
  ) {
    return this.service.list(ctx, query);
  }

  @Get("count-sessions/:id")
  @Requires("wms.stock.read")
  read(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.service.read(ctx, id);
  }

  @Post("count-sessions")
  @Requires("wms.count.manage")
  open(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(cycleCountInput)) body: z.output<typeof cycleCountInput>,
  ) {
    return this.service.open(ctx, body);
  }

  @Post("count-lines/:id/register")
  @Requires("wms.count.execute")
  @HttpCode(200)
  register(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(cycleCountReading))
    body: z.output<typeof cycleCountReading>,
  ) {
    return this.service.register(ctx, id, ifMatch(tag), body);
  }

  @Post("count-sessions/:id/close")
  @Requires("wms.count.manage")
  @HttpCode(200)
  close(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.service.close(ctx, id, ifMatch(tag));
  }
}
