import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import type { InternalEvent } from "../../../platform/events/outbox.js";
import { cusres, MessageService } from "../../messaging/index.js";

type Notice = {
  pass_id: string;
  number: string;
  valid: boolean;
  terminal_id: string;
  registry: string | null;
  bill: string;
  packages: string;
  uom: string;
  containers: string[];
};
/** Avisa a la terminal cada levante (CUSRES). Es informativo: la puerta consulta siempre el estado vigente del pase. */
@Injectable()
export class ReleaseNotices extends CommandQueries implements OnModuleInit {
  constructor(
    db: Database,
    private readonly registry: EventRegistry,
    private readonly messages: MessageService,
  ) {
    super(db);
  }
  onModuleInit() {
    this.registry.add({
      code: "customs.cusres",
      name: "customs.exit.issued",
      version: 1,
      receive: (event) => this.notify(event),
    });
  }
  private async notify(event: InternalEvent) {
    const notices = await this.rows<Notice>(
      sql`select pass_id,number,valid,terminal_id,registry,bill,packages::float8::text,uom,containers from core.exit_notices(${event.aggregateId})`,
    );
    for (const item of notices.filter((notice) => notice.valid)) {
      const data = {
        pass: item.number,
        registry: item.registry,
        bill: item.bill,
        packages: `${item.packages} ${item.uom}`,
        containers: item.containers,
      };
      await this.messages.send(
        {
          receiver: item.terminal_id,
          standard: "edifact",
          type: "CUSRES",
          thread: item.pass_id,
          subject: { type: "exit_pass", id: item.pass_id },
          title: `Levante del conocimiento ${item.bill} · pase ${item.number}`,
          data,
          build: cusres(data),
        },
        null,
      );
    }
  }
}
