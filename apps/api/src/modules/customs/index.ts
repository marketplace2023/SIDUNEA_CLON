import { OperationsController } from "./http/operations.controller.js";
import { OperationsService } from "./application/operations.service.js";
import { ExitPassService } from "./application/exit-pass.service.js";
export { ExitPassService };
export { CustomsJobs } from "./application/customs.jobs.js";
export { CustomsConsumer } from "./application/customs.consumer.js";
import { DeclarationController } from "./http/declaration.controller.js";
import { ManifestController } from "./http/manifest.controller.js";
import { DeclarationRecords } from "./application/declaration-records.js";
import { DeclarationService } from "./application/declaration.service.js";
import { ManifestService } from "./application/manifest.service.js";
import { SelectivityController } from "./http/selectivity.controller.js";
import { SelectivityService } from "./application/selectivity.service.js";
import { PaymentController } from "./http/payment.controller.js";
import { PaymentService } from "./application/payment.service.js";
import { RecognitionController } from "./http/recognition.controller.js";
import { RecognitionService } from "./application/recognition.service.js";
import { ExchangeController } from "./http/exchange.controller.js";
import { ExchangeService } from "./application/exchange.service.js";
export { ReleaseNotices } from "./application/release-notices.js";
import { MessagingModule } from "../messaging/index.js";
import { RegimesController } from "./http/regimes.controller.js";
import { BondService } from "./application/bond.service.js";
import { RegimeRecords } from "./application/regime-records.js";
import { TransitService } from "./application/transit.service.js";
import { VuceService } from "./application/vuce.service.js";
import { Module } from "@nestjs/common";
import { CustomsController } from "./http/customs.controller.js";
import { CustomsService } from "./application/customs.service.js";
@Module({
  imports: [MessagingModule],
  controllers: [
    CustomsController,
    OperationsController,
    ManifestController,
    DeclarationController,
    SelectivityController,
    RecognitionController,
    PaymentController,
    RegimesController,
    ExchangeController,
  ],
  providers: [
    CustomsService,
    OperationsService,
    ExitPassService,
    ManifestService,
    DeclarationService,
    DeclarationRecords,
    SelectivityService,
    RecognitionService,
    PaymentService,
    BondService,
    RegimeRecords,
    TransitService,
    VuceService,
    ExchangeService,
  ],
  exports: [ExitPassService],
})
export class CustomsModule {}

export { customsDashboard } from "./dashboard.js";
export { customsPilot } from "./pilot.js";
