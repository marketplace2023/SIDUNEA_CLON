import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Res,
  Header,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import {
  revoke,
  verification,
  validateRecord,
  configure,
} from "@repo/contracts/lms/certificates";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires, SessionOnly, Public } from "../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../platform/http/request-context.js";
import { ZodPipe } from "../../platform/http/zod.pipe.js";
import { Certificates } from "./application/certificates.js";
@Controller("lms")
export class CertificateController {
  constructor(private readonly service: Certificates) {}
  @Get("verify/:code")
  @Public()
  @Header("Cache-Control", "no-store")
  verify(
    @Param(new ZodPipe(verification)) { code }: z.output<typeof verification>,
  ) {
    return this.service.verify(code);
  }
  @Get("certificates")
  @SessionOnly()
  mine(@CurrentSession() ctx: SessionContext) {
    return this.service.list(ctx, false);
  }
  @Get("academy/certificates")
  @Requires("lms.certificate.revoke")
  issued(@CurrentSession() ctx: SessionContext) {
    return this.service.list(ctx, true);
  }
  @Get("certificates/:id/pdf")
  @SessionOnly()
  async pdf(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Res() reply: FastifyReply,
  ) {
    const file = await this.service.pdf(ctx, id);
    return reply
      .type("application/pdf")
      .header("Content-Disposition", `attachment; filename="${file.code}.pdf"`)
      .header("Cache-Control", "private, no-store")
      .send(file.stream);
  }
  @Post("certificates/:id/revoke")
  @Requires("lms.certificate.revoke")
  revoke(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(revoke)) body: z.output<typeof revoke>,
  ) {
    return this.service.revoke(ctx, id, body.reason);
  }
  @Get("competencies/records")
  @Requires("lms.competency.validate")
  records(@CurrentSession() ctx: SessionContext) {
    return this.service.records(ctx);
  }
  @Post("competencies/matrix")
  @Requires("lms.competency.validate")
  configure(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(configure)) body: z.output<typeof configure>,
  ) {
    return this.service.configure(ctx, body);
  }
  @Post("competencies/records")
  @Requires("lms.competency.validate")
  validate(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(validateRecord)) body: z.output<typeof validateRecord>,
  ) {
    return this.service.validate(ctx, body);
  }
}
