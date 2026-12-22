import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/ops/messages";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { MessageService } from "../application/message.service.js";

@Controller("messages")
export class MessageController {
  constructor(private readonly service: MessageService) {}
  @Get()
  @Requires("ops.message.read")
  list(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(schema.messageQuery))
    query: z.output<typeof schema.messageQuery>,
  ) {
    return this.service.list(ctx, query);
  }
  @Get(":id")
  @Requires("ops.message.read")
  get(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.get(ctx, id);
  }
  @Post(":id/answer")
  @HttpCode(200)
  @Requires("ops.message.read")
  answer(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.answerInput))
    body: z.output<typeof schema.answerInput>,
  ) {
    return this.service.answer(ctx, id, body);
  }
}
