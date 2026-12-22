import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";
import { sessionParams, received } from "@repo/contracts/identity/auth";
import { reasonBody } from "@repo/contracts/identity/members";
import {
  recoveryRequested,
  approveRecovery,
  completeRecovery,
  recoveryCodeResult,
} from "@repo/contracts/identity/recovery";
import {
  Public,
  PlatformMode,
  RecentMfa,
} from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { RecoveryService } from "../application/recovery.service.js";

@Controller()
export class RecoveryController {
  constructor(private readonly recovery: RecoveryService) {}

  @Post("auth/recovery-requests")
  @Public()
  @HttpCode(202)
  async request(
    @Body(new ZodPipe(recoveryRequested))
    input: z.output<typeof recoveryRequested>,
    @Req() req: FastifyRequest,
  ) {
    await this.recovery.request(input.login, input.reason, req.ip, req.id);
    return received.parse({ status: "recibido" });
  }

  @Post("auth/recovery/complete")
  @Public()
  @HttpCode(204)
  complete(
    @Body(new ZodPipe(completeRecovery))
    input: z.output<typeof completeRecovery>,
    @Req() req: FastifyRequest,
  ) {
    return this.recovery.complete(input, req.id);
  }

  @Get("platform/recovery-requests")
  @PlatformMode("identity.recovery.approve")
  queue(@CurrentSession() ctx: SessionContext) {
    return this.recovery.pending(ctx);
  }

  @Post("platform/recovery-requests/:id/approve")
  @HttpCode(200)
  @PlatformMode("identity.recovery.approve")
  @RecentMfa()
  async approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(approveRecovery)) input: z.output<typeof approveRecovery>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.recovery.decide(
      ctx,
      params.id,
      true,
      input.resetMfa,
    );
    reply.header("Cache-Control", "no-store");
    return recoveryCodeResult.parse(result);
  }

  @Post("platform/recovery-requests/:id/reject")
  @HttpCode(204)
  @PlatformMode("identity.recovery.approve")
  @RecentMfa()
  async reject(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Body(new ZodPipe(reasonBody)) input: z.output<typeof reasonBody>,
  ) {
    await this.recovery.decide(ctx, params.id, false, false, input.reason);
  }
}
