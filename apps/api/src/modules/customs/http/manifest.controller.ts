import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/manifests";
import { decisionInput } from "@repo/contracts/customs/regimes";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ManifestService } from "../application/manifest.service.js";
@Controller("customs")
export class ManifestController {
  constructor(private readonly service: ManifestService) {}
  @Get("manifests")
  @Requires("customs.manifest.read")
  workspace(@CurrentSession() ctx: SessionContext) {
    return this.service.workspace(ctx);
  }
  @Post("manifests")
  @Requires("customs.manifest.file")
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.manifestInput))
    body: z.output<typeof schema.manifestInput>,
  ) {
    return this.service.create(ctx, body);
  }
  @Post("manifests/:id/bills")
  @Requires("customs.manifest.file")
  master(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.masterInput))
    body: z.output<typeof schema.masterInput>,
  ) {
    return this.service.master(ctx, id, body);
  }
  @Post("manifests/:id/transmit")
  @Requires("customs.manifest.file")
  transmit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.transmit(ctx, id);
  }
  @Post("manifests/:id/arrival")
  @Requires("customs.manifest.file")
  arrive(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.arrivalInput))
    body: z.output<typeof schema.arrivalInput>,
  ) {
    return this.service.arrive(ctx, id, body);
  }
  @Post("manifests/:id/void")
  @Requires("customs.manifest.file")
  void(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.voidInput))
    body: z.output<typeof schema.voidInput>,
  ) {
    return this.service.void(ctx, id, body);
  }
  @Post("manifest-bills/:id/houses")
  @Requires("customs.manifest.house")
  house(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.houseInput))
    body: z.output<typeof schema.houseInput>,
  ) {
    return this.service.house(ctx, id, body);
  }
  @Post("manifest-bills/:id/remove")
  @Requires("customs.manifest.read")
  remove(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.remove(ctx, id);
  }
  @Post("manifests/:id/reshipments")
  @Requires("customs.manifest.read")
  reship(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.reshipmentInput))
    body: z.output<typeof schema.reshipmentInput>,
  ) {
    return this.service.reship(ctx, id, body);
  }
  @Post("reshipments/:id/decision")
  @Requires("customs.reshipment.decide")
  decideReshipment(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(decisionInput)) body: z.output<typeof decisionInput>,
  ) {
    return this.service.decideReshipment(ctx, id, body);
  }
  @Post("reshipments/:id/shipment")
  @Requires("customs.manifest.read")
  shipped(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.shippedInput))
    body: z.output<typeof schema.shippedInput>,
  ) {
    return this.service.shipped(ctx, id, body);
  }
}
