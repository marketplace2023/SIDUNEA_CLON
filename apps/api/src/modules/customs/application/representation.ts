import { sql } from "drizzle-orm";
import type { z } from "zod";
import type { decisionInput } from "@repo/contracts/customs/regimes";
import type { Database } from "../../../platform/db/database.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { CustomsService } from "./customs.service.js";

type Party = {
  owner: string;
  customer: string;
  agent: string;
  mandate: string;
};
// Registros de la empresa y no de un expediente: garantías, exportador y portafolio.
export async function represented(db: Database, mandateId: string) {
  const { rows } = await db
    .tx()
    .execute<Party>(
      sql`select id as mandate,organization_id as owner,counterparty_org_id as customer,agent_org_id as agent from customs.mandates where id=${mandateId}`,
    );
  return rows[0]!;
}
// Otra persona del AGD aprueba o rechaza lo que registró el representante.
export function reviewRecord(
  customs: CustomsService,
  ctx: SessionContext,
  table: "transit_guarantees" | "exporters" | "export_products",
  name: string,
  id: string,
  b: z.output<typeof decisionInput>,
  rejected: string,
) {
  if (ctx.orgKind !== "agd") throw new AppError(403, "FORBIDDEN");
  return customs.save(
    ctx,
    name + (b.approve ? ".approved" : ".rejected"),
    sql`update customs.${sql.identifier(table)} set status=${b.approve ? "vigente" : rejected},reviewed_by=${ctx.userId},review_note=${b.note ?? null},updated_at=now()
where id=${id} and organization_id=core.current_org() and status='por_aprobar' and recorded_by<>${ctx.userId} returning id`,
  );
}
