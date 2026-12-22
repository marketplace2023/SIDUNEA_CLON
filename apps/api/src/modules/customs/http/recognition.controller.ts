import { Body, Controller, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/recognition";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { RecognitionService } from "../application/recognition.service.js";
type Params = z.output<typeof sessionParams>;
@Controller("customs")
export class RecognitionController {
  constructor(private readonly service: RecognitionService) {}
  @Post("selectivity/:id/confrontation")
  @Requires("customs.evidence.record")
  confront(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.confrontationInput))
    body: z.output<typeof schema.confrontationInput>,
  ) {
    return this.service.confront(ctx, id, body);
  }
  @Post("selectivity/:id/act")
  @Requires("customs.inspection.perform")
  act(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.actInput))
    body: z.output<typeof schema.actInput>,
  ) {
    return this.service.act(ctx, id, body);
  }
  @Post("fines/:id/decision")
  @Requires("customs.fine.decide")
  decide(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.fineDecision))
    body: z.output<typeof schema.fineDecision>,
  ) {
    return this.service.decide(ctx, id, body);
  }
}
