import { Module, type DynamicModule } from "@nestjs/common";
import { LayoutService } from "./application/layout.service.js";
import { LayoutController } from "./http/layout.controller.js";
import { ReceiptService } from "./application/receipt.service.js";
import { StockService } from "./application/stock.service.js";
import { ReceiptController } from "./http/receipt.controller.js";
import { WarehouseReservations } from "./application/reservation.service.js";
import { CycleCountService } from "./application/cycle-count.service.js";
import { AdjustmentService } from "./application/adjustment.service.js";
import { CycleCountController } from "./http/cycle-count.controller.js";

export { isoTime, ReceiptService } from "./application/receipt.service.js";
export { StockService } from "./application/stock.service.js";
export {
  availableStock,
  WarehouseReservations,
} from "./application/reservation.service.js";

@Module({
  controllers: [LayoutController, ReceiptController, CycleCountController],
  providers: [
    LayoutService,
    ReceiptService,
    StockService,
    WarehouseReservations,
    CycleCountService,
    AdjustmentService,
  ],
  exports: [ReceiptService, StockService, WarehouseReservations],
})
export class WmsModule {
  static configure(
    identity: DynamicModule,
    documents: DynamicModule,
  ): DynamicModule {
    return { module: WmsModule, imports: [identity, documents] };
  }
}

export { stockDashboard } from "./dashboard.js";
