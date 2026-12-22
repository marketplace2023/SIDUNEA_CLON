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
} from "@nestjs/common";
import type { z } from "zod";
import { sessionParams } from "@repo/contracts/identity/auth";
import {
  articleDraft,
  articleEdit,
  articleParams,
  editorialQuery,
  helpQuery,
  messageQuery,
  ticketDraft,
  ticketQueue,
  ticketReply,
  ticketUpdate,
} from "@repo/contracts/ops/support";
import {
  AllowSuspended,
  PlatformMode,
  Public,
  SessionOnly,
} from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { SupportService } from "../application/support.service.js";
import { HelpService } from "../application/help.service.js";
type Output<T extends z.ZodType> = z.output<T>;

@Controller()
export class SupportController {
  constructor(
    private readonly support: SupportService,
    private readonly help: HelpService,
  ) {}

  @Get("support/tickets")
  @SessionOnly()
  mine(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(ticketQueue)) query: Output<typeof ticketQueue>,
  ) {
    return this.support.list(ctx, query);
  }

  @Get("platform/support/tickets")
  @PlatformMode("ops.ticket.manage")
  queue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(ticketQueue)) query: Output<typeof ticketQueue>,
  ) {
    return this.support.list(ctx, query, true);
  }

  @Get("platform/support/agents")
  @PlatformMode("ops.ticket.manage")
  agents(@CurrentSession() ctx: SessionContext) {
    return this.support.agents(ctx);
  }

  @Get("support/tickets/:id")
  @SessionOnly()
  detail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Output<typeof sessionParams>,
    @Query(new ZodPipe(messageQuery)) query: Output<typeof messageQuery>,
  ) {
    return this.support.detail(ctx, id, query);
  }

  @Post("support/tickets")
  @SessionOnly()
  @AllowSuspended()
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(ticketDraft)) draft: Output<typeof ticketDraft>,
  ) {
    return this.support.create(ctx, draft);
  }

  @Post("support/tickets/:id/messages")
  @SessionOnly()
  @AllowSuspended()
  @HttpCode(201)
  reply(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Output<typeof sessionParams>,
    @Body(new ZodPipe(ticketReply)) body: Output<typeof ticketReply>,
  ) {
    return this.support.reply(ctx, id, body);
  }

  @Patch("support/tickets/:id")
  @PlatformMode("ops.ticket.manage")
  update(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Output<typeof sessionParams>,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(ticketUpdate)) body: Output<typeof ticketUpdate>,
  ) {
    return this.support.update(ctx, id, ifMatch(tag), body);
  }

  @Get("help-articles")
  @Public()
  articles(@Query(new ZodPipe(helpQuery)) query: Output<typeof helpQuery>) {
    return this.help.list(query);
  }

  @Get("help-articles/:slug")
  @Public()
  article(
    @Param(new ZodPipe(articleParams)) { slug }: Output<typeof articleParams>,
  ) {
    return this.help.detail(slug);
  }

  @Get("platform/help-articles")
  @PlatformMode("ops.help.manage")
  editorial(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(editorialQuery)) query: Output<typeof editorialQuery>,
  ) {
    return this.help.list(query, ctx);
  }

  @Post("help-articles")
  @PlatformMode("ops.help.manage")
  draft(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(articleDraft)) body: Output<typeof articleDraft>,
  ) {
    return this.help.create(ctx, body);
  }

  @Patch("help-articles/:slug")
  @PlatformMode("ops.help.manage")
  edit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(articleParams)) { slug }: Output<typeof articleParams>,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(articleEdit)) body: Output<typeof articleEdit>,
  ) {
    return this.help.update(ctx, slug, ifMatch(tag), body);
  }
}
