import type { CommandQueries } from "../../../platform/db/command-queries.js";
import type { Database } from "../../../platform/db/database.js";
import type { Command } from "@repo/contracts/erp/records";
type Saved = { id: string; status: string };
type WithMoney = Saved & { currency: string; amount: string };
type PaymentContext = {
  db: Database;
  queries: CommandQueries;
  document(version: string, types?: string[]): Promise<string>;
  share(doc: string, grantee: string, source: string): Promise<void>;
  entry(user: string, event: string, source: WithMoney): Promise<Saved>;
  emit(org: string, name: string, id: string): Promise<unknown>;
};

export const PAYMENT_COMMAND = Symbol("paymentCommand");
export type PaymentCommand = (
  ctx: PaymentContext,
  org: string,
  user: string,
  cmd: Extract<
    Command,
    { kind: "payment" | "review" | "statement" | "reconcile" }
  >,
) => Promise<Saved>;
