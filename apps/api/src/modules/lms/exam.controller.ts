import { Controller, Get, Post, Body, Param } from "@nestjs/common";
import type { z } from "zod";
import { edit, start, submit, grade } from "@repo/contracts/lms/exams";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires, SessionOnly } from "../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../platform/http/request-context.js";
import { ZodPipe } from "../../platform/http/zod.pipe.js";
import { Exams } from "./application/exams.js";
@Controller("lms")
export class ExamController {
  constructor(private readonly service: Exams) {}
  @Get("course-versions/:id/questions") @Requires("lms.course.author") bank(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.bank(ctx, id);
  }
  @Post("course-versions/:id/questions") @Requires("lms.course.author") edit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(edit)) body: z.output<typeof edit>,
  ) {
    return this.service.edit(ctx, id, body);
  }
  @Get("enrollments/:id/assessments") @SessionOnly() read(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.read(ctx, id);
  }
  @Post("assessments/:id/attempts") @SessionOnly() start(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(start)) body: z.output<typeof start>,
  ) {
    return this.service.start(ctx, id, body);
  }
  @Post("attempts/:id/submit") @SessionOnly() submit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(submit)) body: z.output<typeof submit>,
  ) {
    return this.service.submit(ctx, id, body);
  }
  @Get("grading") @Requires("lms.attempt.grade") grading(
    @CurrentSession() ctx: SessionContext,
  ) {
    return this.service.grading(ctx);
  }
  @Post("attempts/:id/grade") @Requires("lms.attempt.grade") grade(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(grade)) body: z.output<typeof grade>,
  ) {
    return this.service.grade(ctx, id, body);
  }
}
