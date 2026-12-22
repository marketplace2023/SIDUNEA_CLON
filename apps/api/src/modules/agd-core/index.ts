export { changeCustody } from "./application/release.js";
import { Module, type DynamicModule } from "@nestjs/common";
import { AgdController } from "./http/agd.controller.js";
import { SiteService } from "./application/site.service.js";
import { ContractDrafts } from "./application/contract-drafts.js";
import { ContractsService } from "./application/contracts.service.js";
export { InboundService } from "./application/inbound.service.js";
import { InboundService } from "./application/inbound.service.js";
import { ReceptionService } from "./application/reception.service.js";
import { ReceptionController } from "./http/reception.controller.js";
import { FollowupController } from "./http/followup.controller.js";
import { FollowupService } from "./application/followup.service.js";
import { ReconciliationService } from "./application/reconciliation.service.js";
import { ReservationsService } from "./application/reservations.service.js";
import { ChargesService } from "./application/charges.service.js";
import { CustodyOperationsController } from "./http/custody-operations.controller.js";

export { ReceptionPdfConsumer } from "./application/reception-pdf.consumer.js";
export {
  ReservationsService,
  custodyReservationExpiryJob,
} from "./application/reservations.service.js";
export {
  ReconciliationService,
  custodyReconciliationJob,
  custodyReconciliationTime,
} from "./application/reconciliation.service.js";

export {
  ContractDrafts,
  DepositContractConsumer,
} from "./application/contract-drafts.js";

@Module({
  controllers: [
    AgdController,
    ReceptionController,
    FollowupController,
    CustodyOperationsController,
  ],
  providers: [
    SiteService,
    ContractsService,
    ContractDrafts,
    InboundService,
    ReceptionService,
    FollowupService,
    ReconciliationService,
    ReservationsService,
    ChargesService,
  ],
  exports: [InboundService],
})
export class AgdCoreModule {
  static configure(
    identity: DynamicModule,
    marketplace: DynamicModule,
    wms: DynamicModule,
  ): DynamicModule {
    return { module: AgdCoreModule, imports: [identity, marketplace, wms] };
  }
}

export { depositDashboard } from "./dashboard.js";
export { custodyComparisons } from "./comparisons.js";
export { receptionPilot } from "./pilot.js";
