import { CommandQueries } from "../../../platform/db/command-queries.js";
import { ErpService } from "./erp.service.js";
import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import { overview, type Command } from "@repo/contracts/erp/procurement";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

const today = sql`(clock_timestamp() at time zone 'America/Caracas')::date`;
type Saved = { id: string; status: string };
type WithMoney = Saved & { currency: string; amount: string };
function fail(detail: string, code = "INVALID_STATE"): never {
  throw new AppError(422, code, detail);
}
@Injectable()
export class ProcurementService extends CommandQueries {
  constructor(
    db: Database,
    private readonly ledger: ErpService,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }
  private emit(org: string, name: string, id: string) {
    return this.events.emit({
      organizationId: org,
      name,
      aggregateType: name.split(".")[1]!,
      aggregateId: id,
      version: 1,
      payload: { id },
    });
  }

  overview(ctx: SessionContext, mine: boolean) {
    if (!ctx.orgId || ctx.recintoId) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const full = (q: SQL) => (mine ? [] : this.rows(q));
      return overview.parse({
        centers: await this.rows(
          sql`select id,code||' · '||name title from erp.cost_centers order by code`,
        ),
        roles: await full(
          sql`select distinct r.id,r.name title,r.code detail from core.roles r join core.role_permissions p on p.role_id=r.id where p.permission_code in ('erp.purchase.approve','payments.order.authorize') and ${ctx.orgKind} = any(r.org_kinds)`,
        ),
        limits: await full(
          sql`select l.id,r.name||' · '||l.operation title,l.currency,l.max_amount::text amount from erp.approval_limits l join core.roles r on r.id=l.role_id`,
        ),
        accounts: await full(
          sql`select id,code||' · '||name title from erp.accounts where active and accepts_entries and kind='gasto'`,
        ),
        banks: await full(
          sql`select id,name||' · '||masked_number title,currency from erp.bank_accounts where active`,
        ),
        documents: await this.rows(
          sql`select v.id,d.title,d.type_code detail from docs.release_versions v join docs.documents d on d.id=v.document_id where d.organization_id=core.current_org() and (d.type_code='AGD-ERP-DOC-INF-005' or (not ${mine} and d.type_code in ('AGD-ERP-DOC-INF-006','AGD-ERP-DOC-INF-009')))`,
        ),
        suppliers: await full(
          sql`select id,name||' · '||coalesce(tax_id,country,'') title from core.parties where organization_id=core.current_org() order by name`,
        ),
        requests: await this.rows(
          sql`select r.id,r.code||' · '||r.justification title,r.status,r.currency,c.name||' · '||(select string_agg((x->>'description')||' × '||(x->>'quantity')||' a '||(x->>'price'),', ') from jsonb_array_elements(r.lines) x) detail from erp.purchase_requests r join erp.cost_centers c on c.id=r.cost_center_id where not ${mine} or r.requested_by=${ctx.userId} order by r.id desc`,
        ),
        orders: await this.rows(
          sql`select o.id,o.code||' · '||s.name title,o.status,r.code||' · '||r.justification||' · '||c.name detail,o.request_id parent,o.supplier_party_id supplier,o.currency,o.total::text amount from erp.purchase_orders o join core.parties s on s.id=o.supplier_party_id join erp.purchase_requests r on r.id=o.request_id join erp.cost_centers c on c.id=r.cost_center_id where not ${mine} or r.requested_by=${ctx.userId} order by o.id desc`,
        ),
        lines: await this.rows(
          sql`select l.id,l.description title,l.purchase_order_id parent,l.quantity::text,l.unit_price::text price,l.received_qty::text received,l.amount::text from erp.purchase_order_lines l join erp.purchase_orders o on o.id=l.purchase_order_id join erp.purchase_requests r on r.id=o.request_id where not ${mine} or r.requested_by=${ctx.userId} order by l.line_no`,
        ),
        bills: await full(
          sql`select b.id,b.number||' · '||s.name title,b.status,b.currency,(b.subtotal+b.tax)::text amount,b.purchase_order_id parent,o.code||' · Vence '||b.due_on||' · Pagado '||b.paid||' · Disponible '||(b.subtotal+b.tax-b.paid-coalesce((select sum(p.amount) from erp.payment_orders p where p.vendor_bill_id=b.id and p.status in ('preparada','autorizada')),0)) detail from erp.vendor_bills b join core.parties s on s.id=b.supplier_party_id join erp.purchase_orders o on o.id=b.purchase_order_id order by b.id desc`,
        ),
        payments: await full(
          sql`select p.id,p.code||' · '||s.name title,p.status,b.currency,p.amount::text,b.number||coalesce(' · '||a.reference,'') detail from erp.payment_orders p join erp.vendor_bills b on b.id=p.vendor_bill_id join core.parties s on s.id=b.supplier_party_id left join erp.payments a on a.id=p.payment_id order by p.id desc`,
        ),
        budgets: await full(
          sql`select b.id,c.name||' · '||a.code||' '||a.name title,lower(b.period)||' al '||(upper(b.period)-1) detail,b.currency,b.amount::text,b.actual::text,(b.actual-b.amount)::text variance,case when b.approved_by is null then 'borrador' else 'aprobado' end status from erp.budget_execution b join erp.accounts a on a.id=b.account_id join erp.cost_centers c on c.id=b.cost_center_id order by b.id desc`,
        ),
      });
    });
  }
  async run(ctx: SessionContext, cmd: Command) {
    const org = ctx.orgId;
    if (!org || ctx.recintoId)
      throw new AppError(
        403,
        "FORBIDDEN",
        "Selecciona el perfil de organización para operar en el ERP.",
      );
    try {
      return await this.db.run(ctx, async () => {
        const result = await this.command(
          org,
          ctx.userId,
          cmd,
          ctx.permissions.has("erp.ledger.read"),
        );
        await this.audit.record(ctx, {
          action: "erp." + cmd.kind,
          entityType: "erp_operation",
          entityId: result.id,
          result: "ok",
        });
        return { id: result.id, status: result.status };
      });
    } catch (error) {
      const cause = (
        error as { cause?: { code?: string; constraint?: string } }
      )?.cause;
      if (["23503", "23514", "22003"].includes(cause?.code ?? ""))
        fail("Revisa las referencias, la moneda y los importes.");
      if (cause?.code === "23505" || cause?.code === "23P01")
        throw new AppError(
          409,
          cause.constraint === "payment_reference_uq"
            ? "DUPLICATE_REFERENCE"
            : "DUPLICATE_RECORD",
          "Ya existe un registro para esa referencia, origen o período.",
        );
      throw error;
    }
  }
  private async checkLimit(
    user: string,
    operation: "compra" | "pago",
    item: WithMoney,
  ) {
    await this.one(
      sql`select l.id from erp.approval_limits l join core.memberships m on m.role_id=l.role_id and m.organization_id=l.organization_id
where m.user_id=${user} and m.status='activa' and m.recinto_id is null and (m.valid_until is null or m.valid_until>now())
and l.operation=${operation} and l.currency=${item.currency} and l.max_amount>=${item.amount} for share of l`,
      "No tienes un límite suficiente para este importe y moneda.",
    );
  }
  private async command(
    org: string,
    user: string,
    cmd: Command,
    ledger: boolean,
  ): Promise<Saved> {
    const { id, kind, body: b } = cmd;
    switch (kind) {
      case "limit":
        return this.one(
          sql`insert into erp.approval_limits(organization_id,role_id,operation,currency,max_amount,created_by)
select core.current_org(),r.id,${b.operation},${b.currency},${b.amount},${user} from core.roles r join core.role_permissions p on p.role_id=r.id
where r.id=${b.roleId} and p.permission_code=${b.operation === "compra" ? "erp.purchase.approve" : "payments.order.authorize"}
on conflict(organization_id,role_id,operation,currency) do update set max_amount=excluded.max_amount returning id,'configurado' status`,
          "El rol no autoriza esta operación.",
        );
      case "supplier":
        return this.one(
          sql`insert into core.parties(organization_id,name,tax_id,country,created_by) values(core.current_org(),${b.name},${b.taxId},${b.country},${user}) returning id,'registrado' status`,
        );
      case "request":
        return this.one(
          sql`insert into erp.purchase_requests(organization_id,code,justification,cost_center_id,requested_by,created_by,status,currency,lines)
select core.current_org(),'REQ-'||upper(right(uuidv7()::text,10)),${b.justification},c.id,${user},${user},'solicitada',${b.currency},${JSON.stringify(b.lines)}::jsonb from erp.cost_centers c where c.id=${b.centerId}
and (select min(round(quantity*price,2))>0 and sum(round(quantity*price,2))<1e16 from jsonb_to_recordset(${JSON.stringify(b.lines)}::jsonb) as x(quantity numeric,price numeric)) returning id,status`,
          "Centro o importes de requisición inválidos.",
        );
      case "order": {
        const order = await this.one(
          sql`insert into erp.purchase_orders(organization_id,code,request_id,supplier_party_id,currency,total,prepared_by,created_by)
select core.current_org(),'OC-'||upper(right(uuidv7()::text,10)),r.id,s.id,r.currency,(select sum(round(quantity*price,2)) from jsonb_to_recordset(r.lines) as x(quantity numeric,price numeric)),${user},${user}
from erp.purchase_requests r join core.parties s on s.id=${b.supplierId} and s.organization_id=r.organization_id where r.id=${b.requestId} and r.status='solicitada' for update of r returning id,status`,
          "Selecciona una requisición pendiente y un proveedor propio.",
        );
        await this
          .rows(sql`insert into erp.purchase_order_lines(organization_id,purchase_order_id,line_no,description,quantity,unit_price,amount,created_by)
select core.current_org(),${order.id},n,x->>'description',(x->>'quantity')::numeric,(x->>'price')::numeric,round((x->>'quantity')::numeric*(x->>'price')::numeric,2),${user} from erp.purchase_requests r,jsonb_array_elements(r.lines) with ordinality as items(x,n) where r.id=${b.requestId}`);
        return order;
      }
      case "approve": {
        const o = await this.one<WithMoney & { request_id: string }>(
          sql`select o.id,o.status,o.total amount,o.currency,o.request_id from erp.purchase_orders o join erp.purchase_requests r on r.id=o.request_id
where o.id=${id} and o.status='borrador' and o.prepared_by<>${user} and r.requested_by<>${user} for update`,
          "Se requiere una orden pendiente y un aprobador independiente.",
        );
        await this.checkLimit(user, "compra", o);
        await this.rows(
          sql`update erp.purchase_requests set approved_by=${user},status='aprobada' where id=${o.request_id}`,
        );
        return this.one(
          sql`update erp.purchase_orders set approved_by=${user},status='aprobada' where id=${id} returning id,status`,
        );
      }
      case "receive": {
        const doc = await this.ledger.document(b.versionId, [
          "AGD-ERP-DOC-INF-005",
        ]);
        await this.one(
          sql`select o.id from erp.purchase_orders o join erp.purchase_requests r on r.id=o.request_id where o.id=${id} and o.status='aprobada' and (${ledger} or r.requested_by=${user}) for update of o`,
        );
        await this.one(
          sql`update erp.purchase_order_lines set received_qty=received_qty+${b.quantity} where purchase_order_id=${id} and id=${b.lineId} and received_qty+${b.quantity}<=quantity returning id`,
          "La cantidad excede lo pendiente o la línea no pertenece a esta orden.",
        );
        await this.rows(
          sql`insert into erp.acceptances(organization_id,purchase_order_line_id,quantity,accepted_by,accepted_on,version_id,document_id,created_by) values(core.current_org(),${b.lineId},${b.quantity},${user},${today},${b.versionId},${doc},${user})`,
        );
        return this.one(
          sql`update erp.purchase_orders set status=case when exists(select from erp.purchase_order_lines where purchase_order_id=${id} and received_qty<quantity) then 'aprobada' else 'recibida' end where id=${id} returning id,status`,
        );
      }
      case "bill": {
        const doc = await this.ledger.document(b.versionId, [
          "AGD-ERP-DOC-INF-006",
        ]);
        return this.one(
          sql`insert into erp.vendor_bills(organization_id,supplier_party_id,purchase_order_id,number,currency,subtotal,tax,due_on,version_id,document_id,created_by)
select core.current_org(),o.supplier_party_id,o.id,${b.number},o.currency,o.total,${b.tax},${b.dueOn},${b.versionId},${doc},${user} from erp.purchase_orders o
where o.id=${b.orderId} and o.status='recibida' and o.currency=${b.currency} and o.supplier_party_id=${b.supplierId} and o.total=${b.subtotal}
and (select count(*) from erp.purchase_order_lines where purchase_order_id=o.id)=${b.lines.length}
and (select count(distinct l.id) from erp.purchase_order_lines l join jsonb_to_recordset(${JSON.stringify(b.lines)}::jsonb) as x("lineId" uuid,quantity numeric,price numeric)
on l.id=x."lineId" and l.quantity=x.quantity and l.received_qty=x.quantity and l.unit_price=x.price where l.purchase_order_id=o.id)=${b.lines.length}
returning id,status`,
          "La factura debe coincidir con proveedor, moneda, subtotal y cada línea recibida de la orden.",
        );
      }
      case "approveBill": {
        const bill = await this.one<
          WithMoney & { purchase_order_id: string; version_id: string }
        >(
          sql`select id,status,currency,subtotal+tax amount,purchase_order_id,version_id from erp.vendor_bills where id=${id} and status='registrada' and created_by<>${user} for update`,
          "Otra persona debe aprobar la factura pendiente.",
        );
        await this.checkLimit(user, "compra", bill);
        await this.ledger.document(bill.version_id, ["AGD-ERP-DOC-INF-006"]);
        await this.rows(
          sql`update erp.purchase_requests set status='atendida' where id=(select request_id from erp.purchase_orders where id=${bill.purchase_order_id})`,
        );
        await this.rows(
          sql`update erp.purchase_orders set status='cerrada' where id=${bill.purchase_order_id}`,
        );
        await this.ledger.entry(user, "factura_proveedor", bill);
        await this.emit(org, "erp.bill.approved", id);
        return this.one(
          sql`update erp.vendor_bills set status='aprobada',approved_by=${user} where id=${id} returning id,status`,
        );
      }

      case "prepare":
        await this.one(
          sql`select id from erp.vendor_bills where id=${b.billId} and status='aprobada' for update`,
          "La factura debe estar aprobada y tener saldo.",
        );
        return this.one(
          sql`insert into erp.payment_orders(organization_id,code,vendor_bill_id,amount,prepared_by,created_by)
select core.current_org(),'OP-'||upper(right(uuidv7()::text,10)),id,${b.amount},${user},${user} from erp.vendor_bills b where b.id=${b.billId}
and b.subtotal+b.tax-b.paid-coalesce((select sum(amount) from erp.payment_orders where vendor_bill_id=b.id and status in ('preparada','autorizada')),0)>=${b.amount} returning id,status`,
          "El monto supera el saldo disponible.",
        );
      case "authorize": {
        const p = await this.one<WithMoney>(
          sql`select p.id,p.status,b.currency,p.amount from erp.payment_orders p join erp.vendor_bills b on b.id=p.vendor_bill_id where p.id=${id} and p.status='preparada' and p.prepared_by<>${user} and b.status='aprobada' for update of p`,
          "La orden debe estar preparada por otra persona.",
        );
        await this.checkLimit(user, "pago", p);
        return this.one(
          sql`update erp.payment_orders set status='autorizada',authorized_by=${user} where id=${id} returning id,status`,
        );
      }
      case "execute": {
        const doc = await this.ledger.document(b.versionId, [
          "AGD-ERP-DOC-INF-009",
        ]);
        const payment = await this.one<WithMoney & { vendor_bill_id: string }>(
          sql`insert into erp.payments(organization_id,code,direction,bank_account_id,version_id,vendor_bill_id,request_id,payer_bank,reference,currency,amount,allocated,paid_on,document_id,status,registered_by,reviewed_by,created_by)
select core.current_org(),p.code,'pago',a.id,${b.versionId},b.id,p.id,a.bank_name,${b.reference},b.currency,p.amount,p.amount,${b.date},${doc},'aprobado',${user},p.authorized_by,${user} from erp.payment_orders p join erp.vendor_bills b on b.id=p.vendor_bill_id join erp.bank_accounts a on a.id=${b.bankId} and a.active and a.currency=b.currency
where p.id=${id} and p.status='autorizada' and p.authorized_by<>${user} and b.status='aprobada' and ${b.date}::date<=${today} and exists(select from erp.accounting_periods where period @> ${b.date}::date and status='abierto' for share) for update of p,b returning id,status,amount,currency,vendor_bill_id`,
          "Verifica autorización, cuenta, fecha y período abierto. El autorizador no registra el egreso.",
        );
        await this.rows(
          sql`update erp.vendor_bills set paid=paid+${payment.amount},status=case when paid+${payment.amount}=subtotal+tax then 'pagada' else status end where id=${payment.vendor_bill_id}`,
        );
        await this.ledger.entry(user, "pago_proveedor", payment);
        return this.one(
          sql`update erp.payment_orders set status='ejecutada',payment_id=${payment.id} where id=${id} returning id,status`,
        );
      }
      case "budget":
        return this.one(
          sql`insert into erp.budgets(organization_id,cost_center_id,account_id,currency,period,amount,created_by)
select core.current_org(),c.id,a.id,${b.currency},daterange(${b.from},${b.until},'[]'),${b.amount},${user} from erp.cost_centers c join erp.accounts a on a.id=${b.accountId} and a.kind='gasto' and a.active and a.accepts_entries where c.id=${b.centerId} returning id,'borrador' status`,
          "Selecciona centro y cuenta de gasto activos.",
        );
      case "approveBudget":
        return this.one(
          sql`update erp.budgets set approved_by=${user} where id=${id} and approved_by is null and created_by<>${user} returning id,'aprobado' status`,
          "Otra persona debe aprobar el presupuesto pendiente.",
        );
    }
  }
}
