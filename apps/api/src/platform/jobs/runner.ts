import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../db/database.js";

type ClaimedJob = {
  id: string;
  kind: string;
  attempts: number;
};

export const EXTRA_JOBS = Symbol("extra-jobs");
export type ExtraJobs = Record<string, () => Promise<void>>;

@Injectable()
export class JobRunner {
  private readonly logger = new Logger(JobRunner.name);

  constructor(
    private readonly database: Database,
    @Optional() @Inject(EXTRA_JOBS) private readonly extra: ExtraJobs = {},
  ) {}

  async drain(batchSize = 20) {
    for (let processed = 0; processed < batchSize; processed++) {
      const job = await this.claim();
      if (!job) return;
      try {
        await this.run(job);
      } catch (error) {
        await this.markFailure(
          job,
          error instanceof Error ? error.name : "JobError",
        );
      }
    }
  }

  private async claim() {
    return this.database.run({ mode: "worker" }, async () => {
      const tx = this.database.tx();
      await tx.execute(sql`
        update ops.internal_jobs set status='fallido', locked_until=null, last_error='LeaseExpired'
        where status='en_curso' and locked_until <= clock_timestamp() and attempts >= 5
      `);
      const task = await tx.execute<ClaimedJob>(sql`
        with selected as (
          select id from ops.internal_jobs where run_at <= clock_timestamp() and attempts < 5
            and (status='pendiente' or (status='en_curso' and locked_until <= clock_timestamp()))
          order by run_at,id limit 1 for update skip locked
        )
        update ops.internal_jobs j set status='en_curso', attempts=j.attempts+1,
          locked_until=clock_timestamp() + interval '5 minutes'
        from selected where j.id=selected.id returning j.id,j.kind,j.attempts
      `);
      return task.rows[0];
    });
  }

  private async run(job: ClaimedJob) {
    await this.database.run({ mode: "worker" }, async () => {
      const current = await this.database.tx().execute(sql`
        select id from ops.internal_jobs where id=${job.id} and attempts=${job.attempts}
          and status='en_curso' and locked_until>clock_timestamp() for update
      `);
      if (!current.rowCount) return;
      await this.execute(job);
      await this.database.tx().execute(sql`
        update ops.internal_jobs set status='hecho', locked_until=null,last_error=null where id=${job.id}
      `);
    });
  }

  private async markFailure(job: ClaimedJob, failure: string) {
    await this.database.run({ mode: "worker" }, async () => {
      await this.database.tx().execute(sql`
        update ops.internal_jobs set locked_until=null, last_error=${failure},
          status=${job.attempts >= 5 ? "fallido" : "pendiente"}, run_at=clock_timestamp() + interval '1 minute'
        where id=${job.id} and attempts=${job.attempts} and status='en_curso'
      `);
    });
    this.logger.warn({ job: job.kind, attempt: job.attempts, failure });
  }

  private async execute(job: ClaimedJob) {
    const tx = this.database.tx();
    switch (job.kind) {
      case "ops.seal-audit":
        await tx.execute(sql`select ops.seal_audit()`);
        break;
      case "ops.verify-audit": {
        const integrity = await tx.execute<{ seq: string }>(
          sql`select ops.broken_audit_seals() as seq limit 1`,
        );
        const broken = integrity.rows[0]?.seq;
        if (!broken) break;
        const org = await tx.execute<{ id: string }>(
          sql`select id from core.organizations where tax_id='J-00000000-0'`,
        );
        const platformId = org.rows[0]?.id;
        if (!platformId) throw new Error("PLATFORM_NOT_SEEDED");
        await this.database.withOrganization(
          platformId,
          "trabajo_programado",
          async () => {
            await this.database.tx().execute(sql`
            insert into ops.incident_reports(organization_id, code, kind, severity, summary, dedupe_key)
            values (${platformId}, ${"AUDIT-" + broken}, 'datos', 'critica',
              'La bitácora no coincide con su sello.', ${"audit-broken:" + broken})
            on conflict(dedupe_key) do nothing
          `);
          },
        );
        break;
      }
      case "identity.cleanup":
        await tx.execute(
          sql`delete from core.sessions where expires_at < clock_timestamp() - interval '30 days'`,
        );
        await tx.execute(
          sql`delete from core.login_attempts where attempted_at < clock_timestamp() - interval '30 days'`,
        );
        await tx.execute(
          sql`delete from core.recovery_attempts where attempted_at < clock_timestamp() - interval '30 days'`,
        );
        await tx.execute(sql`
          update core.recovery_requests set status='vencida' where status in ('pendiente','aprobada')
            and coalesce(expires_at, created_at + interval '30 days') < clock_timestamp()
        `);
        break;
      default:
        if (!Object.hasOwn(this.extra, job.kind))
          throw new Error("UNKNOWN_JOB_KIND");
        await this.extra[job.kind]!();
    }
  }
}
