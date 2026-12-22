import { sql } from "drizzle-orm";
import type { Comparison } from "../../platform/db/comparison.js";
export const sealComparisons: Comparison[] = [
  {
    kind: "bitacora",
    organization: "plataforma",
    entity: "audit_seal",
    query: sql`
select core.current_org() entity_id,null::uuid recinto_id,'Tramo '||seq reference,'Sello íntegro' expected,'Verificación fallida' found from ops.broken_audit_seals() seq`,
  },
];
