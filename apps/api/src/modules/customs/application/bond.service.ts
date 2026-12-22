import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import type { withdrawalInput } from "@repo/contracts/customs/regimes";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { DeclarationService } from "./declaration.service.js";
import { OperationsService } from "./operations.service.js";

@Injectable()
export class BondService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
    private readonly declarations: DeclarationService,
  ) {}
  // Prepara la DUA de salida (ex-warehouse) con el valor y el peso proporcionales de la entrada.
  // La última salida se lleva el resto exacto, para que los redondeos no dejen saldo.
  withdraw(
    ctx: SessionContext,
    id: string,
    b: z.output<typeof withdrawalInput>,
  ) {
    return this.operations.change(
      ctx,
      id,
      b.procedure === "nacionalizacion"
        ? "Borrador de nacionalización"
        : "Borrador de reexportación",
      async () => {
        const tx = this.db.tx();
        await tx.execute(
          sql`update customs.declarations d set status='reemplazado' from customs.bonded_accounts a where a.id=${id} and d.bl_id=a.bl_id and d.ex_warehouse and d.status='borrador'`,
        );
        const wanted = sql`(select (x->>'line')::int line,sum((x->>'quantity')::numeric) quantity from jsonb_array_elements(${JSON.stringify(b.lines)}::jsonb) x group by 1)`;
        const share = (left: string, total: string, digits: number) =>
          sql`case when w.quantity=s.available then s.${sql.identifier(left)} else round(s.${sql.identifier(total)}*w.quantity/s.quantity,${sql.raw(String(digits))}) end`;
        const { rows: lines } = await tx.execute(
          sql`select s.line_no as line,s.description,w.quantity::text,s.uom_code as uom,s.tariff_code as tariff,(${share("weight_left", "weight_kg", 4)})::text as weight,(${share("fob_left", "fob", 2)})::text as fob,
(${share("freight_left", "freight", 2)})::text as freight,(${share("insurance_left", "insurance", 2)})::text as insurance from ${wanted} w join customs.bonded_line_balances s on s.account_id=${id} and s.line_no=w.line where w.quantity>0 and w.quantity<=s.available order by s.line_no`,
        );
        if (lines.length !== new Set(b.lines.map((x) => x.line)).size)
          throw new AppError(
            422,
            "INVALID_STATE",
            "La cantidad supera el saldo de la cuenta suspensiva.",
          );
        const drawn = sql`jsonb_to_recordset(${JSON.stringify(lines)}::jsonb) as l(line int,description text,quantity numeric,uom text,tariff text,weight numeric,fob numeric,freight numeric,insurance numeric)`;
        const item = await this.customs.save(
          ctx,
          "declaration.withdrawal",
          sql`insert into customs.declarations(organization_id,counterparty_org_id,case_id,bl_id,kind,procedure,previous_id,version_no,office_code,transport_mode,arrival_on,packages,gross_weight_kg,consignee_tax_id,incoterm,valuation_method,valuation_note,invoice_number,origin_country,provenance_country,currency,fob,freight,insurance,prepared_by)
select e.organization_id,e.counterparty_org_id,e.case_id,e.bl_id,'DUA',${b.procedure},e.id,(select max(version_no)+1 from customs.declarations where bl_id=e.bl_id and kind='DUA'),e.office_code,e.transport_mode,(now() at time zone 'America/Caracas')::date,
${b.packages},t.weight,e.consignee_tax_id,e.incoterm,e.valuation_method,e.valuation_note,e.invoice_number,e.origin_country,e.provenance_country,e.currency,t.fob,t.freight,t.insurance,${ctx.userId}
from customs.bonded_accounts a join customs.declarations e on e.id=a.entry_id cross join (select sum(weight) weight,sum(fob) fob,sum(freight) freight,sum(insurance) insurance from ${drawn}) t where a.id=${id} returning id`,
        );
        await tx.execute(sql`insert into customs.declaration_lines(organization_id,counterparty_org_id,case_id,declaration_id,line_no,source_line,description,quantity,uom_code,weight_kg,tariff_code,fob,freight,insurance)
select d.organization_id,d.counterparty_org_id,d.case_id,d.id,row_number() over(order by l.line),l.line,l.description,l.quantity,l.uom,l.weight,l.tariff,l.fob,l.freight,l.insurance from customs.declarations d cross join ${drawn} where d.id=${item.id}`);
        await this.declarations.permits(item.id);
        return item;
      },
      false,
      "account",
    );
  }
}
