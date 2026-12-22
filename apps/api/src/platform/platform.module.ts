import { type DynamicModule, Global, Module } from "@nestjs/common";
import type { ServiceConfig } from "./config.js";
import { Database } from "./db/database.js";
import { ClamAv } from "./files/clamav.js";
import { FileStore } from "./files/file-store.js";
import { AuditWriter } from "./audit/audit-writer.js";
import { CommandRunner } from "./command-runner.js";
import { Outbox } from "./events/outbox.js";
import { EventRegistry } from "./events/registry.js";
import { CrossAccessDetector } from "./http/not-found.js";

@Global()
@Module({})
export class PlatformModule {
  static configure(
    config: ServiceConfig,
    connectionString: string,
  ): DynamicModule {
    return {
      module: PlatformModule,
      providers: [
        AuditWriter,
        CommandRunner,
        Outbox,
        EventRegistry,
        CrossAccessDetector,
        {
          provide: FileStore,
          useFactory: () =>
            new FileStore(config.FILES_DIR, config.FILES_BACKUP_DIR),
        },
        {
          provide: Database,
          useFactory: () =>
            new Database(connectionString, config.DATABASE_POOL_MAX),
        },
        {
          provide: ClamAv,
          useFactory: () =>
            new ClamAv(
              config.CLAMAV_HOST,
              config.CLAMAV_PORT,
              config.CLAMAV_MAX_SCANS,
            ),
        },
      ],
      exports: [
        Database,
        ClamAv,
        FileStore,
        AuditWriter,
        CommandRunner,
        Outbox,
        EventRegistry,
        CrossAccessDetector,
      ],
    };
  }
}
