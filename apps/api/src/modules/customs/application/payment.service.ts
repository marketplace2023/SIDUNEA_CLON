import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type { officialNumber } from "@repo/contracts/customs/operations";
import * as schema from "@repo/contracts/customs/payments";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { paymentRecord } from "./declaration-records.js";
import { OperationsService } from "./operations.service.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  list(ctx: SessionContext) {
    return this.db.run(ctx, async () =>
      schema.bulletinList.parse({
        bulletins: await this
          .rows(sql`select l.id,l.number,l.kind,l.currency,l.total::text,l.created_at::text as "issuedAt",c.code as "case",c.id as "caseId",d.registry_number as declaration,b.number as bill,
${paymentRecord(ctx.userId)} as payment
from fiscal.liquidation_bulletins l join customs.customs_cases c on c.id=l.case_id join customs.declarations d on d.id=l.declaration_id join customs.bills_of_lading b on b.id=d.bl_id
where ${ctx.recintoId ?? null}::uuid is null or c.recinto_id=${ctx.recintoId ?? null} order by l.id desc`),
      }),
    );
  }
  // El agente paga en el banco receptor y transcribe el código de seguridad impreso en el boletín (art. 72).
  record(ctx: SessionContext, id: string, b: Input<"paymentInput">) {
    return this.operations.change(
      ctx,
      id,
      "Pago del boletín registrado",
      async (c) => {
        const doc = await this.operations.document(ctx, b.versionId, c);
        if (!schema.receiptTypes.some((type) => type === doc.type))
          invalid(
            "Adjunta el comprobante bancario: " +
              schema.receiptTypes.join(" o ") +
              ".",
          );
        const [bill] = await this
          .rows(sql`select l.currency,core.rate_on(${b.currency},l.currency,${b.paidOn}::date)::text as rate,
${b.paidOn}::date between (l.created_at at time zone 'America/Caracas')::date and (now() at time zone 'America/Caracas')::date as dated,
exists(select from core.currencies where code=${b.currency}) as known,
exists(select from customs.duty_payments p where p.bulletin_id=l.id and p.status<>'rechazado') as paid,
exists(select from customs.duty_payments p where p.organization_id=l.organization_id and p.bank=${b.bank} and p.security_code=${b.securityCode} and p.status<>'rechazado') as repeated
from fiscal.liquidation_bulletins l where l.id=${id}`);
        if (bill?.paid) invalid("Este boletín ya tiene un pago registrado.");
        if (bill?.repeated)
          invalid("Ese código de seguridad ya se usó en otro boletín.");
        if (!bill?.known) invalid("Esa moneda no está registrada.");
        if (!bill.dated)
          invalid(
            "La fecha de pago debe estar entre la emisión del boletín y hoy.",
          );
        if (!bill.rate)
          invalid(
            `Falta una tasa de cambio aprobada entre ${b.currency} y ${String(bill.currency)}.`,
          );
        const saved = await this.customs.save(
          ctx,
          "payment.recorded",
          sql`insert into customs.duty_payments(organization_id,counterparty_org_id,case_id,bulletin_id,bank,operation,security_code,paid_on,amount,currency,exchange_rate,equivalent,official_number,document_id,version_id,recorded_by)
select organization_id,counterparty_org_id,case_id,id,${b.bank},${b.operation},${b.securityCode},${b.paidOn},${b.amount},${b.currency},${bill.rate}::numeric,round(${b.amount}::numeric*${bill.rate}::numeric,2),${b.officialNumber ?? null},${doc.id},${b.versionId},${ctx.userId}
from fiscal.liquidation_bulletins where id=${id} returning id`,
        );
        await this.operations.emit(c.owner, c.id, "payment.recorded");
        const [shared] = await this.rows(
          sql`select core.payment_shared(${saved.id}) as yes`,
        );
        if (shared?.yes)
          await this.operations.emit(c.owner, c.id, "payment.shared");
        return saved;
      },
      false,
      "bulletin",
    );
  }
  // Conciliación con CODA. Confirmar habilita el estado «pagado»; un pago confirmado se puede rechazar si el banco lo reversa.
  decide(ctx: SessionContext, id: string, b: Input<"paymentDecision">) {
    return this.operations.change(
      ctx,
      id,
      b.confirm ? "Pago confirmado" : "Pago rechazado",
      async (c) => {
        const [item] = await this.rows(
          sql`select p.status,p.recorded_by=${ctx.userId} as mine,p.equivalent<>l.total as differs from customs.duty_payments p join fiscal.liquidation_bulletins l on l.id=p.bulletin_id where p.id=${id} for update of p`,
        );
        if (item?.mine) invalid("Otra persona debe confirmar este pago.");
        if (
          item?.status === "rechazado" ||
          (b.confirm && item?.status !== "por_confirmar")
        )
          invalid("Este pago ya fue decidido.");
        if (b.confirm && item?.differs && !b.note)
          invalid(
            "Lo pagado no coincide con el boletín interno. Explica la diferencia para confirmarlo.",
          );
        const saved = await this.customs.save(
          ctx,
          b.confirm ? "payment.confirmed" : "payment.rejected",
          sql`update customs.duty_payments set status=${b.confirm ? "confirmado" : "rechazado"},reviewed_by=${ctx.userId},reviewed_at=now(),review_note=${b.note ?? null},updated_at=now() where id=${id} returning id`,
        );
        await this.operations.emit(c.owner, c.id, "payment.reviewed");
        return saved;
      },
      true,
      "payment",
    );
  }
  // Anota el pase emitido fuera. No sustituye al interno.
  official(
    ctx: SessionContext,
    id: string,
    b: z.output<typeof officialNumber>,
  ) {
    return this.operations.change(
      ctx,
      id,
      "Pase de salida oficial anotado",
      async () => {
        const doc = await this.operations.document(ctx, b.versionId);
        return this.customs.save(
          ctx,
          "exit_pass.official",
          sql`update customs.exit_passes set official_number=${b.number},official_document_id=${doc.id},updated_at=now() where id=${id} and official_number is null returning id`,
        );
      },
      true,
      "exitPass",
    );
  }
}
