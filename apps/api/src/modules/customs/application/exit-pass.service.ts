import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import { positiveQty } from "@repo/contracts/agd/setup";

type Usage = {
  custodyId: string;
  passId: string;
  releaseLineId: string;
  quantity: string;
  uom: string;
};

@Injectable()
export class ExitPassService {
  constructor(private readonly database: Database) {}

  // Participa en la transacción de entrega después del bloqueo de expediente y custodia.
  async consume(input: Usage) {
    const tx = this.database.tx();
    const quantity = positiveQty.parse(input.quantity);
    const locked = await tx.execute(
      sql`select id from customs.exit_passes where id=${input.passId} and organization_id=core.current_org() for update`,
    );
    if (!locked.rowCount) throw new AppError(404, "NOT_FOUND");
    const result = await tx.execute(sql`
insert into customs.exit_pass_usages(organization_id,counterparty_org_id,case_id,pass_id,release_line_id,quantity)
select x.organization_id,x.counterparty_org_id,x.case_id,x.id,${input.releaseLineId},${quantity}
from customs.exit_passes x join customs.duty_state s on s.declaration_id=x.declaration_id and s.settled
join customs.custody_dossiers l on l.case_id=x.case_id and l.bl_id=x.bl_id and l.status='vigente'
join agd.custody_records k on k.id=l.custody_id and k.uom_code=x.uom_code
where x.id=${input.passId} and k.id=${input.custodyId} and x.uom_code=${input.uom}
and not exists(select 1 from customs.customs_holds h where h.lifted_at is null and (h.case_id=x.case_id or h.custody_id=k.id))
and x.quantity>=${quantity}::numeric+coalesce((select sum(u.quantity) from customs.exit_pass_usages u where u.pass_id=x.id and u.reversed_at is null),0)
returning id`);
    if (!result.rowCount)
      throw new AppError(
        422,
        "EXIT_PASS_UNAVAILABLE",
        "El pase de salida no cubre esta entrega.",
      );
  }
  // Cadena de custodia abierta por el Acto Único de la mercancía que sale en esta orden.
  async custodyChain(orderId: string, gatePassId: string) {
    const { rows } = await this.database.tx().execute<{
      id: string;
      number: string;
      seal: string;
      accepted: boolean;
    }>(sql`select a.id,a.number,a.seal_number as seal,
exists(select from agd.exit_controls x where x.pass_id=${gatePassId} and x.resolved_at is not null and exists(select from unnest(x.inconsistencies) i where i like 'Cadena de custodia:%')) as accepted
from customs.conformity_acts a join customs.inspection_requests q on q.id=a.request_id join customs.exit_passes p on p.bl_id=q.bl_id
join customs.exit_pass_usages u on u.pass_id=p.id and u.reversed_at is null join agd.release_lines l on l.id=u.release_line_id
where l.release_order_id=${orderId} and a.result='conforme' limit 1`);
    return rows[0];
  }
  // El control conforme del Resguardo entrega la carga al CINI y cierra la cadena.
  async closeChain(actId: string, userId: string) {
    await this.database
      .tx()
      .execute(
        sql`update customs.conformity_acts set chain_closed_at=now(),chain_closed_by=${userId},updated_at=now() where id=${actId} and chain_closed_at is null`,
      );
  }
  async revert(releaseLineId: string) {
    await this.database
      .tx()
      .execute(
        sql`update customs.exit_pass_usages set reversed_at=clock_timestamp() where release_line_id=${releaseLineId} and organization_id=core.current_org() and reversed_at is null`,
      );
  }
}
