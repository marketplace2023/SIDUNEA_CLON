import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import { scannedSscc } from "@repo/contracts/agd/reception";
import { pickingTask } from "@repo/contracts/agd/release";

export const availableStock = sql`h.stock_status='disponible' and h.quantity>h.reserved
  and exists(select 1 from wms.locations l where l.id=h.location_id and l.blocked_reason is null)`;

type Allocation = {
  lotId: string;
  organizationId: string;
  depositorId: string;
  sourceType: string;
  sourceId: string;
  quantity: string;
  expiresAt: string;
  userId: string;
};
const tasks = sql`from wms.reservations r join wms.handling_units h on h.id=r.handling_unit_id
  join wms.lots t on t.id=h.lot_id join wms.items m on m.id=t.item_id
  left join wms.locations l on l.id=h.location_id
  where r.source_type='salida' and r.status='activa' and r.organization_id=core.current_org()`;
const taskFields = sql`r.id,h.lpn,h.sscc,l.code location,t.code lot,r.quantity::text,m.uom_code uom,
  r.picked_at is not null picked`;

@Injectable()
export class WarehouseReservations {
  constructor(private readonly db: Database) {}

  async reserve(request: Allocation) {
    const tx = this.db.tx();
    const units = await tx.execute<{ id: string }>(sql`
      select h.id from wms.handling_units h
      where h.lot_id=${request.lotId} and h.organization_id=${request.organizationId}
        and h.counterparty_org_id=${request.depositorId} and ${availableStock}
      order by h.id for update of h
    `);
    if (!units.rows.length)
      throw new AppError(
        422,
        "STOCK_UNAVAILABLE",
        "El lote no tiene existencias disponibles.",
      );
    const ids = sql`array[${sql.join(
      units.rows.map((unit) => sql`${unit.id}::uuid`),
      sql`,`,
    )}]`;
    await tx.execute(sql`
      select l.id from wms.locations l
      where exists(select 1 from wms.handling_units h where h.id=any(${ids}) and h.location_id=l.id)
      order by l.id for share of l
    `);
    const allocated = await tx.execute<{ complete: boolean }>(sql`
      with free as (
        select h.id,h.quantity-h.reserved as free,
          coalesce(sum(h.quantity-h.reserved) over (order by h.id rows between unbounded preceding and 1 preceding),0) as prior
        from wms.handling_units h where h.id=any(${ids}) and ${availableStock}
      ), portions as (
        select id,least(free,${request.quantity}::numeric-prior) as quantity from free where prior<${request.quantity}::numeric
      ), assignments as (
        insert into wms.reservations(handling_unit_id,organization_id,counterparty_org_id,quantity,source_type,
          source_id,expires_at,created_by)
        select id,${request.organizationId},${request.depositorId},quantity,${request.sourceType},
          ${request.sourceId},${request.expiresAt},${request.userId} from portions
        returning handling_unit_id,quantity
      ), updated as (
        update wms.handling_units h set reserved=h.reserved+a.quantity,
          row_version=h.row_version+1,updated_at=clock_timestamp()
        from assignments a where h.id=a.handling_unit_id returning a.quantity
      )
      select coalesce(sum(quantity),0)=${request.quantity}::numeric as complete from updated
    `);
    if (!allocated.rows[0]?.complete)
      throw new AppError(
        422,
        "STOCK_UNAVAILABLE",
        "El saldo libre del lote es insuficiente.",
      );
  }

  async pickingTasks(source: string) {
    const { rows } = await this.db.tx().execute(sql`
      select ${taskFields} ${tasks} and r.source_id=${source} order by l.code,h.lpn,r.id
    `);
    return rows.map((row) => pickingTask.parse(row));
  }

  async confirmPick(source: string, label: string, user: string) {
    const tx = this.db.tx();
    const sscc = scannedSscc.safeParse(label);
    const { rows } = await tx.execute<{
      id: string;
      picked: boolean;
      locationId: string;
    }>(sql`
      select r.id,r.picked_at is not null picked,h.location_id "locationId" ${tasks}
      and r.source_id=${source} and h.stock_status='disponible' and h.location_id is not null
      and r.expires_at>clock_timestamp()
      and (h.lpn=${label.toUpperCase()} or h.sscc=${sscc.success ? sscc.data : null})
      order by r.id for update of h,r
    `);
    if (rows.length !== 1)
      throw new AppError(
        422,
        "PICK_LABEL_NOT_RESERVED",
        "La etiqueta debe identificar una unidad disponible reservada para esta salida.",
      );
    const task = rows[0]!;
    const location = await tx.execute(sql`
      select id from wms.locations where id=${task.locationId} and blocked_reason is null for share
    `);
    if (!location.rows.length)
      throw new AppError(
        409,
        "INVALID_STATE",
        "La ubicación de la unidad está bloqueada.",
      );
    if (!task.picked)
      await tx.execute(sql`
        update wms.reservations set picked_at=clock_timestamp(),picked_by=${user},picked_label=${sscc.success ? sscc.data : label.toUpperCase()},
          row_version=row_version+1,updated_at=clock_timestamp()
        where id=${task.id}
      `);
    return { id: task.id, alreadyPicked: task.picked };
  }

  async pick(source: string, packages: number, weight: string, user: string) {
    const tx = this.db.tx();
    const scan = await tx.execute(sql`
      select 1 from wms.reservations where source_type='salida' and source_id=${source} and status='activa'
      having count(*)>0 and count(picked_at)=count(*)
    `);
    if (!scan.rows.length)
      throw new AppError(
        422,
        "PICKING_INCOMPLETE",
        "Almacén debe escanear todas las unidades reservadas antes de preparar la salida.",
      );
    const match =
      await tx.execute(sql`select 1 from wms.reservations r join wms.handling_units h on h.id=r.handling_unit_id where r.source_id=${source} and r.source_type='salida' and r.status='activa'
having count(*)=${packages} and (count(h.gross_weight_kg)<count(*) or round(sum(h.gross_weight_kg*r.quantity/h.quantity),3)=${weight}::numeric)`);
    if (!match.rowCount)
      throw new AppError(
        422,
        "PACKING_MISMATCH",
        "Los bultos o el peso no coinciden con las unidades reservadas.",
      );
    await tx.execute(sql`insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,from_location_id,from_status,to_status,source_type,source_id,performed_by)
select h.organization_id,h.counterparty_org_id,h.id,h.lot_id,'preparacion',0,h.location_id,h.stock_status,h.stock_status,'salida',r.source_id,${user}
from wms.reservations r join wms.handling_units h on h.id=r.handling_unit_id where r.source_type='salida' and r.source_id=${source} and r.status='activa'`);
  }
  async dispatch(source: string, user: string) {
    await this.db.tx().execute(sql`with portions as (
update wms.reservations set status='consumida',updated_at=now(),row_version=row_version+1 where source_type='salida' and source_id=${source} and status='activa' returning *
), moves as (
insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,from_location_id,from_status,to_status,source_type,source_id,performed_by)
select h.organization_id,h.counterparty_org_id,h.id,h.lot_id,'salida',-r.quantity,h.location_id,h.stock_status,'despachado','salida',r.source_id,${user}
from portions r join wms.handling_units h on h.id=r.handling_unit_id returning handling_unit_id,delta)
update wms.handling_units h set quantity=quantity+m.delta,reserved=reserved+m.delta,location_id=case when quantity+m.delta>0 then location_id end,stock_status=case when quantity+m.delta=0 then 'despachado' else stock_status end,
gross_weight_kg=case when quantity+m.delta>0 then nullif(round(gross_weight_kg*(quantity+m.delta)/quantity,4),0) end,row_version=row_version+1,updated_at=now()
from moves m where m.handling_unit_id=h.id`);
  }
  async returnDispatch(source: string, user: string, reason: string) {
    await this.db.tx().execute(sql`with returned as (
insert into wms.handling_units(organization_id,counterparty_org_id,lpn,lot_id,quantity,stock_status)
select organization_id,counterparty_org_id,'DEV-'||id,lot_id,-delta,'cuarentena' from wms.stock_moves where kind='salida' and source_type='salida' and source_id=${source} returning *
), moves as (
insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,to_status,source_type,source_id,performed_by,reason)
select organization_id,counterparty_org_id,id,lot_id,'devolucion',quantity,'cuarentena','salida',${source},${user},${reason} from returned)
insert into wms.quarantine_cases(organization_id,counterparty_org_id,handling_unit_id,reason,opened_by)
select organization_id,counterparty_org_id,id,${reason},${user} from returned`);
  }
  async release(sourceType: string, sourceId: string) {
    const tx = this.db.tx();
    await tx.execute(sql`
      select h.id from wms.handling_units h join wms.reservations r on r.handling_unit_id=h.id
      where r.source_type=${sourceType} and r.source_id=${sourceId} and r.status='activa'
        and h.organization_id=core.current_org()
      order by h.id for update of h
    `);
    await tx.execute(sql`
      with released as (
        update wms.reservations set status='liberada',row_version=row_version+1,updated_at=clock_timestamp()
        where source_type=${sourceType} and source_id=${sourceId} and status='activa'
          and organization_id=core.current_org() returning handling_unit_id,quantity
      )
      update wms.handling_units h set reserved=h.reserved-r.quantity,
        row_version=h.row_version+1,updated_at=clock_timestamp()
      from released r where h.id=r.handling_unit_id
    `);
  }
}
