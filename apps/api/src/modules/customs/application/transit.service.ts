import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type * as schema from "@repo/contracts/customs/regimes";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { OperationsService } from "./operations.service.js";
import { represented, reviewRecord } from "./representation.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
const today = sql`(now() at time zone 'America/Caracas')::date`;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}
// La mercancía que estaba en custodia debe haber cruzado la puerta con su pase. La que sale directa del puerto no pasa por el almacén.
export const ready = sql`(exists(select from customs.exit_passes p where p.declaration_id=t.declaration_id) and (
 not exists(select from customs.custody_dossiers k join customs.declarations d on d.bl_id=k.bl_id where d.id=t.declaration_id and k.status='vigente')
 or exists(select from customs.exit_passes p where p.declaration_id=t.declaration_id and p.quantity<=(select coalesce(sum(u.quantity),0) from customs.exit_pass_usages u
  join agd.release_lines l on l.id=u.release_line_id join agd.gate_passes g on g.release_order_id=l.release_order_id where u.pass_id=p.id and u.reversed_at is null and g.status='salido'))))`;

// Consola MODTRB: garantías, salida de la aduana de partida y llegada a la de destino.
@Injectable()
export class TransitService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  guarantee(ctx: SessionContext, b: Input<"guaranteeInput">) {
    return this.db.run(ctx, () =>
      this.customs.authorized(ctx, b.mandateId, "crear", async (mandateId) => {
        const party = await represented(this.db, mandateId);
        const doc = await this.operations.document(ctx, b.versionId, party);
        if (doc.type !== "AGD-SID-DOC-INF-014")
          invalid(
            "Adjunta el soporte de la garantía, de tipo AGD-SID-DOC-INF-014.",
          );
        return this.customs.save(
          ctx,
          "guarantee.recorded",
          sql`insert into customs.transit_guarantees(organization_id,counterparty_org_id,kind,issuer,number,amount,currency,valid_until,document_id,version_id,recorded_by)
select ${party.owner},${party.customer},${b.kind},${b.issuer},${b.number},${b.amount},m.code,${b.until},${doc.id},${b.versionId},${ctx.userId} from core.currencies m
where m.code=${b.currency} and ${b.until}::date>=${today}
and not exists(select from customs.transit_guarantees g where g.organization_id=${party.owner} and g.issuer=${b.issuer} and g.number=${b.number} and g.status<>'rechazada') returning id`,
        );
      }),
    );
  }
  decide(ctx: SessionContext, id: string, b: Input<"decisionInput">) {
    return this.db.run(ctx, () =>
      reviewRecord(
        this.customs,
        ctx,
        "transit_guarantees",
        "guarantee",
        id,
        b,
        "rechazada",
      ),
    );
  }
  // Datos del viaje. Se pueden corregir hasta que la DUA se registre.
  prepare(ctx: SessionContext, id: string, b: Input<"transitInput">) {
    return this.operations.change(
      ctx,
      id,
      "Tránsito preparado",
      async (c) => {
        const [target] = await this.rows(
          sql`select office_code as office from customs.declarations where id=${id} and procedure='transito' and kind='DUA' and status='borrador'`,
        );
        if (!target)
          invalid("El viaje se prepara sobre una DUA de tránsito en borrador.");
        if (target.office === b.destination)
          invalid("La aduana de destino debe ser distinta de la de partida.");
        const [usable] = await this.rows(
          sql`select 1 from customs.transit_guarantees g join customs.guarantee_balances x on x.guarantee_id=g.id and x.usable where g.id=${b.guaranteeId} and g.counterparty_org_id=${c.customer}`,
        );
        if (!usable) invalid("Selecciona una garantía aprobada y vigente.");
        return this.customs.save(
          ctx,
          "transit.prepared",
          sql`insert into customs.transit_operations(organization_id,counterparty_org_id,case_id,declaration_id,destination_office,guarantee_id,carrier,vehicle_plate,driver_name,driver_national_id,route)
select ${c.owner},${c.customer},${c.id},${id},f.code,${b.guaranteeId},${b.carrier},${b.plate},${b.driver},${b.driverId},${b.route} from customs.customs_offices f where f.code=${b.destination}
on conflict(declaration_id) do update set destination_office=excluded.destination_office,guarantee_id=excluded.guarantee_id,carrier=excluded.carrier,
vehicle_plate=excluded.vehicle_plate,driver_name=excluded.driver_name,driver_national_id=excluded.driver_national_id,route=excluded.route,updated_at=now() returning id`,
        );
      },
      false,
      "declaration",
    );
  }
  // La aduana de partida coloca el precinto y fija cuándo debe llegar.
  depart(ctx: SessionContext, id: string, b: Input<"departureInput">) {
    return this.operations.change(
      ctx,
      id,
      "Salida del tránsito validada",
      async (c) => {
        await this.rows(
          sql`select id from customs.transit_operations where id=${id} for update`,
        );
        const [target] = await this.rows(
          sql`select t.status,s.settled,${ready} as ready,${b.dueAt}::timestamptz>now() as future from customs.transit_operations t left join customs.duty_state s on s.declaration_id=t.declaration_id where t.id=${id}`,
        );
        if (target?.status !== "garantizado")
          invalid("Este tránsito no espera su salida.");
        if (!target.settled)
          invalid("La DUA todavía no tiene pase de salida vigente.");
        if (!target.ready)
          invalid(
            "La mercancía sigue en el almacén. Registra primero su entrega y el cruce de la puerta.",
          );
        if (!target.future) invalid("El plazo de llegada debe ser futuro.");
        const saved = await this.customs.save(
          ctx,
          "transit.departed",
          sql`update customs.transit_operations set status='en_transito',departure_seal=${b.seal},due_at=${b.dueAt},departed_at=now(),departed_by=${ctx.userId},departed_name=(select full_name from core.users where id=${ctx.userId}),updated_at=now() where id=${id} returning id`,
        );
        await this.operations.emit(c.owner, c.id, "transit.departed");
        return saved;
      },
      true,
      "transit",
    );
  }
  // La aduana de destino valida la llegada. Si todo coincide, su mensaje libera la garantía (art. 50).
  arrive(ctx: SessionContext, id: string, b: Input<"arrivalInput">) {
    return this.operations.change(
      ctx,
      id,
      "Llegada del tránsito validada",
      async (c) => {
        await this.rows(
          sql`select id from customs.transit_operations where id=${id} for update`,
        );
        const [target] = await this.rows(
          sql`select t.status,t.departed_by=${ctx.userId} as mine,t.departure_seal as seal,t.due_at<now() as late,coalesce(a.packages,d.packages)::text as packages,
coalesce((select sum(l.weight_kg) from customs.final_lines l where l.declaration_id=d.id),d.gross_weight_kg)::text as weight
from customs.transit_operations t join customs.declarations d on d.id=t.declaration_id left join customs.recognition_acts a on a.declaration_id=d.id where t.id=${id}`,
        );
        if (target?.status !== "en_transito")
          invalid("Este tránsito no está en camino.");
        if (target.mine)
          invalid("Quien validó la salida no puede validar la llegada.");
        const differences: string[] = [];
        if (target.seal !== b.seal)
          differences.push(
            `Precinto: salió con ${String(target.seal)} y llegó con ${b.seal}`,
          );
        if (Number(target.packages) !== Number(b.packages))
          differences.push(
            `Bultos: salieron ${Number(target.packages)} y llegaron ${Number(b.packages)}`,
          );
        // Misma tolerancia del 3 % que usa el pesaje del CINI.
        const weight = Number(target.weight);
        if (Math.abs(Number(b.weight) - weight) > weight * 0.03)
          differences.push(
            `Peso: salieron ${weight} kg y llegaron ${Number(b.weight)} kg`,
          );
        if (target.late) differences.push("Llegó después del plazo fijado");
        const saved = await this.customs.save(
          ctx,
          "transit.arrived",
          sql`update customs.transit_operations set status=${differences.length ? "con_diferencias" : "concluido"},arrival_seal=${b.seal},arrival_packages=${b.packages},arrival_weight_kg=${b.weight},arrival_note=${b.note ?? null},
arrived_at=now(),arrived_by=${ctx.userId},arrived_name=(select full_name from core.users where id=${ctx.userId}),differences=array(select jsonb_array_elements_text(${JSON.stringify(differences)}::jsonb)),updated_at=now() where id=${id} returning id`,
        );
        if (differences.length)
          await this.operations.emit(c.owner, c.id, "transit.differences");
        else await this.close(ctx, c, id, "liberacion");
        return saved;
      },
      true,
      "transit",
    );
  }
  private async close(
    ctx: SessionContext,
    c: { owner: string; id: string },
    id: string,
    outcome: "liberacion" | "ejecucion",
  ) {
    await this.rows(
      sql`select customs.close_guarantee(${id},${outcome},(select full_name from core.users where id=${ctx.userId}))`,
    );
    await this.operations.emit(
      c.owner,
      c.id,
      outcome === "liberacion" ? "transit.released" : "transit.executed",
    );
  }
  resolve(ctx: SessionContext, id: string, b: Input<"resolutionInput">) {
    return this.operations.change(
      ctx,
      id,
      b.execute ? "Garantía de tránsito ejecutada" : "Diferencias aceptadas",
      async (c) => {
        const [target] = await this.rows(
          sql`select status,arrived_by=${ctx.userId} as mine from customs.transit_operations where id=${id} for update`,
        );
        if (target?.status !== "con_diferencias")
          invalid("Este tránsito no tiene diferencias por resolver.");
        if (target.mine)
          invalid("Quien validó la llegada no resuelve sus diferencias.");
        const saved = await this.customs.save(
          ctx,
          "transit.resolved",
          sql`update customs.transit_operations set status=${b.execute ? "ejecutado" : "concluido"},resolved_at=now(),resolved_by=${ctx.userId},resolution=${b.note},updated_at=now() where id=${id} returning id`,
        );
        await this.close(ctx, c, id, b.execute ? "ejecucion" : "liberacion");
        return saved;
      },
      true,
      "transit",
    );
  }
}
