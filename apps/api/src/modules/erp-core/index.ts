import {
  PAYMENT_COMMAND,
  type PaymentCommand,
} from "./application/payment-port.js";
export type { PaymentCommand };
import { type DynamicModule, Module } from "@nestjs/common";
import { ErpController } from "./http/erp.controller.js";
import { ErpService } from "./application/erp.service.js";
import { ProcurementController } from "./http/procurement.controller.js";
import { ProcurementService } from "./application/procurement.service.js";
@Module({
  controllers: [ErpController, ProcurementController],
  providers: [ErpService, ProcurementService],
})
export class ErpModule {
  static configure(handler: PaymentCommand): DynamicModule {
    return {
      module: ErpModule,
      providers: [{ provide: PAYMENT_COMMAND, useValue: handler }],
    };
  }
}

export { financeDashboard } from "./dashboard.js";
export { financeComparisons } from "./comparisons.js";
