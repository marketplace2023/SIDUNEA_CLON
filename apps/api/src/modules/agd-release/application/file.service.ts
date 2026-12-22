import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/agd/files";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { InboundService } from "../../agd-core/index.js";
import { inventoryAdvice, MessageService, readShippingOrder, readStockTransfer, type Stock } from "../../messaging/index.js"; // prettier-ignore
import { ReleaseService } from "./release.service.js";

/** Archivos X12 con los que el depositante ordena desde su propio sistema. Crean los mismos documentos que los formularios. */
@Injectable()
export class FileService extends CommandQueries {
  constructor(
    db: Database,
    private readonly messages: MessageService,
    private readonly inbounds: InboundService,
    private readonly releases: ReleaseService,
  ) {
    super(db);
  }
  inbound(ctx: SessionContext, b: z.output<typeof schema.inboundFile>) {
    const file = readStockTransfer(b.message);
    return this.db.run(ctx, async () => {
      const contract = await this.contract(file.contract);
      const order = await this.inbounds.open(ctx, {
        contractId: contract.id,
        expectedAt: file.expectedAt,
        origin: file.origin,
        lines: file.lines,
      });
      await this.messages.import(
        contract.owner,
        "943",
        { reference: file.order, body: b.message },
        `Anuncio de ingreso ${file.order}`,
        { type: "inbound_order", id: order.id },
        file,
        ctx.userId,
      );
      return { id: order.id };
    });
  }
  release(ctx: SessionContext, b: z.output<typeof schema.releaseFile>) {
    const file = readShippingOrder(b.message);
    return this.db.run(ctx, async () => {
      const contract = await this.contract(file.contract);
      const lines = [];
      for (const line of file.lines) {
        const custody = await this.one<{ id: string }>(
          sql`select id from agd.custody_records where contract_id=${contract.id} and code=${line.custody} and uom_code=${line.uom}`,
          `El contrato no tiene la custodia ${line.custody} en la unidad ${line.uom}.`,
        );
        lines.push({ custodyId: custody.id, quantity: line.quantity });
      }
      const order = await this.releases.open(ctx, {
        contractId: contract.id,
        lines,
        receiverLogin: b.receiverLogin,
        receiverId: b.receiverId,
        versionId: b.versionId,
      });
      await this.messages.import(
        contract.owner,
        "940",
        { reference: file.order, body: b.message },
        `Orden de despacho ${file.order}`,
        { type: "release_order", id: order.id },
        file,
        ctx.userId,
      );
      return { id: order.id };
    });
  }
  /** El almacén entrega el inventario del contrato (846). Sin movimientos desde el último, no envía otro. */
  inventory(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const { owner, receiver, ...data } = await this.one<
        Stock & { owner: string; receiver: string }
      >(
        sql`select c.organization_id as owner,c.counterparty_org_id as receiver,c.code,c.code as contract,w.trade_name as warehouse,d.trade_name as depositor,
(select json_agg(json_build_object('custody',k.code,'lot',t.code,'description',l.description,'uom',k.uom_code,'onHand',(k.received_qty+k.adjusted_qty-k.released_qty)::text,
 'reserved',(select coalesce(sum(h.reserved),0)::text from wms.handling_units h where h.lot_id=k.lot_id)) order by k.code)
 from agd.custody_records k join wms.lots t on t.id=k.lot_id join agd.inbound_lines l on l.id=k.inbound_line_id where k.contract_id=c.id and k.received_qty+k.adjusted_qty>k.released_qty) as lines
from agd.deposit_contracts c join core.organization_directory w on w.id=c.organization_id join core.organization_directory d on d.id=c.counterparty_org_id
where c.id=${id} and core.current_org() in (c.organization_id,c.counterparty_org_id) and exists(select from agd.custody_records k where k.contract_id=c.id and k.received_qty+k.adjusted_qty>k.released_qty)`,
        "El contrato no tiene mercancía bajo custodia.",
      );
      const sent = await this.db.withOrganization(
        owner,
        "mensaje_electronico",
        () =>
          this.messages.send(
            {
              receiver,
              standard: "x12",
              type: "846",
              thread: id,
              subject: { type: "deposit_contract", id },
              title: `Inventario del contrato ${data.contract}`,
              data,
              build: inventoryAdvice(data),
            },
            ctx.userId,
          ),
      );
      return { id: sent.id };
    });
  }
  private async contract(code: string) {
    const found = await this.rows<{ id: string; owner: string }>(
      sql`select id,organization_id as owner from agd.deposit_contracts where code=${code} and counterparty_org_id=core.current_org()`,
    );
    if (found.length !== 1)
      throw new AppError(
        422,
        "INVALID_STATE",
        found.length
          ? `Tienes el contrato ${code} con más de un almacén. Usa el formulario.`
          : `Tu empresa no tiene el contrato ${code}.`,
      );
    return found[0]!;
  }
}
