import { Module, type DynamicModule } from "@nestjs/common";
import { CustomsModule } from "../customs/index.js";
import { MessagingModule } from "../messaging/index.js";
import { FileService } from "./application/file.service.js";
import { ReleaseService } from "./application/release.service.js";
import { FileController } from "./http/file.controller.js";
import { ReleaseController } from "./http/release.controller.js";
export { ReleaseService };
export { ReleaseEvents } from "./application/events.js";
export { WarehouseNotices } from "./application/message-notices.js";
@Module({
  controllers: [ReleaseController, FileController],
  providers: [ReleaseService, FileService],
})
export class ReleaseModule {
  static configure(wms: DynamicModule, deposit: DynamicModule): DynamicModule {
    return {
      module: ReleaseModule,
      imports: [CustomsModule, MessagingModule, wms, deposit],
    };
  }
}

export { releaseDashboard } from "./dashboard.js";
export { gatePilot } from "./pilot.js";
