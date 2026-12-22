import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import type { InternalEvent } from "../../../platform/events/outbox.js";
import { invoice, MessageService, receiptAdvice, shipNotice, shippingAdvice, type Dispatch, type Invoice, type ReceiptNotice } from "../../messaging/index.js"; // prettier-ignore

type Owned<T> = T & { id: string; receiver: string };
/** Traduce los hechos del almacén y de la facturación a los documentos X12 que espera el depositante. */
@Injectable()
export class WarehouseNotices extends CommandQueries implements OnModuleInit {
  constructor(
    db: Database,
    private readonly registry: EventRegistry,
    private readonly messages: MessageService,
  ) {
    super(db);
  }
  onModuleInit() {
    const add = (name: string, receive: (event: InternalEvent) => unknown) =>
      this.registry.add({
        code: "agd.messages",
        name,
        version: 1,
        receive: async (event) => void (await receive(event)),
      });
    add("agd.reception.signed", (event) => this.receipt(event.aggregateId));
    add("agd.release.delivered", (event) => this.dispatch(event.aggregateId));
    add("erp.invoice.issued", (event) => this.invoice(event.aggregateId));
  }
  private async receipt(act: string) {
    const { id, receiver, ...data } = await this.one<Owned<ReceiptNotice>>(
      sql`select a.id,a.counterparty_org_id as receiver,a.code,o.code as "order",o.transport_document as shipment,c.code as contract,w.trade_name as warehouse,d.trade_name as depositor,
(select json_agg(json_build_object('custody',k.code,'lot',t.code,'description',l.description,'uom',l.uom_code,'bl',l.bl_reference,'expected',l.expected_qty::text,'received',coalesce(k.received_qty,0)::text,
 'damaged',(select coalesce(sum(x.quantity),0)::text from agd.discrepancies x where x.inbound_line_id=l.id and x.kind='dano')) order by l.line_no)
 from agd.inbound_lines l join agd.custody_records k on k.inbound_line_id=l.id join wms.lots t on t.id=k.lot_id where l.inbound_order_id=o.id) as lines
from agd.reception_acts a join agd.inbound_orders o on o.id=a.inbound_order_id join agd.deposit_contracts c on c.id=o.contract_id
join core.organization_directory w on w.id=a.organization_id join core.organization_directory d on d.id=a.counterparty_org_id where a.id=${act}`,
    );
    // Si no quedó nada bajo custodia, no hay recepción que confirmar.
    if (!data.lines) return;
    await this.messages.send(
      {
        receiver,
        standard: "x12",
        type: "944",
        thread: id,
        subject: { type: "reception_act", id },
        title: `Recibido en almacén: ingreso ${data.order}`,
        data,
        build: receiptAdvice(data),
      },
      null,
    );
  }
  private async dispatch(order: string) {
    const { id, receiver, ...data } = await this.one<Owned<Dispatch>>(
      sql`select o.id,o.counterparty_org_id as receiver,o.code,o.code as "order",a.code as act,(a.delivered_at at time zone 'America/Caracas')::date::text as "deliveredOn",o.vehicle_plate as plate,a.seal_number as seal,
o.packages::text,o.weight_kg::float8::text as weight,a.received_by_name as "deliveredTo",c.code as contract,w.trade_name as warehouse,d.trade_name as depositor,
(select json_agg(json_build_object('custody',k.code,'lot',t.code,'description',n.description,'uom',l.uom_code,'quantity',l.quantity::text,
 'units',(select coalesce(json_agg(json_build_object('sscc',h.sscc,'quantity',r.quantity::text) order by h.lpn),'[]') from wms.reservations r join wms.handling_units h on h.id=r.handling_unit_id
  where r.source_type='salida' and r.source_id=a.authorization_id and r.status='consumida' and h.lot_id=k.lot_id)) order by k.code)
 from agd.release_lines l join agd.custody_records k on k.id=l.custody_id join wms.lots t on t.id=k.lot_id join agd.inbound_lines n on n.id=k.inbound_line_id where l.release_order_id=o.id) as lines
from agd.release_orders o join lateral (select * from agd.delivery_acts where release_order_id=o.id order by id desc limit 1) a on true join agd.deposit_contracts c on c.id=o.contract_id
join core.organization_directory w on w.id=o.organization_id join core.organization_directory d on d.id=o.counterparty_org_id where o.id=${order}`,
    );
    for (const [type, title, encode] of [
      ["945", "Despachado", shippingAdvice],
      ["856", "Aviso de embarque", shipNotice],
    ] as const)
      await this.messages.send(
        {
          receiver,
          standard: "x12",
          type,
          thread: id,
          subject: { type: "release_order", id },
          title: `${title}: salida ${data.order}`,
          data,
          build: encode(data),
        },
        null,
      );
  }
  private async invoice(document: string) {
    // Las notas de crédito y de débito tienen su propio documento; el 810 es solo la factura.
    const [row] = await this.rows<Owned<Invoice>>(
      sql`select i.id,i.counterparty_org_id as receiver,i.number,i.issued_on::text as "issuedOn",i.due_on::text as "dueOn",i.currency,i.tax::text,i.total::text,s.trade_name as seller,b.trade_name as buyer,
(select json_agg(json_build_object('description',l.description,'quantity',l.quantity::text,'price',round(l.amount/l.quantity,6)::text) order by l.line_no) from erp.invoice_lines l where l.invoice_id=i.id and l.quantity>0) as lines
from erp.invoices i join core.organization_directory s on s.id=i.organization_id join core.organization_directory b on b.id=i.counterparty_org_id where i.id=${document} and i.kind='factura' and i.counterparty_org_id<>i.organization_id`,
    );
    if (!row?.lines) return;
    const { id, receiver, ...data } = row;
    await this.messages.send(
      {
        receiver,
        standard: "x12",
        type: "810",
        thread: id,
        subject: { type: "invoice", id },
        title: `Factura ${data.number}`,
        data,
        build: invoice(data),
      },
      null,
    );
  }
}
