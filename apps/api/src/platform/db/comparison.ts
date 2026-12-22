import type { SQL } from "drizzle-orm";
import type { comparisonNames } from "@repo/contracts/ops/reconciliation";
export interface Comparison {
  kind: keyof typeof comparisonNames;
  entity: string;
  organization?: string;
  query: SQL;
}
export const comparisons = Symbol("comparisons");
