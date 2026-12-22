import { Controller, Get } from "@nestjs/common";
import { healthSchema, type Health } from "@repo/contracts/system/health";
import { Database } from "../../../platform/db/database.js";
import { ClamAv } from "../../../platform/files/clamav.js";
import { AppError } from "../../../platform/http/app-error.js";
import { Public } from "../../../platform/http/access.js";

@Controller("health")
export class HealthController {
  constructor(
    private readonly database: Database,
    private readonly clamav: ClamAv,
  ) {}

  @Get()
  @Public()
  async getHealth(): Promise<Health> {
    const [database, antivirus] = await Promise.all([
      this.database.ping(),
      this.clamav.ping(),
    ]);
    if (!database) throw new AppError(503, "DEPENDENCY_UNAVAILABLE");
    return healthSchema.parse({
      status: antivirus ? "ok" : "degraded",
      database,
      antivirus,
    });
  }
}
