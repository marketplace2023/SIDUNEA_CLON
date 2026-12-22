import { pilotSources } from "./platform/db/pilot.js";
import { receptionPilot } from "./modules/agd-core/index.js";
import { customsPilot } from "./modules/customs/index.js";
import { gatePilot } from "./modules/agd-release/index.js";
import { sources, type DashboardSource } from "./platform/db/dashboard.js";
import { depositDashboard } from "./modules/agd-core/index.js";
import { releaseDashboard } from "./modules/agd-release/index.js";
import { opsDashboard } from "./modules/audit-support/index.js";
import { trainingDashboard } from "./modules/lms/index.js";
import { terminalDashboard } from "./modules/tos/index.js";
import { customsDashboard } from "./modules/customs/index.js";
import { stockDashboard } from "./modules/wms/index.js";
import { financeDashboard } from "./modules/erp-core/index.js";
import { marketDashboard } from "./modules/marketplace/index.js";
import {
  type DynamicModule,
  type ModuleMetadata,
  Module,
} from "@nestjs/common";
import { PlatformModule } from "./platform/platform.module.js";
import type { ApiConfig } from "./platform/config.js";
import {
  diskDashboard,
  DashboardsController,
  HealthController,
  Reports,
  ReconciliationController,
  Pilots,
  PilotsController,
  ReportsController,
  OperationsController,
  OperationsService,
  SupportController,
  SupportService,
  HelpService,
} from "./modules/audit-support/index.js";
import { OpenApiController } from "./platform/http/openapi.js";
import { APP_GUARD, DiscoveryModule } from "@nestjs/core";
import {
  AccessGuard,
  WEB_ORIGIN,
} from "./platform/http/guards/access.guard.js";
import { RouteAudit } from "./platform/http/route-audit.js";
import { IdentityModule } from "./modules/identity/index.js";
import { DocumentsModule } from "./modules/documents/index.js";
import { MarketplaceModule } from "./modules/marketplace/index.js";
import { ReleaseModule } from "./modules/agd-release/index.js";
import { paymentCommand } from "./modules/payments/index.js";
import { MessagingModule } from "./modules/messaging/index.js";
import { LmsModule } from "./modules/lms/index.js";
import { TosModule } from "./modules/tos/index.js";
import { ErpModule } from "./modules/erp-core/index.js";
import { FiscalModule } from "./modules/tax-compliance/index.js";
import { CustomsModule } from "./modules/customs/index.js";
import { AgdCoreModule } from "./modules/agd-core/index.js";
import { WmsModule } from "./modules/wms/index.js";

@Module({})
export class AppModule {
  static configure(
    config: ApiConfig,
    extra: ModuleMetadata["imports"] = [],
  ): DynamicModule {
    const identity = IdentityModule.configure(config);
    const marketplace = MarketplaceModule.configure(identity);
    const documents = DocumentsModule.configure(identity);
    const wms = WmsModule.configure(identity, documents);
    const deposit = AgdCoreModule.configure(identity, marketplace, wms);
    return {
      module: AppModule,
      imports: [
        PlatformModule.configure(config, config.DATABASE_URL),
        DiscoveryModule,
        identity,
        documents,
        marketplace,
        deposit,
        CustomsModule,
        ReleaseModule.configure(wms, deposit),
        LmsModule,
        MessagingModule,
        TosModule,
        ErpModule.configure(paymentCommand),
        FiscalModule,
        wms,
        ...extra,
      ],
      controllers: [
        DashboardsController,
        HealthController,
        OpenApiController,
        ReconciliationController,
        PilotsController,
        ReportsController,
        OperationsController,
        SupportController,
      ],
      providers: [
        RouteAudit,
        Pilots,
        {
          provide: pilotSources,
          useValue: [customsPilot, receptionPilot, gatePilot],
        },
        {
          provide: sources,
          useValue: [
            depositDashboard,
            releaseDashboard,
            opsDashboard,
            trainingDashboard,
            terminalDashboard,
            customsDashboard,
            stockDashboard,
            financeDashboard,
            marketDashboard,
            diskDashboard(config.FILES_DIR, config.FILES_BACKUP_DIR),
          ] satisfies DashboardSource[],
        },
        Reports,
        OperationsService,
        SupportService,
        HelpService,
        { provide: WEB_ORIGIN, useValue: config.WEB_ORIGIN },
        { provide: APP_GUARD, useClass: AccessGuard },
      ],
    };
  }
}
