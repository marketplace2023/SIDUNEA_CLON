import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/regimes";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Requires } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { BondService } from "../application/bond.service.js";
import { RegimeRecords } from "../application/regime-records.js";
import { TransitService } from "../application/transit.service.js";
import { VuceService } from "../application/vuce.service.js";
type Params = z.output<typeof sessionParams>;
@Controller("customs")
export class RegimesController {
  constructor(
    private readonly records: RegimeRecords,
    private readonly transits: TransitService,
    private readonly bonds: BondService,
    private readonly vuce: VuceService,
  ) {}
  @Get("special-regimes")
  @Requires("customs.case.read")
  list(@CurrentSession() ctx: SessionContext) {
    return this.records.list(ctx);
  }
  @Post("transit-guarantees")
  @Requires("customs.case.edit")
  guarantee(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.guaranteeInput))
    body: z.output<typeof schema.guaranteeInput>,
  ) {
    return this.transits.guarantee(ctx, body);
  }
  @Post("transit-guarantees/:id/decision")
  @Requires("customs.case.review")
  decide(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.decisionInput))
    body: z.output<typeof schema.decisionInput>,
  ) {
    return this.transits.decide(ctx, id, body);
  }
  @Post("declarations/:id/transit")
  @Requires("customs.case.edit")
  prepare(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.transitInput))
    body: z.output<typeof schema.transitInput>,
  ) {
    return this.transits.prepare(ctx, id, body);
  }
  @Post("transits/:id/departure")
  @Requires("customs.transit.validate")
  depart(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.departureInput))
    body: z.output<typeof schema.departureInput>,
  ) {
    return this.transits.depart(ctx, id, body);
  }
  @Post("transits/:id/arrival")
  @Requires("customs.transit.validate")
  arrive(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.arrivalInput))
    body: z.output<typeof schema.arrivalInput>,
  ) {
    return this.transits.arrive(ctx, id, body);
  }
  @Post("transits/:id/resolution")
  @Requires("customs.case.review")
  resolve(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.resolutionInput))
    body: z.output<typeof schema.resolutionInput>,
  ) {
    return this.transits.resolve(ctx, id, body);
  }
  @Post("bonded-accounts/:id/withdrawals")
  @Requires("customs.case.edit")
  withdraw(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.withdrawalInput))
    body: z.output<typeof schema.withdrawalInput>,
  ) {
    return this.bonds.withdraw(ctx, id, body);
  }
  @Post("exporters")
  @Requires("customs.case.edit")
  exporter(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(schema.exporterInput))
    body: z.output<typeof schema.exporterInput>,
  ) {
    return this.vuce.exporter(ctx, body);
  }
  @Post("exporters/:id/decision")
  @Requires("customs.case.review")
  decideExporter(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.decisionInput))
    body: z.output<typeof schema.decisionInput>,
  ) {
    return this.vuce.decideExporter(ctx, id, body);
  }
  @Post("exporters/:id/products")
  @Requires("customs.case.edit")
  product(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.productInput))
    body: z.output<typeof schema.productInput>,
  ) {
    return this.vuce.product(ctx, id, body);
  }
  @Post("export-products/:id/decision")
  @Requires("customs.case.review")
  decideProduct(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.decisionInput))
    body: z.output<typeof schema.decisionInput>,
  ) {
    return this.vuce.decideProduct(ctx, id, body);
  }
  @Post("cases/:id/inspection-requests")
  @Requires("customs.case.edit")
  request(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.inspectionRequestInput))
    body: z.output<typeof schema.inspectionRequestInput>,
  ) {
    return this.vuce.request(ctx, id, body);
  }
  @Post("export-permits/:id/decision")
  @Requires("customs.case.review")
  decidePermit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.permitDecision))
    body: z.output<typeof schema.permitDecision>,
  ) {
    return this.vuce.decidePermit(ctx, id, body);
  }
  @Post("inspection-requests/:id/schedule")
  @Requires("customs.case.review")
  schedule(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.scheduleInput))
    body: z.output<typeof schema.scheduleInput>,
  ) {
    return this.vuce.schedule(ctx, id, body);
  }
  @Post("inspection-requests/:id/void")
  @Requires("customs.case.edit")
  void(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.voidRequest))
    body: z.output<typeof schema.voidRequest>,
  ) {
    return this.vuce.void(ctx, id, body);
  }
  @Post("inspection-requests/:id/act")
  @Requires("customs.inspection.perform")
  act(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Params,
    @Body(new ZodPipe(schema.conformityInput))
    body: z.output<typeof schema.conformityInput>,
  ) {
    return this.vuce.act(ctx, id, body);
  }
}
