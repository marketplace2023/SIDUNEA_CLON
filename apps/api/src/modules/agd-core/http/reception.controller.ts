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
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import {
  arrivalInput,
  confirmInput,
  countList,
  signedActInput,
} from "@repo/contracts/agd/reception";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ReceptionService } from "../application/reception.service.js";

type Output<T extends z.ZodType> = z.output<T>;
type Params = Output<typeof sessionParams>;

@Controller("agd")
export class ReceptionController {
  constructor(private readonly receptions: ReceptionService) {}

  @Get("reception-queue")
  @Requires("agd.gate.operate")
  queue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(countList)) query: Output<typeof countList>,
  ) {
    return this.receptions.queue(ctx, query);
  }

  @Get("inbound-orders/:id/reception")
  @Requires("agd.custody.read")
  review(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.receptions.review(ctx, id);
  }

  @Post("inbound-orders/:id/arrive")
  @Requires("agd.gate.operate")
  @HttpCode(200)
  arrive(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(arrivalInput)) input: Output<typeof arrivalInput>,
  ) {
    return this.receptions.arrive(ctx, id, ifMatch(tag), input);
  }

  @Post("inbound-orders/:id/confirm")
  @Requires("agd.reception.confirm")
  @HttpCode(200)
  confirm(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(confirmInput)) input: Output<typeof confirmInput>,
  ) {
    return this.receptions.confirm(ctx, id, ifMatch(tag), input);
  }

  @Patch("inbound-orders/:id/signed-act")
  @Requires("agd.reception.confirm")
  signed(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(signedActInput)) input: Output<typeof signedActInput>,
  ) {
    return this.receptions.signed(ctx, id, ifMatch(tag), input.versionId);
  }

  @Get("reception-signatures")
  @Requires("agd.reception.confirm")
  signatures(@CurrentSession() ctx: SessionContext) {
    return this.receptions.signedOptions(ctx);
  }

  @Get("inbound-orders/:id/reception/pdf")
  @Requires("agd.custody.read")
  async pdf(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Res() reply: FastifyReply,
  ) {
    const result = await this.receptions.pdf(ctx, id);
    return reply
      .type("application/pdf")
      .header(
        "Content-Disposition",
        `attachment; filename="${result.code}.pdf"`,
      )
      .header("Cache-Control", "private, no-store")
      .send(result.stream);
  }
}
