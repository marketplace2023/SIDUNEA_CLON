import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { sessionParams } from "@repo/contracts/identity/auth";
import { catalogs, newRate } from "@repo/contracts/identity/catalogs";
import { reasonBody } from "@repo/contracts/identity/members";
import { PlatformMode, SessionOnly } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { CatalogService } from "../application/catalog.service.js";
const selectCatalog = z.object({ catalog: catalogs });

@Controller()
export class CatalogsController {
  constructor(private readonly service: CatalogService) {}

  @Get("catalogs/:catalog")
  @SessionOnly()
  list(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(selectCatalog)) params: z.output<typeof selectCatalog>,
  ) {
    return this.service.list(ctx, params.catalog);
  }

  @Post("catalogs/exchange-rates")
  @PlatformMode("identity.catalog.manage")
  async create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(newRate)) body: z.output<typeof newRate>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const rate = await this.service.create(ctx, body);
    res.header("ETag", '"' + rate.rowVersion + '"');
    return rate;
  }

  @Post("catalogs/exchange-rates/:id/approve")
  @HttpCode(200)
  @PlatformMode("identity.catalog.manage")
  async approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") version: string | undefined,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const rate = await this.service.approve(ctx, params.id, ifMatch(version));
    res.header("ETag", '"' + rate.rowVersion + '"');
    return rate;
  }

  @Get("platform/users")
  @PlatformMode("identity.org.verify")
  pending(@CurrentSession() ctx: SessionContext) {
    return this.service.pendingUsers(ctx);
  }

  @Post("platform/users/:id/activate")
  @HttpCode(204)
  @PlatformMode("identity.org.verify")
  activate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
  ) {
    return this.service.changeUserStatus(ctx, params.id, "activo");
  }

  @Post("platform/users/:id/block")
  @HttpCode(204)
  @PlatformMode("identity.org.verify")
  block(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(reasonBody)) body: z.output<typeof reasonBody>,
  ) {
    return this.service.changeUserStatus(
      ctx,
      params.id,
      "bloqueado",
      body.reason,
    );
  }
}
