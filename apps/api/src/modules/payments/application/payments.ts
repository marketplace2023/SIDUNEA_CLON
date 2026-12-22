import { sql } from "drizzle-orm";
import { AppError } from "../../../platform/http/app-error.js";
import type { PaymentCommand } from "../../erp-core/index.js";
type Saved = { id: string; status: string };
type WithMoney = Saved & { currency: string; amount: string };
function fail(detail: string, code = "INVALID_STATE"): never {
  throw new AppError(422, code, detail);
}
// El ERP proporciona la contabilización para usar la misma transacción que la aplicación del cobro.
export const paymentCommand: PaymentCommand = async (ctx, org, user, cmd) => {
  const today = sql`(clock_timestamp() at time zone 'America/Caracas')::date`;
  const { id } = cmd;
  const { kind, body: b } = cmd;
  switch (kind) {
    case "payment": {
      const inv = await ctx.queries.one<{ owner: string; buyer: string }>(
        sql`select organization_id as owner,counterparty_org_id buyer from erp.invoices where id=${b.invoiceId} and ${org} in(organization_id,counterparty_org_id)`,
      );
      const doc = await ctx.document(b.versionId, [
        "AGD-LEV-MKT-011",
        "AGD-ERP-DOC-INF-008",
        "AGD-SEN-DOC-INF-008",
      ]);
      const r = await ctx.db.withOrganization(
        inv.owner,
        "facturacion",
        async () => {
          await ctx.queries.one(
            sql`select id from erp.invoices where id=${b.invoiceId} for update`,
          );
          const [old] = await ctx.queries.rows<Saved & { same: boolean }>(
            sql`select id,status,(registered_by=${user} and invoice_id=${b.invoiceId} and amount=${b.amount} and version_id=${b.versionId} and currency=${b.currency} and payer_bank=${b.bank} and reference=${b.reference} and paid_on=${b.date}) same from erp.payments where organization_id=core.current_org() and request_id=${b.requestId}`,
          );
          if (old) {
            if (!old.same) throw new AppError(409, "IDEMPOTENCY_CONFLICT");
            return { ...old, replay: true };
          }
          if (
            (
              await ctx.queries.rows(
                sql`select id from erp.payments where organization_id=core.current_org() and direction='cobro' and lower(payer_bank)=lower(${b.bank}) and lower(reference)=lower(${b.reference}) and status<>'rechazado'`,
              )
            ).length
          )
            throw new AppError(
              409,
              "DUPLICATE_REFERENCE",
              "La referencia ya está registrada para ese banco.",
            );
          const p = await ctx.queries.one(
            sql`insert into erp.payments(organization_id,counterparty_org_id,code,invoice_id,request_id,payer_bank,reference,currency,amount,paid_on,document_id,version_id,registered_by)
select organization_id,counterparty_org_id,'COB-'||uuidv7(),id,${b.requestId},${b.bank},${b.reference},currency,${b.amount},${b.date},${doc},${b.versionId},${user}
from erp.invoices where id=${b.invoiceId} and kind<>'nota_credito' and status in ('emitida','parcial') and currency=${b.currency} and total-paid-credited>=${b.amount}::numeric and ${b.date}::date<=${today} returning id,status`,
            "Comprueba la moneda, la fecha y el saldo de la factura.",
          );
          return { ...p, replay: false };
        },
      );
      if (!r.replay)
        await ctx.share(doc, org === inv.owner ? inv.buyer : inv.owner, r.id);
      return r;
    }
    case "review": {
      const p = await ctx.queries.one<
        WithMoney & {
          invoice_id: string;
          buyer: string;
          version_id: string;
          registered_by: string;
        }
      >(
        sql`select id,invoice_id,currency,amount,version_id,counterparty_org_id buyer,registered_by from erp.payments where organization_id=${org} and id=${id} and status='en_verificacion' for update`,
      );
      if (user === p.registered_by)
        fail("Otra persona debe verificar el pago.", "SAME_PERSON");
      if (b.approve) {
        await ctx.queries.one(
          sql`select id from docs.release_versions where id=${p.version_id}`,
          "Comprobante no vigente.",
        );
        await ctx.queries.one(
          sql`update erp.invoices set paid=paid+${p.amount}::numeric,status=case when paid+credited+${p.amount}::numeric=total then 'pagada' else 'parcial' end where id=${p.invoice_id} and currency=${p.currency} and status in ('emitida','parcial') and total-paid-credited>=${p.amount}::numeric returning id`,
          "El saldo cambió. Revisa el pago.",
        );
        await ctx.queries.rows(
          sql`insert into erp.payment_allocations(organization_id,counterparty_org_id,invoice_id,payment_id,amount,allocated_by) values(${org},${p.buyer},${p.invoice_id},${id},${p.amount},${user})`,
        );
        await ctx.entry(user, "cobro", p);
        await ctx.emit(org, "erp.payment.approved", id);
      }
      return ctx.queries.one(
        sql`update erp.payments set status=${b.approve ? "aprobado" : "rechazado"},reviewed_by=${user},allocated=case when ${b.approve} then amount else 0 end,rejection_reason=${b.reason ?? null} where id=${id} returning id,status`,
      );
    }
    case "statement": {
      await ctx.queries.rows(
        sql`select id from erp.accounting_periods where status='abierto' order by id for share`,
      );
      const doc = await ctx.document(b.versionId);
      const items = await ctx.queries
        .rows(sql`insert into erp.bank_statement_lines(organization_id,bank_account_id,document_id,line_no,booked_on,reference,description,amount,created_by)
select ${org},a.id,${doc},l.n,l.day,l.ref,l.description,l.amount,${user} from erp.bank_accounts a cross join jsonb_to_recordset(${JSON.stringify(b.lines.map((l, i) => ({ n: i + 1, day: l.date, ref: l.reference, amount: l.amount, description: l.description })))}::jsonb) as l(n int,day date,ref text,amount numeric,description text)
join erp.accounting_periods p on p.period @> l.day and p.status='abierto' where a.id=${b.bankId} and a.active returning id`);
      if (items.length !== b.lines.length)
        fail("Comprueba la cuenta y los períodos de todas las líneas.");
      return { id: items[0]!.id, status: "importado" };
    }
    case "reconcile": {
      const r = await ctx.queries.one(
        sql`insert into erp.reconciliation_lines(organization_id,statement_line_id,payment_id,amount,difference,difference_reason,reconciled_by)
select ${org},l.id,p.id,l.amount,l.amount-p.amount,${b.reason ?? null},${user} from erp.bank_statement_lines l join erp.bank_accounts a on a.id=l.bank_account_id join erp.payments p on p.currency=a.currency and p.organization_id=${org} and p.direction='cobro' and p.status='aprobado'
where p.id=${b.paymentId} and l.id=${b.lineId} and ((p.amount=l.amount and lower(p.reference)=lower(l.reference)) or ${b.reason ?? null}::text is not null) returning id,'conciliado' status`,
        "Una diferencia de importe o referencia requiere motivo y la moneda debe coincidir.",
      );
      await ctx.queries.rows(
        sql`update erp.payments set bank_account_id=(select bank_account_id from erp.bank_statement_lines where id=${b.lineId}) where id=${b.paymentId}`,
      );
      return r;
    }
  }
};
