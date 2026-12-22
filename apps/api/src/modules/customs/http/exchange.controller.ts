import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/exchange";
import { fileInput } from "@repo/contracts/ops/messages";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ExchangeService } from "../application/exchange.service.js";

type Params = z.output<typeof sessionParams>;
const params = new ZodPipe(sessionParams);
@Controller("customs")
export class ExchangeController {
  constructor(private readonly service: ExchangeService) {}
  @Post("manifests/:id/announce")
  @Requires("customs.manifest.file")
  announce(
    @CurrentSession() ctx: SessionContext,
    @Param(params) { id }: Params,
    @Body(new ZodPipe(schema.announceInput))
    body: z.output<typeof schema.announceInput>,
  ) {
    return this.service.announce(ctx, id, body);
  }
  @Post("vessel-calls")
  @Requires("customs.manifest.file")
  call(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.callInput))
    body: z.output<typeof schema.callInput>,
  ) {
    return this.service.announceCall(ctx, body);
  }
  @Post("vessel-calls/:id/load-list")
  @Requires("customs.manifest.file")
  loadList(
    @CurrentSession() ctx: SessionContext,
    @Param(params) { id }: Params,
    @Body(new ZodPipe(schema.loadInput))
    body: z.output<typeof schema.loadInput>,
  ) {
    return this.service.loadList(ctx, id, body);
  }
  @Post("manifests/import")
  @Requires("customs.manifest.file")
  importManifest(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.manifestFile))
    body: z.output<typeof schema.manifestFile>,
  ) {
    return this.service.importManifest(ctx, body);
  }
  @Post("manifest-bills/:id/houses/import")
  @Requires("customs.manifest.house")
  importHouses(
    @CurrentSession() ctx: SessionContext,
    @Param(params) { id }: Params,
    @Body(new ZodPipe(fileInput)) body: z.output<typeof fileInput>,
  ) {
    return this.service.importHouses(ctx, id, body.message);
  }
  @Get("manifests/:id/xml")
  @Requires("customs.manifest.read")
  manifest(
    @CurrentSession() ctx: SessionContext,
    @Param(params) { id }: Params,
  ) {
    return this.service.manifestXml(ctx, id);
  }
  @Get("manifest-bills/:id/xml")
  @Requires("customs.manifest.read")
  houses(@CurrentSession() ctx: SessionContext, @Param(params) { id }: Params) {
    return this.service.housesXml(ctx, id);
  }
  @Get("declarations/:id/xml")
  @Requires("customs.case.read")
  declaration(
    @CurrentSession() ctx: SessionContext,
    @Param(params) { id }: Params,
  ) {
    return this.service.declarationXml(ctx, id);
  }
}
