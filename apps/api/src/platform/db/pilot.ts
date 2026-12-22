import type { SQL } from "drizzle-orm";
export type Period = { start: SQL; end: SQL; sites: SQL };
export type PilotSource = (
  period: Period,
) => Partial<Record<"documents" | "events" | "lines" | "exits", SQL>>;
export const pilotSources = Symbol("pilot-sources");
