import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import type { z } from "zod";
import {
  chargeInput,
  custodyQuery,
  inspectionInput,
  inspectionQuery,
  reservationInput,
  reservationQuery,
} from "@repo/contracts/agd/operations";
import { setupPageQuery } from "@repo/contracts/agd/setup";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ChargesService } from "../application/charges.service.js";
import { ReservationsService } from "../application/reservations.service.js";
type Output<T extends z.ZodType> = z.output<T>;
type Params = Output<typeof sessionParams>;

@Controller("agd")
export class CustodyOperationsController {
  constructor(
    private readonly reservations: ReservationsService,
    private readonly charges: ChargesService,
  ) {}

  @Get("inspections")
  @Requires("agd.custody.read")
  inspections(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(inspectionQuery)) query: Output<typeof inspectionQuery>,
  ) {
    return this.reservations.inspections(ctx, query.custodyId);
  }

  @Post("inspections")
  @Requires("agd.inspection.create")
  inspect(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(inspectionInput)) body: Output<typeof inspectionInput>,
  ) {
    return this.reservations.inspect(ctx, body);
  }

  @Get("custody-stock")
  @Requires("agd.custody.read")
  lots(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(custodyQuery)) query: Output<typeof custodyQuery>,
  ) {
    return this.reservations.lots(ctx, query);
  }

  @Get("custody-reservations")
  @Requires("agd.release.authorize")
  listReservations(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(reservationQuery))
    query: Output<typeof reservationQuery>,
  ) {
    return this.reservations.list(ctx, query);
  }

  @Post("custody-reservations")
  @Requires("agd.release.authorize")
  reserve(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(reservationInput)) body: Output<typeof reservationInput>,
  ) {
    return this.reservations.reserve(ctx, body);
  }

  @Post("custody-reservations/:id/release")
  @Requires("agd.release.authorize")
  @HttpCode(200)
  release(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.reservations.release(ctx, id, ifMatch(tag));
  }

  @Get("contracts/:id/charge-rates")
  @Requires("agd.contract.read")
  rates(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
  ) {
    return this.charges.options(ctx, id);
  }

  @Get("contracts/:id/charges")
  @Requires("agd.contract.read")
  listCharges(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Query(new ZodPipe(setupPageQuery)) query: Output<typeof setupPageQuery>,
  ) {
    return this.charges.list(ctx, id, query);
  }

  @Post("charges/calculate")
  @Requires("agd.charge.manage")
  @HttpCode(200)
  calculate(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(chargeInput)) body: Output<typeof chargeInput>,
  ) {
    return this.charges.calculate(ctx, body);
  }

  @Post("charges/:id/approve")
  @Requires("agd.charge.manage")
  @HttpCode(200)
  approve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.charges.approve(ctx, id, ifMatch(tag));
  }
}
