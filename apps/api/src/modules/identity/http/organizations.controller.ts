import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import {
  createOrganization,
  updateOrganization,
} from "@repo/contracts/identity/organizations";
import {
  createRecinto,
  updateRecinto,
} from "@repo/contracts/identity/recintos";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires, SessionOnly } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { OrganizationService } from "../application/organization.service.js";
import { AUTH_SECURE_COOKIES } from "./auth.controller.js";

function etag(res: FastifyReply, version: number) {
  res.header("ETag", '"' + version + '"');
}

@Controller()
export class OrganizationsController {
  constructor(
    private readonly organizations: OrganizationService,
    @Inject(AUTH_SECURE_COOKIES) private readonly secure: boolean,
  ) {}

  @Post("organizations")
  @SessionOnly()
  async create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(createOrganization))
    body: z.output<typeof createOrganization>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const created = await this.organizations.create(ctx, body);
    const cookies = {
      path: "/",
      secure: this.secure,
      sameSite: "lax" as const,
    };
    res.header("Cache-Control", "no-store");
    res.setCookie("agd_session", created.cookies.session, {
      ...cookies,
      httpOnly: true,
    });
    res.setCookie("agd_csrf", created.cookies.csrf, cookies);
    etag(res, created.org.rowVersion);
    return created.org;
  }

  @Get("organizations/current")
  @SessionOnly()
  async organization(
    @CurrentSession() ctx: SessionContext,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const org = await this.organizations.current(ctx);
    etag(res, org.rowVersion);
    return org;
  }

  @Patch("organizations/current")
  @Requires("identity.org.manage")
  async update(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(updateOrganization))
    body: z.output<typeof updateOrganization>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const org = await this.organizations.update(ctx, ifMatch(version), body);
    etag(res, org.rowVersion);
    return org;
  }

  @Get("recintos")
  @SessionOnly()
  facilities(@CurrentSession() ctx: SessionContext) {
    return this.organizations.listFacilities(ctx);
  }

  @Get("recintos/:id")
  @SessionOnly()
  async facility(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const facility = await this.organizations.facility(ctx, params.id);
    etag(res, facility.rowVersion);
    return facility;
  }

  @Post("recintos")
  @Requires("identity.recinto.manage")
  async createFacility(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(createRecinto)) body: z.output<typeof createRecinto>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const facility = await this.organizations.createFacility(ctx, body);
    etag(res, facility.rowVersion);
    return facility;
  }

  @Patch("recintos/:id")
  @Requires("identity.recinto.manage")
  async updateFacility(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) params: z.output<typeof sessionParams>,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(updateRecinto)) body: z.output<typeof updateRecinto>,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const facility = await this.organizations.updateFacility(
      ctx,
      params.id,
      ifMatch(version),
      body,
    );
    etag(res, facility.rowVersion);
    return facility;
  }
}
