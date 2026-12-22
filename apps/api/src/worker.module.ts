import { nightlyDefinitions } from "./comparisons.js";
import { comparisons } from "./platform/db/comparison.js";
import { type DynamicModule, Module } from "@nestjs/common";
import type { WorkerConfig } from "./platform/config.js";
import { PlatformModule } from "./platform/platform.module.js";
import { EventDispatcher } from "./platform/events/dispatcher.js";
import { EXTRA_JOBS, JobRunner } from "./platform/jobs/runner.js";
import { EXTRA_SCHEDULE, JobScheduler } from "./platform/jobs/scheduler.js";
import { DocumentJobs } from "./modules/documents/index.js";
import {
  CrossAccessConsumer,
  NightlyComparisons,
  ReportWorker,
  NotificationConsumers,
} from "./modules/audit-support/index.js";
import { SequenceService } from "./modules/identity/index.js";
import {
  ContractDrafts,
  DepositContractConsumer,
  ReceptionPdfConsumer,
  ReconciliationService,
  custodyReconciliationJob,
  custodyReconciliationTime,
  ReservationsService,
  custodyReservationExpiryJob,
} from "./modules/agd-core/index.js";
import { WarehouseReservations } from "./modules/wms/index.js";
import { DepositOrderSource } from "./modules/marketplace/index.js";
import {
  ReleaseEvents,
  WarehouseNotices,
} from "./modules/agd-release/index.js";
import { ReleaseService } from "./modules/agd-release/index.js";
import { ExitPassService } from "./modules/customs/index.js";
import { FiscalJobs } from "./modules/tax-compliance/index.js";
import {
  EnrollmentConsumer,
  CertificateConsumer,
  CERTIFICATE_ORIGIN,
  Certificates,
} from "./modules/lms/index.js";
import { TransferConsumer } from "./modules/tos/index.js";
import {
  CustomsConsumer,
  CustomsJobs,
  ReleaseNotices,
} from "./modules/customs/index.js";
import { MessageService } from "./modules/messaging/index.js";
import { WorkerTasks } from "./worker-tasks.js";

@Module({})
export class WorkerModule {
  static configure(config: WorkerConfig): DynamicModule {
    return {
      module: WorkerModule,
      imports: [PlatformModule.configure(config, config.DATABASE_WORKER_URL)],
      providers: [
        EventDispatcher,
        JobRunner,
        JobScheduler,
        WorkerTasks,
        DocumentJobs,
        { provide: comparisons, useValue: nightlyDefinitions },
        NightlyComparisons,
        ReportWorker,
        NotificationConsumers,
        CrossAccessConsumer,
        SequenceService,
        DepositOrderSource,
        ContractDrafts,
        DepositContractConsumer,
        ReceptionPdfConsumer,
        CustomsConsumer,
        TransferConsumer,
        EnrollmentConsumer,
        Certificates,
        CertificateConsumer,
        {
          provide: CERTIFICATE_ORIGIN,
          useValue: config.WEB_ORIGIN ?? "http://localhost:3000",
        },
        FiscalJobs,
        CustomsJobs,
        ExitPassService,
        ReleaseService,
        ReleaseEvents,
        MessageService,
        ReleaseNotices,
        WarehouseNotices,
        ReconciliationService,
        ReservationsService,
        WarehouseReservations,
        {
          provide: EXTRA_JOBS,
          inject: [
            NightlyComparisons,
            ReportWorker,
            CertificateConsumer,
            DocumentJobs,
            ReconciliationService,
            ReservationsService,
            FiscalJobs,
            ReleaseService,
            CustomsJobs,
          ],
          useFactory: (
            checks: NightlyComparisons,
            reports: ReportWorker,
            certificates: CertificateConsumer,
            docs: DocumentJobs,
            reconciliation: ReconciliationService,
            reservations: ReservationsService,
            fiscal: FiscalJobs,
            release: ReleaseService,
            customs: CustomsJobs,
          ) => ({
            "ops.reconcile": () => checks.run(),
            "reports.expire": () => reports.expire(),
            "lms.certificates": () => certificates.refresh(),
            "release.refresh": () => release.refresh(),
            "fiscal.refresh": () => fiscal.refresh(),
            "customs.remind": () => customs.remind(),
            "docs.rescan-quarantine": () => docs.rescan(),
            "docs.cleanup-orphans": () => docs.removeOrphans(),
            "docs.expire-versions": () => docs.expire(),
            [custodyReconciliationJob]: () => reconciliation.runNightly(),
            [custodyReservationExpiryJob]: () => reservations.expire(),
          }),
        },
        {
          provide: EXTRA_SCHEDULE,
          useValue: (now: Date, time: string) => [
            ...(now.getUTCMinutes() % 5 === 0
              ? [
                  "release.refresh",
                  "docs.rescan-quarantine",
                  custodyReservationExpiryJob,
                ]
              : []),
            ...(now.getUTCMinutes() === 0
              ? ["reports.expire", "lms.certificates"]
              : []),
            ...(time === "02:10" ? ["ops.reconcile"] : []),
            ...(time === "00:20" ? ["fiscal.refresh", "customs.remind"] : []),
            ...(time === "00:10" ? ["docs.expire-versions"] : []),
            ...(time === "03:15" ? ["docs.cleanup-orphans"] : []),
            ...(time === custodyReconciliationTime
              ? [custodyReconciliationJob]
              : []),
          ],
        },
      ],
    };
  }
}
