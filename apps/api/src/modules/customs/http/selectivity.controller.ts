import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/selectivity";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { SelectivityService } from "../application/selectivity.service.js";
type Params = z.output<typeof sessionParams>;
@Controller("customs")
export class SelectivityController {
  constructor(private readonly service: SelectivityService) {}
  @Get("selectivity")
  @Requires("customs.risk.read")
  workspace(@CurrentSession() ctx: SessionContext) {
    return this.service.workspace(ctx);
  }
  @Post("risk-matrices")
  @Requires("customs.risk.manage")
  draft(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.matrixInput))
    body: z.output<typeof schema.matrixInput>,
  ) {
    return this.service.draft(ctx, body);
  }
  @Post("risk-matrices/:id/publish")
  @Requires("customs.risk.approve")
  publish(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.service.publish(ctx, id);
  }
  @Post("selectivity/:id/inspector")
  @Requires("customs.risk.manage")
  assign(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.inspectorInput))
    body: z.output<typeof schema.inspectorInput>,
  ) {
    return this.service.assign(ctx, id, body);
  }
  @Post("selectivity/:id/audit")
  @Requires("customs.risk.manage")
  audit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.auditInput))
    body: z.output<typeof schema.auditInput>,
  ) {
    return this.service.audit(ctx, id, body);
  }
  @Post("selectivity/:id/official")
  @Requires("customs.evidence.record")
  official(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.officialChannel))
    body: z.output<typeof schema.officialChannel>,
  ) {
    return this.service.official(ctx, id, body);
  }
}
