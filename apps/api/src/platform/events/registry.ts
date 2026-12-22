import { Injectable } from "@nestjs/common";
import type { InternalEvent } from "./outbox.js";

export interface EventConsumer {
  code: string;
  name: string;
  version: number;
  receive(event: InternalEvent): Promise<void>;
}

@Injectable()
export class EventRegistry {
  private readonly consumers = new Map<string, EventConsumer[]>();

  add(consumer: EventConsumer) {
    const key = consumer.name + ":" + consumer.version;
    const entries = this.consumers.get(key) ?? [];
    if (entries.some((entry) => entry.code === consumer.code)) {
      throw new Error("DUPLICATE_EVENT_CONSUMER");
    }
    this.consumers.set(key, [...entries, consumer]);
  }

  list(name: string, version: number) {
    return this.consumers.get(name + ":" + version) ?? [];
  }
}
