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
import { z } from "zod";
import {
  discrepancyAssignee,
  discrepancyResolution,
  discrepancyEvidenceQuery,
} from "@repo/contracts/agd/followup";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { FollowupService } from "../application/followup.service.js";
import { ReconciliationService } from "../application/reconciliation.service.js";

type Params = z.output<typeof sessionParams>;

@Controller("agd")
export class FollowupController {
  constructor(
    private readonly followups: FollowupService,
    private readonly reconciliation: ReconciliationService,
  ) {}

  @Get("inbound-orders/:id/follow-up")
  @Requires("agd.custody.read")
  followup(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.followups.followup(ctx, id);
  }

  @Get("discrepancy-evidence")
  @Requires("agd.discrepancy.resolve")
  evidence(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(discrepancyEvidenceQuery))
    query: z.output<typeof discrepancyEvidenceQuery>,
  ) {
    return this.followups.evidence(ctx, query.search);
  }

  @Patch("discrepancies/:id")
  @Requires("agd.discrepancy.resolve")
  assign(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(discrepancyAssignee))
    body: z.output<typeof discrepancyAssignee>,
  ) {
    return this.followups.assign(ctx, id, ifMatch(tag), body);
  }

  @Post("discrepancies/:id/resolve")
  @Requires("agd.discrepancy.resolve")
  @HttpCode(200)
  resolve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(discrepancyResolution))
    body: z.output<typeof discrepancyResolution>,
  ) {
    return this.followups.resolve(ctx, id, ifMatch(tag), body);
  }

  @Post("inbound-orders/:id/close")
  @Requires("agd.inbound.authorize")
  @HttpCode(200)
  close(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.followups.close(ctx, id, ifMatch(tag));
  }

  @Get("custody-reconciliation")
  @Requires("ops.reconcile.manage")
  reports(@CurrentSession() ctx: SessionContext) {
    return this.reconciliation.latest(ctx);
  }
}
