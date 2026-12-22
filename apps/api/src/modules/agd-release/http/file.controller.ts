import { Body, Controller, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/agd/files";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { FileService } from "../application/file.service.js";

@Controller("agd")
export class FileController {
  constructor(private readonly service: FileService) {}
  @Post("inbound-files")
  @Requires("agd.inbound.create")
  inbound(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.inboundFile))
    body: z.output<typeof schema.inboundFile>,
  ) {
    return this.service.inbound(ctx, body);
  }
  @Post("release-files")
  @Requires("agd.release.request")
  release(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.releaseFile))
    body: z.output<typeof schema.releaseFile>,
  ) {
    return this.service.release(ctx, body);
  }
  @Post("contracts/:id/inventory-messages")
  @Requires("ops.message.read")
  inventory(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.inventory(ctx, id);
  }
}
