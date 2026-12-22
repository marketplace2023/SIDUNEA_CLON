import {
  Module,
  Controller,
  Get,
  Put,
  Post,
  Body,
  Param,
} from "@nestjs/common";
import type { z } from "zod";
import { progress, inputs } from "@repo/contracts/lms/courses";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires, SessionOnly, Public } from "../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../platform/http/request-context.js";
import { ZodPipe } from "../../platform/http/zod.pipe.js";
import { Exams } from "./application/exams.js";
import { Certificates } from "./application/certificates.js";
import { CertificateController } from "./certificate.controller.js";
export { assertCompetency } from "./application/competency.js";
export { Certificates } from "./application/certificates.js";
export {
  CertificateConsumer,
  CERTIFICATE_ORIGIN,
} from "./application/certificate.consumer.js";
import { ExamController } from "./exam.controller.js";
import { Courses } from "./application/courses.js";
@Controller("lms")
class LmsController {
  constructor(private readonly courses: Courses) {}
  @Get("studio") @Requires("lms.course.author") studio(
    @CurrentSession() ctx: SessionContext,
  ) {
    return this.courses.studio(ctx, false);
  }
  @Get("academy") @Requires("lms.course.publish") academy(
    @CurrentSession() ctx: SessionContext,
  ) {
    return this.courses.studio(ctx, true);
  }
  @Get("learning") @SessionOnly() learning(
    @CurrentSession() ctx: SessionContext,
  ) {
    return this.courses.learning(ctx);
  }
  @Put("enrollments/:id/progress")
  @SessionOnly()
  progress(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(progress)) body: z.output<typeof progress>,
  ) {
    return this.courses.progress(ctx, id, body);
  }
  @Post("enrollments/:id/activate")
  @Requires("lms.enrollment.manage")
  activate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.activate)) body: z.output<typeof inputs.activate>,
  ) {
    return this.courses.run(ctx, { kind: "activate", id, body });
  }
  @Get("courses") @Public() catalog() {
    return this.courses.catalog();
  }
  @Post("courses") @Requires("lms.course.author") create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.create)) body: z.output<typeof inputs.create>,
  ) {
    return this.courses.run(ctx, { kind: "create", id: "", body });
  }
  @Post("catalog/import") @Requires("lms.course.author") bootstrap(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.bootstrap))
    body: z.output<typeof inputs.bootstrap>,
  ) {
    return this.courses.run(ctx, { kind: "bootstrap", id: "", body });
  }
  @Post("courses/:id/versions") @Requires("lms.course.author") clone(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.clone)) body: z.output<typeof inputs.clone>,
  ) {
    return this.courses.run(ctx, { kind: "clone", id, body });
  }
  @Post("course-versions/:id/content") @Requires("lms.course.author") save(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.save)) body: z.output<typeof inputs.save>,
  ) {
    return this.courses.run(ctx, { kind: "save", id, body });
  }
  @Post("course-versions/:id/submit") @Requires("lms.course.author") submit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.submit)) body: z.output<typeof inputs.submit>,
  ) {
    return this.courses.run(ctx, { kind: "submit", id, body });
  }
  @Post("course-versions/:id/publish") @Requires("lms.course.publish") publish(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.publish)) body: z.output<typeof inputs.publish>,
  ) {
    return this.courses.run(ctx, { kind: "publish", id, body });
  }
  @Post("course-versions/:id/return")
  @Requires("lms.course.publish")
  returnDraft(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.returnDraft))
    body: z.output<typeof inputs.returnDraft>,
  ) {
    return this.courses.run(ctx, { kind: "returnDraft", id, body });
  }
  @Post("course-versions/:id/retire") @Requires("lms.course.publish") retire(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(inputs.retire)) body: z.output<typeof inputs.retire>,
  ) {
    return this.courses.run(ctx, { kind: "retire", id, body });
  }
  @Post("cohorts") @Requires("lms.enrollment.manage") cohort(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.cohort)) body: z.output<typeof inputs.cohort>,
  ) {
    return this.courses.run(ctx, { kind: "cohort", id: "", body });
  }
  @Post("enrollments") @Requires("lms.enrollment.manage") enroll(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inputs.enroll)) body: z.output<typeof inputs.enroll>,
  ) {
    return this.courses.run(ctx, { kind: "enroll", id: "", body });
  }
}
@Module({
  controllers: [LmsController, ExamController, CertificateController],
  providers: [Courses, Exams, Certificates],
})
export class LmsModule {}
export { EnrollmentConsumer } from "./application/enrollment.consumer.js";

export { trainingDashboard } from "./dashboard.js";
