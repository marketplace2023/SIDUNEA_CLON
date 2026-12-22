import { Module } from "@nestjs/common";
import { FiscalController } from "./http/fiscal.controller.js";
import { TariffController } from "./http/tariff.controller.js";
import { FiscalService } from "./application/fiscal.service.js";
import { TariffService } from "./application/tariff.service.js";
export { FiscalJobs } from "./application/fiscal.jobs.js";
@Module({
  controllers: [FiscalController, TariffController],
  providers: [FiscalService, TariffService],
})
export class FiscalModule {}
