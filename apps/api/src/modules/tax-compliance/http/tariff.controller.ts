import { Body, Controller, Delete, Get, Param, Post, Query } from "@nestjs/common"; // prettier-ignore
import type { z } from "zod";
import { sessionParams } from "@repo/contracts/identity/auth";
import * as schema from "@repo/contracts/fiscal/tariff";
import { Public, Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { TariffService } from "../application/tariff.service.js";

type Params = z.output<typeof sessionParams>;
@Controller("fiscal")
export class TariffController {
  constructor(private readonly service: TariffService) {}
  @Public()
  @Get("tariff")
  search(
    @Query(new ZodPipe(schema.tariffQuery))
    query: z.output<typeof schema.tariffQuery>,
  ) {
    return this.service.search(query);
  }
  @Get("tariff-editions")
  @Requires("fiscal.record.read")
  editions(@CurrentSession() ctx: SessionContext) {
    return this.service.editions(ctx);
  }
  @Post("tariff-editions")
  @Requires("fiscal.rule.draft")
  draft(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.editionInput))
    body: z.output<typeof schema.editionInput>,
  ) {
    return this.service.draft(ctx, body);
  }
  @Post("tariff-editions/:id/lines")
  @Requires("fiscal.rule.draft")
  lines(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.linesInput))
    body: z.output<typeof schema.linesInput>,
  ) {
    return this.service.lines(ctx, id, body);
  }
  @Delete("tariff-editions/:id")
  @Requires("fiscal.rule.draft")
  remove(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.service.remove(ctx, id);
  }
  @Post("tariff-editions/:id/publish")
  @Requires("fiscal.rule.approve")
  publish(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.service.publish(ctx, id);
  }
}
