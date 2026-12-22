import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import type { z } from "zod";
import {
  locationEdit,
  locationInput,
  warehouseInput,
  zoneInput,
} from "@repo/contracts/agd/setup";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { LayoutService } from "../application/layout.service.js";
type Output<T extends z.ZodType> = z.output<T>;

@Controller("wms")
export class LayoutController {
  constructor(private readonly layout: LayoutService) {}
  @Get("layout")
  @Requires("wms.stock.read")
  list(@CurrentSession() ctx: SessionContext) {
    return this.layout.list(ctx);
  }

  @Post("warehouses")
  @Requires("wms.layout.manage")
  warehouse(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(warehouseInput)) body: Output<typeof warehouseInput>,
  ) {
    return this.layout.createWarehouse(ctx, body);
  }

  @Post("zones")
  @Requires("wms.layout.manage")
  zone(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(zoneInput)) body: Output<typeof zoneInput>,
  ) {
    return this.layout.createZone(ctx, body);
  }

  @Post("locations")
  @Requires("wms.layout.manage")
  location(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(locationInput)) body: Output<typeof locationInput>,
  ) {
    return this.layout.createLocation(ctx, body);
  }

  @Patch("locations/:id")
  @Requires("wms.layout.manage")
  edit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Output<typeof sessionParams>,
    @Headers("if-match") match: string | undefined,
    @Body(new ZodPipe(locationEdit)) body: Output<typeof locationEdit>,
  ) {
    return this.layout.editLocation(ctx, id, ifMatch(match), body);
  }
}
