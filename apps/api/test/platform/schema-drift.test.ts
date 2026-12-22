import * as customsEngine from "../../src/platform/db/tables/customs-engine.js";
import * as customsOperations from "../../src/platform/db/tables/customs-operations.js";
import * as records from "../../src/platform/db/tables/erp-records.js";
import * as procurement from "../../src/platform/db/tables/procurement.js";
import * as lms from "../../src/platform/db/tables/lms.js";
import * as transfers from "../../src/platform/db/tables/transfers.js";
import * as gate from "../../src/platform/db/tables/gate.js";
import * as yard from "../../src/platform/db/tables/yard.js";
import * as tos from "../../src/platform/db/tables/tos.js";
import * as erp from "../../src/platform/db/tables/erp.js";
import * as release from "../../src/platform/db/tables/release.js";
import * as fiscal from "../../src/platform/db/tables/fiscal.js";
import * as customs from "../../src/platform/db/tables/customs.js";
import { Client } from "pg";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import * as core from "../../src/platform/db/tables/core.js";
import * as docs from "../../src/platform/db/tables/docs.js";
import * as ops from "../../src/platform/db/tables/ops.js";
import * as market from "../../src/platform/db/tables/market.js";
import * as purchases from "../../src/platform/db/tables/purchases.js";
import * as deposit from "../../src/platform/db/tables/deposit.js";
import * as reception from "../../src/platform/db/tables/reception.js";
import * as custodyOperations from "../../src/platform/db/tables/custody-operations.js";
import { createTestDatabase } from "../setup/database.js";

it("mantiene los esquemas tipados sincronizados con las migraciones y carga los tipos documentales", async () => {
  const fixture = await createTestDatabase();
  const admin = new Client({ connectionString: fixture.adminUrl });
  await admin.connect();
  try {
    const data = await admin.query<{
      table_schema: string;
      table_name: string;
      column_name: string;
    }>(`
      select c.table_schema,c.table_name,c.column_name
      from information_schema.columns c join information_schema.tables t using(table_schema,table_name)
      where c.table_schema in ('core','docs','ops','market','agd','wms','customs','fiscal','erp','tos','lms') and t.table_type='BASE TABLE'
    `);
    const expected = [
      core,
      docs,
      ops,
      market,
      purchases,
      deposit,
      reception,
      custodyOperations,
      customs,
      records,
      erp,
      tos,
      yard,
      gate,
      transfers,
      lms,
      procurement,
      release,
      fiscal,
      customsOperations,
      customsEngine,
    ]
      .flatMap((schema) => Object.values(schema) as PgTable[])
      .flatMap((table) => {
        const config = getTableConfig(table);
        return config.columns.map((column) =>
          [config.schema, config.name, column.name].join("."),
        );
      })
      .sort();
    expect(
      data.rows
        .map((row) =>
          [row.table_schema, row.table_name, row.column_name].join("."),
        )
        .sort(),
    ).toEqual(expected);
    const { rows } = await admin.query(
      "select count(*) filter(where code<>'AGD-AGD-DOC-JUR-001')::int as count,count(*)::int as total from docs.document_types",
    );
    expect(rows[0].count).toBe(144);
    expect(rows[0].total).toBe(145);
  } finally {
    await admin.end();
    await fixture.close();
  }
});
