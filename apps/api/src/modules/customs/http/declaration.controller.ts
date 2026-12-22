import { Body, Controller, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/operations";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { DeclarationService } from "../application/declaration.service.js";
@Controller("customs")
export class DeclarationController {
  constructor(private readonly service: DeclarationService) {}
  @Post("cases/:id/declarations")
  @Requires("customs.case.edit")
  save(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.declaration))
    body: z.output<typeof schema.declaration>,
  ) {
    return this.service.save(ctx, id, body);
  }
  @Post("declarations/:id/register")
  @Requires("customs.case.edit")
  register(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.register(ctx, id);
  }
  @Post("declarations/:id/validate")
  @Requires("customs.case.edit")
  validate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
  ) {
    return this.service.validate(ctx, id);
  }
  @Post("declarations/:id/official")
  @Requires("customs.evidence.record")
  official(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(schema.officialNumber))
    body: z.output<typeof schema.officialNumber>,
  ) {
    return this.service.official(ctx, id, body);
  }
}
