import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { setTimeout } from "node:timers/promises";
import { Database } from "./platform/db/database.js";
import { EventDispatcher } from "./platform/events/dispatcher.js";
import { JobRunner } from "./platform/jobs/runner.js";
import { JobScheduler } from "./platform/jobs/scheduler.js";

@Injectable()
export class WorkerTasks
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(WorkerTasks.name);
  private readonly stop = new AbortController();
  private loop?: Promise<void>;

  constructor(
    private readonly database: Database,
    private readonly dispatcher: EventDispatcher,
    private readonly scheduler: JobScheduler,
    private readonly runner: JobRunner,
  ) {}

  onApplicationBootstrap() {
    this.loop = this.poll();
  }

  async beforeApplicationShutdown() {
    this.stop.abort();
    await this.loop;
  }

  private async poll() {
    let previouslyHealthy = true;
    while (!this.stop.signal.aborted) {
      try {
        if (await this.database.ping()) {
          await this.dispatcher.drain();
          await this.scheduler.schedule();
          await this.runner.drain();
          previouslyHealthy = true;
        } else if (previouslyHealthy) {
          this.logger.warn("El worker espera la conexión con PostgreSQL.");
          previouslyHealthy = false;
        }
      } catch (error) {
        if (previouslyHealthy) {
          this.logger.error({
            error: error instanceof Error ? error.name : typeof error,
          });
          previouslyHealthy = false;
        }
      }
      await setTimeout(1000, undefined, { signal: this.stop.signal }).catch(
        () => {},
      );
    }
  }
}
