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
import { pageQuerySchema } from "@repo/contracts/common/page";
import { sessionParams } from "@repo/contracts/identity/auth";
import {
  auditQuery,
  incidentBody,
  incidentPatch,
  incidentQuery,
  queueQuery,
} from "@repo/contracts/ops/operations";
import {
  AllowSuspended,
  PlatformMode,
  Requires,
  SessionOnly,
} from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { OperationsService } from "../application/operations.service.js";

@Controller()
export class OperationsController {
  constructor(private readonly ops: OperationsService) {}

  @Get("audit-events")
  @Requires("ops.audit.read")
  async audit(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(auditQuery)) query: z.output<typeof auditQuery>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const result = await this.ops.auditEvents(ctx, query);
    if (typeof result === "string")
      res
        .type("text/csv; charset=utf-8")
        .header("Content-Disposition", 'attachment; filename="bitacora.csv"');
    return result;
  }

  @Get("notifications")
  @SessionOnly()
  notices(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(pageQuerySchema))
    query: z.output<typeof pageQuerySchema>,
  ) {
    return this.ops.notifications(ctx, query.cursor, query.limit);
  }

  @Post("notifications/:id/read")
  @HttpCode(204)
  @SessionOnly()
  @AllowSuspended()
  read(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
  ) {
    return this.ops.markRead(ctx, params.id);
  }

  @Get("incidents")
  @Requires("ops.incident.create")
  incidents(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(incidentQuery)) query: z.output<typeof incidentQuery>,
  ) {
    return this.ops.incidents(ctx, query);
  }

  @Post("incidents")
  @Requires("ops.incident.create")
  @AllowSuspended()
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(incidentBody)) body: z.output<typeof incidentBody>,
  ) {
    return this.ops.createIncident(ctx, body);
  }

  @Patch("incidents/:id")
  @Requires("ops.incident.manage")
  @AllowSuspended()
  update(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(incidentPatch)) body: z.output<typeof incidentPatch>,
  ) {
    return this.ops.updateIncident(ctx, params.id, ifMatch(tag), body);
  }

  @Get("platform/events")
  @PlatformMode("ops.job.manage")
  events(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(queueQuery)) query: z.output<typeof queueQuery>,
  ) {
    return this.ops.queue(ctx, "events", query);
  }

  @Post("platform/events/:id/retry")
  @HttpCode(204)
  @PlatformMode("ops.job.manage")
  retryEvent(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
  ) {
    return this.ops.retry(ctx, "events", params.id);
  }

  @Get("platform/jobs")
  @PlatformMode("ops.job.manage")
  jobs(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(queueQuery)) query: z.output<typeof queueQuery>,
  ) {
    return this.ops.queue(ctx, "jobs", query);
  }

  @Post("platform/jobs/:id/retry")
  @HttpCode(204)
  @PlatformMode("ops.job.manage")
  retryJob(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
  ) {
    return this.ops.retry(ctx, "jobs", params.id);
  }

  @Get("platform/audit-seals")
  @PlatformMode("ops.audit.read")
  seals(@CurrentSession() ctx: SessionContext) {
    return this.ops.seals(ctx);
  }
}
