import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Res,
  HttpCode,
  Header,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import { reportInput } from "@repo/contracts/ops/reports";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { Reports } from "../application/reports.js";
@Controller("reports")
export class ReportsController {
  constructor(private readonly service: Reports) {}
  @Post("runs")
  @HttpCode(202)
  @Requires("ops.audit.read")
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(reportInput)) p: z.output<typeof reportInput>,
  ) {
    return this.service.request(ctx, p);
  }
  @Get("runs")
  @Requires("ops.audit.read")
  @Header("Cache-Control", "private, no-store")
  list(@CurrentSession() ctx: SessionContext) {
    return this.service.list(ctx);
  }
  @Get("exports/:id/content")
  @Requires("ops.audit.read")
  async download(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Res() reply: FastifyReply,
  ) {
    const f = await this.service.download(ctx, id);
    return reply
      .type(f.type)
      .header("Cache-Control", "private, no-store")
      .header(
        "Content-Disposition",
        `attachment; filename="informe-${id}.${f.format}"`,
      )
      .send(f.data);
  }
}
