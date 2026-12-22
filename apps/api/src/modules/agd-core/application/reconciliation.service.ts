import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { reconciliation } from "@repo/contracts/agd/followup";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { isoTime } from "../../wms/index.js";
import { caracasDay, requireAgd } from "./site.service.js";

export const custodyReconciliationJob = "agd.reconcile-custody";
export const custodyReconciliationTime = "01:00";

@Injectable()
export class ReconciliationService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  latest(ctx: SessionContext) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select s.id as "siteId",r.name as recinto,result.local_day::text as "localDay",
          ${isoTime(sql`result.created_at`)} as "checkedAt",result.checked_lots as "checkedLots",
          result.differences,incident.code as "incidentCode"
        from agd.agd_sites s join core.recintos r on r.id=s.recinto_id
        join lateral (
          select a.* from agd.custody_reconciliations a where a.site_id=s.id
          order by a.local_day desc limit 1
        ) result on true
        left join ops.incident_reports incident on incident.id=result.incident_id
        where s.organization_id=${org} and r.id=coalesce(${ctx.recintoId ?? null}::uuid,r.id)
        order by r.name,s.id
      `);
      return rows.map((row) => reconciliation.parse(row));
    });
  }

  // JobRunner already owns the transaction and switched to worker mode.
  async runNightly() {
    const companies = await this.db.tx().execute<{ id: string }>(sql`
      select id from core.organizations where kind='agd' order by id
    `);
    for (const company of companies.rows) {
      await this.db.withOrganization(company.id, "trabajo_programado", () =>
        this.checkOrganization(company.id),
      );
    }
  }

  private async checkOrganization(org: string) {
    const tx = this.db.tx();
    // Compare both balances in one statement so a concurrent reception can never be half visible.
    const saved = await tx.execute<{
      id: string;
      differences: number;
      recinto: string;
      day: string;
    }>(sql`
      with balances as (
        select s.id as site_id,lot.id,lot.code as lot,m.uom_code as uom,
          custody.code as custody,coalesce(stock.quantity,0) as wms,
          (custody.received_qty+custody.adjusted_qty-custody.released_qty) as agd
        from wms.lots lot
        join wms.items m on m.id=lot.item_id
        join wms.receipt_lines line on line.id=lot.receipt_line_id
        join wms.receipts receipt on receipt.id=line.receipt_id
        join wms.warehouses warehouse on warehouse.id=receipt.warehouse_id
        join agd.agd_sites s on s.recinto_id=warehouse.recinto_id and s.organization_id=lot.organization_id
        left join agd.custody_records custody on custody.lot_id=lot.id and custody.organization_id=lot.organization_id
        left join lateral (
          select sum(h.quantity) as quantity from wms.handling_units h where h.lot_id=lot.id and h.organization_id=lot.organization_id
        ) stock on true
        where lot.organization_id=${org}
      ), totals as (
        select site_id,count(*)::int as checked,
          jsonb_agg(jsonb_build_object('lot',lot,'custody',custody,'uom',uom,'wms',wms::text,'agd',agd::text) order by id)
            filter(where wms is distinct from agd) as differences
        from balances group by site_id
      ), inserted as (
        insert into agd.custody_reconciliations (organization_id,site_id,local_day,checked_lots,differences)
        select ${org},s.id,${caracasDay},coalesce(t.checked,0),coalesce(t.differences,'[]'::jsonb)
        from agd.agd_sites s left join totals t on t.site_id=s.id where s.organization_id=${org}
        on conflict (site_id,local_day) do nothing
        returning id,site_id,local_day,jsonb_array_length(differences) as differences
      )
      select i.id,i.differences,i.local_day::text as day,r.name as recinto from inserted i
      join agd.agd_sites s on s.id=i.site_id join core.recintos r on r.id=s.recinto_id
    `);
    for (const result of saved.rows) {
      if (result.differences > 0) {
        const incident = await tx.execute<{ id: string }>(sql`
          insert into ops.incident_reports(organization_id,code,kind,severity,summary,dedupe_key)
          values(${org},${"CONC-" + result.id},'datos','alta',
            ${`Conciliación WMS y custodia del ${result.day}. ${result.differences} lotes con diferencias en ${result.recinto}.`},
            ${"custody-reconciliation:" + result.id}) returning id
        `);
        await tx.execute(sql`
          update agd.custody_reconciliations set incident_id=${incident.rows[0]!.id},updated_at=clock_timestamp()
          where id=${result.id}
        `);
      }
      await this.audit.record(
        { mode: "tenant", orgId: org, traceId: result.id },
        {
          action: "agd.custody.reconciled",
          entityType: "custody_reconciliation",
          entityId: result.id,
          result: "ok",
        },
      );
    }
  }
}
