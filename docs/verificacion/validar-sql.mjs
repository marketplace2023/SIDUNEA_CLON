// Ejecuta en orden todos los bloques SQL de los diseños y comprueba sus garantías con datos de GOB-DEMO-001.
// Es una prueba del diseño, no código de producción. Borra y vuelve a crear la base "agd_diseno" y los roles agd_*.
// Úsalo solo contra un PostgreSQL 18 desechable. Instrucciones en README.md.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { randomUUID as uid, createHash } from "node:crypto";
const pg = createRequire(path.join(process.cwd(), "package.json"))("pg"); // pg se instala en la carpeta desde la que se ejecuta
const docs = path.resolve(import.meta.dirname, "..");
pg.types.setTypeParser(1700, (v) => v);
const cfg = {
  host: process.env.PGHOST ?? "127.0.0.1",
  port: Number(process.env.PGPORT ?? 5432),
  user: "postgres",
  password: process.env.PGPASSWORD,
  max: 10,
};
const adm = new pg.Client({ ...cfg, database: "postgres" });
await adm.connect();
await adm.query("drop database if exists agd_diseno with (force)");
for (const r of [
  "agd_api",
  "agd_worker",
  "agd_owner",
  "agd_app",
  "agd_security",
])
  await adm.query(`drop role if exists ${r}`);
let rolesDone = false;
const pool = new pg.Pool({ ...cfg, database: "agd_diseno" });
const owner = new pg.Pool({
  ...cfg,
  user: "agd_owner",
  database: "agd_diseno",
  max: 1,
});
const files = [
  path.join(docs, "01-arquitectura-y-convenciones.md"),
  ...fs
    .readdirSync(path.join(docs, "dominios"))
    .sort()
    .map((f) => path.join(docs, "dominios", f)),
];
// ORDEN=B comprueba la opción B de D1: el marketplace (E2) llega después de depósito y liberación (E3 y E4)
if (process.env.ORDEN === "B") files.splice(8, 0, ...files.splice(3, 1)); // 03-marketplace pasa detrás de 08-liberacion
const cross = [];
for (const f of files) {
  const blocks = [
    ...fs.readFileSync(f, "utf8").matchAll(/```sql\n([\s\S]*?)```/g),
  ].map((m) => m[1]);
  for (const b of blocks) {
    if (b.startsWith("-- claves cruzadas")) {
      cross.push(b);
      continue;
    }
    if (b.includes("infra/postgres/01-roles.sql")) {
      await adm.query(b);
      await adm.query(b);
      await adm.query("create database agd_diseno owner agd_owner");
      rolesDone = true;
      continue;
    }
    try {
      await owner.query(b);
    } catch (e) {
      const at = e.position
        ? b.slice(Math.max(0, e.position - 120), +e.position + 80)
        : "";
      console.log(
        "SQL FALLA",
        path.basename(f),
        e.message,
        e.where ?? "",
        "\n",
        at,
      );
      process.exit(1);
    }
  }
}
for (const b of cross) await owner.query(b);
const one = async (q, p) => (await pool.query(q, p)).rows[0];
const tot = await one(
  `select count(*)::int n from pg_tables where schemaname in ('core','market','agd','tos','wms','customs','fiscal','lms','erp','docs','ops')`,
);
const per = await pool.query(
  `select schemaname s, count(*)::int n from pg_tables where schemaname in ('core','market','agd','tos','wms','customs','fiscal','lms','erp','docs','ops') group by 1 order by 1`,
);
console.log("tablas", tot.n, per.rows.map((r) => `${r.s}:${r.n}`).join(" "));
const norls = await pool.query(
  `select n.nspname||'.'||c.relname t from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and n.nspname in ('core','market','agd','tos','wms','customs','fiscal','lms','erp','docs','ops') and not (c.relrowsecurity and c.relforcerowsecurity)`,
);
console.log("sin RLS:", norls.rows.map((r) => r.t).join(", ") || "ninguna");

let ok = 0,
  bad = 0;
const check = (n, c, x = "") => {
  c ? ok++ : bad++;
  console.log(c ? "  ok " : "  MAL", n, x);
};
async function tx(ctx, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role agd_app");
    await setCtx(c, ctx);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
const setCtx = (c, { org = "", user = "", mode = "tenant" }) =>
  c.query(
    "select set_config('app.org_id',$1,true), set_config('app.user_id',$2,true), set_config('app.mode',$3,true)",
    [org, user, mode],
  );
const fails = async (n, fn, re) => {
  try {
    await fn();
    check(n, false, "no falló");
  } catch (e) {
    check(n, re.test(e.message), e.message.slice(0, 110));
  }
};
const ins = async (c, t, o) => {
  const k = Object.keys(o);
  const id = o.id ?? (o.id = uid());
  const kk = Object.keys(o);
  await c.query(
    `insert into ${t} (${kk.join(",")}) values (${kk.map((_, i) => "$" + (i + 1)).join(",")})`,
    kk.map((x) => o[x]),
  );
  return id;
};

// --- semilla (como superusuario)
const org = {},
  u = {};
let n = 1;
for (const [k, kind] of [
  ["agd", "agd"],
  ["ter", "terminal"],
  ["tra", "transportista"],
  ["cli", "cliente"],
  ["otro", "cliente"],
  ["agente", "agente_aduanal"],
])
  org[k] = await ins(pool, "core.organizations", {
    legal_name: k,
    trade_name: k,
    tax_id: `J-1234567${n++}-1`,
    kind,
    status: "verificada",
  });
for (const k of [
  "comprador",
  "operario",
  "supervisor",
  "juridico",
  "despacho",
  "agente",
  "contador",
  "tesorero",
])
  u[k] = await ins(pool, "core.users", {
    login: k,
    full_name: k,
    password_hash: "x",
    status: "activo",
  });
await pool.query(
  `insert into core.uom values ('PAL','Pallet','unidad',1),('KG','Kilogramo','peso',1); insert into core.currencies values ('UM','Unidad monetaria',2)`,
);
await pool.query(
  `insert into docs.document_types(code,engine,name) values ('BL','SID','BL'),('SAN','SID','Sanitario'),('PAGO','ERP','Comprobante')`,
);
const rec = await ins(pool, "core.recintos", {
  organization_id: org.agd,
  code: "PC",
  name: "Puerto Cabello",
  address: "x",
  kind: "almacen",
});
const A = { org: org.agd, user: u.supervisor },
  C = { org: org.cli, user: u.comprador };
const mkdoc = async (c, type, o, cp, by) => {
  const d = await ins(c, "docs.documents", {
    code: "D" + n++,
    type_code: type,
    title: type,
    organization_id: o,
    counterparty_org_id: cp,
  });
  const v = await ins(c, "docs.document_versions", {
    document_id: d,
    version_no: 1,
    sha256: createHash("sha256").update(String(n)).digest("hex"),
    mime_type: "application/pdf",
    size_bytes: 10,
    storage_ref: "x",
    original_name: "x.pdf",
    status: "en_revision",
    uploaded_by: by,
    organization_id: o,
    counterparty_org_id: cp,
  });
  return { d, v };
};

console.log("E1 identidad y documentos");
const doc = await tx(A, (c) => mkdoc(c, "BL", org.agd, org.cli, u.operario));
check(
  "el cliente ve su documento",
  (
    await tx(C, (c) =>
      c.query("select 1 from docs.documents where id=$1", [doc.d]),
    )
  ).rowCount === 1,
);
check(
  "Q02 otra empresa no lo ve",
  (
    await tx({ org: org.otro }, (c) =>
      c.query("select 1 from docs.documents where id=$1", [doc.d]),
    )
  ).rowCount === 0,
);
check(
  "sin contexto no se ve nada",
  (await tx({ mode: "public" }, (c) => c.query("select 1 from docs.documents")))
    .rowCount === 0,
);
check(
  "soporte no entra a tablas bilaterales",
  (
    await tx({ mode: "platform" }, (c) =>
      c.query("select 1 from docs.documents"),
    )
  ).rowCount === 0,
);
await fails(
  "otra empresa no inserta en nombre del AGD",
  () =>
    tx({ org: org.otro }, (c) => mkdoc(c, "BL", org.agd, org.cli, u.operario)),
  /row-level security/,
);
await fails(
  "autoaprobación de evidencia",
  () =>
    tx(A, (c) =>
      ins(c, "docs.evidence_reviews", {
        document_version_id: doc.v,
        document_id: doc.d,
        reviewer_id: u.operario,
        uploaded_by: u.operario,
        result: "aprobado",
        organization_id: org.agd,
      }),
    ),
  /check constraint/,
);
await tx(A, (c) =>
  ins(c, "core.access_grants", {
    organization_id: org.agd,
    grantee_org_id: org.agente,
    resource_type: "document",
    resource_id: doc.d,
    scope: "read",
    reason: "mandato",
    source_type: "mandato",
    valid_until: new Date(Date.now() + 1e7),
  }),
);
const Ag = { org: org.agente, user: u.agente };
check(
  "concesión vigente permite leer",
  (
    await tx(Ag, (c) =>
      c.query("select 1 from docs.documents where id=$1", [doc.d]),
    )
  ).rowCount === 1,
);
check(
  "concesión de lectura no permite escribir",
  (
    await tx(Ag, (c) =>
      c.query("update docs.documents set title='x' where id=$1", [doc.d]),
    )
  ).rowCount === 0,
);
await tx(A, (c) => c.query("update core.access_grants set revoked_at=now()"));
check(
  "concesión revocada cierra el acceso",
  (await tx(Ag, (c) => c.query("select 1 from docs.documents"))).rowCount === 0,
);
await fails(
  "otra empresa no se autoconcede acceso",
  () =>
    tx({ org: org.otro }, (c) =>
      ins(c, "core.access_grants", {
        organization_id: org.agd,
        grantee_org_id: org.otro,
        resource_type: "document",
        resource_id: doc.d,
        scope: "read",
        reason: "x",
        source_type: "soporte",
        valid_until: new Date(Date.now() + 1e7),
      }),
    ),
  /row-level security/,
);
await tx(A, (c) =>
  ins(c, "ops.audit_events", {
    organization_id: org.agd,
    action: "x",
    entity_type: "x",
    result: "ok",
    access_mode: "tenant",
    trace_id: "t",
  }),
);
await fails(
  "bitácora inalterable (incluso superusuario)",
  () => pool.query("update ops.audit_events set action='y'"),
  /inalterable/,
);

console.log("E2 pedido con tres prestadores");
const order = uid(),
  so = {};
await tx(C, async (c) => {
  await ins(c, "market.orders", {
    id: order,
    organization_id: org.cli,
    code: "OP-000123",
    currency: "UM",
    total: "1207.20",
    confirmed_by: u.comprador,
    confirmed_at: new Date(),
    terms_hash: "0".repeat(64),
  });
  for (const [k, t] of [
    ["agd", "382.20"],
    ["ter", "605.00"],
    ["tra", "220.00"],
  ]) {
    // equivale a withOrganization: la escritura se hace en el contexto del prestador
    await setCtx(c, { org: org[k], user: u.comprador });
    so[k] = await ins(c, "market.seller_orders", {
      order_id: order,
      organization_id: org[k],
      counterparty_org_id: org.cli,
      code: k,
      currency: "UM",
      total: t,
    });
  }
});
const vis = await tx({ org: org.tra }, (c) =>
  c.query("select total from market.seller_orders"),
);
check(
  "cada prestador ve solo su subpedido",
  vis.rowCount === 1 && vis.rows[0].total === "220.00",
);
check(
  "el prestador no ve el pedido principal",
  (await tx({ org: org.tra }, (c) => c.query("select 1 from market.orders")))
    .rowCount === 0,
);

console.log("E3 recepción 98 de 100");
const site = await ins(pool, "agd.agd_sites", {
  recinto_id: rec,
  capacity_units: 500,
  capacity_uom: "PAL",
  organization_id: org.agd,
});
const wh = await ins(pool, "wms.warehouses", {
  recinto_id: rec,
  code: "A1",
  name: "A1",
  organization_id: org.agd,
});
const bil = { organization_id: org.agd, counterparty_org_id: org.cli };
const ct = await tx(A, (c) =>
  ins(c, "agd.deposit_contracts", {
    code: "CT1",
    site_id: site,
    seller_order_id: so.agd,
    goods_description: "carga general",
    declared_value: 1000,
    currency: "UM",
    starts_on: "2026-01-01",
    ends_on: "2026-12-31",
    status: "vigente",
    drafted_by: u.operario,
    approved_by: u.juridico,
    ...bil,
  }),
);
const io = await tx(A, (c) =>
  ins(c, "agd.inbound_orders", {
    code: "IN1",
    contract_id: ct,
    expected_at: new Date(),
    origin: "Terminal",
    status: "en_recepcion",
    ...bil,
  }),
);
const custody = {},
  hus = { A: [], B: [] };
await tx(A, async (c) => {
  const item = await ins(c, "wms.items", {
    sku: "GEN",
    name: "General",
    uom_code: "PAL",
    ...bil,
  });
  const rc = await ins(c, "wms.receipts", {
    code: "R1",
    warehouse_id: wh,
    source_type: "agd.inbound_order",
    source_id: io,
    status: "confirmada",
    ...bil,
  });
  let ln = 1;
  for (const [h, exp, got, dmg] of [
    ["A", 60, 60, 0],
    ["B", 40, 38, 2],
  ]) {
    const il = await ins(c, "agd.inbound_lines", {
      inbound_order_id: io,
      line_no: ln,
      bl_reference: "HBL-" + h,
      description: h,
      uom_code: "PAL",
      expected_qty: exp,
      ...bil,
    });
    const rl = await ins(c, "wms.receipt_lines", {
      receipt_id: rc,
      line_no: ln++,
      source_line_id: il,
      item_id: item,
      expected_qty: exp,
      first_qty: got,
      first_damaged: dmg,
      first_by: u.operario,
      ...bil,
    });
    const lot = await ins(c, "wms.lots", {
      item_id: item,
      code: h,
      receipt_line_id: rl,
      received_at: new Date(),
      ...bil,
    });
    for (let i = 0; i < got; i++) {
      const hu = await ins(c, "wms.handling_units", {
        lpn: `LPN-${h}-${i}`,
        lot_id: lot,
        quantity: 1,
        stock_status: i < dmg ? "cuarentena" : "disponible",
        ...bil,
      });
      await ins(c, "wms.stock_moves", {
        handling_unit_id: hu,
        lot_id: lot,
        kind: "entrada",
        delta: 1,
        to_status: "recepcion",
        source_type: "wms.receipt",
        source_id: rc,
        performed_by: u.operario,
        ...bil,
      });
      hus[h].push(hu);
    }
    custody[h] = await ins(c, "agd.custody_records", {
      code: "CU" + h,
      contract_id: ct,
      inbound_line_id: il,
      lot_id: lot,
      received_qty: got,
      uom_code: "PAL",
      custodian_id: u.supervisor,
      started_at: new Date(),
      ...bil,
    });
    if (got < exp)
      await ins(c, "agd.discrepancies", {
        code: "DI1",
        inbound_line_id: il,
        kind: "faltante",
        expected_qty: exp,
        found_qty: got,
        description: "faltan 2",
        responsible: "por_determinar",
        ...bil,
      });
  }
});
const st = async () =>
  Object.fromEntries(
    (
      await pool.query(
        "select stock_status s, sum(quantity)::int q from wms.handling_units group by 1",
      )
    ).rows.map((r) => [r.s, r.q]),
  );
let s = await st();
check(
  "96 disponibles y 2 en cuarentena",
  s.disponible === 96 && s.cuarentena === 2,
  JSON.stringify(s),
);
await fails(
  "no se edita una cantidad sin movimiento",
  () =>
    tx(A, (c) =>
      c.query("update wms.handling_units set quantity=2 where id=$1", [
        hus.A[0],
      ]),
    ),
  /kardex/,
);
await fails(
  "no hay saldo negativo",
  () =>
    tx(A, (c) =>
      c.query("update wms.handling_units set quantity=-1 where id=$1", [
        hus.A[0],
      ]),
    ),
  /check constraint/,
);
await fails(
  "no se reserva en cuarentena",
  () =>
    tx(A, (c) =>
      c.query("update wms.handling_units set reserved=1 where id=$1", [
        hus.B[0],
      ]),
    ),
  /check constraint/,
);
const reserve = (hu) =>
  tx(A, async (c) => {
    const r = await c.query(
      "select quantity-reserved q from wms.handling_units where id=$1 for update",
      [hu],
    );
    if (+r.rows[0].q < 1) throw new Error("sin saldo");
    await c.query(
      "update wms.handling_units set reserved=reserved+1 where id=$1",
      [hu],
    );
  });
const rs = await Promise.allSettled([reserve(hus.A[0]), reserve(hus.A[0])]);
check(
  "dos reservas simultáneas: una gana",
  rs.filter((r) => r.status === "fulfilled").length === 1,
);
await tx(A, (c) => c.query("update wms.handling_units set reserved=0"));

console.log("E4 aduana y liberación de 60");
const bl = {},
  kase = await tx(A, (c) =>
    ins(c, "customs.customs_cases", {
      code: "EXP-2026-000001",
      recinto_id: rec,
      contract_id: ct,
      status: "aprobado",
      ...bil,
    }),
  );
await tx(A, async (c) => {
  const b = (kind, number, packages, parent_id) =>
    ins(c, "customs.bills_of_lading", {
      case_id: kase,
      kind,
      number,
      version_no: 1,
      parent_id,
      issuer_name: "x",
      issued_on: "2026-01-01",
      port_of_loading: "USMIA",
      port_of_discharge: "VEPBL",
      goods_description: "x",
      packages,
      uom_code: "PAL",
      gross_weight_kg: 10,
      ...bil,
    });
  const m = await b("MBL", "MBL-001", 100, null);
  bl.A = await b("HBL", "HBL-001", 60, m);
  bl.B = await b("HBL", "HBL-002", 40, m);
});
const otro = await tx(A, (c) =>
  ins(c, "customs.customs_cases", {
    code: "EXP-2026-000002",
    recinto_id: rec,
    contract_id: ct,
    status: "observado",
    ...bil,
  }),
);
const dossier = (o) =>
  tx(A, (c) =>
    ins(c, "customs.custody_dossiers", {
      custody_id: custody.A,
      version_no: 1,
      kind: "expediente",
      case_id: kase,
      bl_id: bl.A,
      proposed_by: u.agente,
      reviewed_by: u.juridico,
      status: "vigente",
      ...bil,
      ...o,
    }),
  );
await fails(
  "un BL de otro expediente no sirve de respaldo",
  () => dossier({ case_id: otro }),
  /foreign key/,
);
await fails(
  "quien propone el vínculo no lo aprueba",
  () => dossier({ reviewed_by: u.agente }),
  /check constraint/,
);
await fails(
  "«no sujeta» exige documento",
  () =>
    dossier({
      kind: "no_sujeta",
      case_id: null,
      bl_id: null,
      justification: "nacional",
    }),
  /check constraint/,
);
const conc = await one(
  "select (select packages from customs.bills_of_lading where kind='MBL') m, (select sum(packages) from customs.bills_of_lading where kind='HBL') h",
);
check("MBL 100 = suma de HBL", +conc.m === 100 && +conc.h === 100);
const mkRelease = () =>
  tx(A, async (c) => {
    const r = await ins(c, "agd.release_orders", {
      code: "S" + n++,
      contract_id: ct,
      receiver_name: "x",
      receiver_national_id: "V1",
      requested_by: u.comprador,
      status: "preparada",
      ...bil,
    });
    await ins(c, "agd.release_lines", {
      release_order_id: r,
      custody_id: custody.A,
      quantity: 60,
      uom_code: "PAL",
      ...bil,
    });
    const z = await ins(c, "agd.release_authorizations", {
      release_order_id: r,
      check_round: 1,
      authorized_by: u.juridico,
      requested_by: u.comprador,
      valid_until: new Date(Date.now() + 1e7),
      ...bil,
    });
    return { r, z };
  });
const deliver = ({ r, z }, pause = 0) =>
  tx(A, async (c) => {
    const o = await c.query(
      "select status from agd.release_orders where id=$1 for update",
      [r],
    );
    if (o.rows[0].status !== "preparada")
      throw new Error("estado " + o.rows[0].status);
    const ds = (
      await c.query(
        "select case_id from customs.custody_dossiers where custody_id=$1 and status='vigente'",
        [custody.A],
      )
    ).rows[0];
    if (!ds) throw new Error("sin respaldo aduanero");
    await c.query(
      "select 1 from customs.customs_cases where id=$1 for update",
      [ds.case_id],
    );
    const cu = await c.query(
      "select received_qty-released_qty q from agd.custody_records where id=$1 for update",
      [custody.A],
    );
    if (
      (
        await c.query(
          "select 1 from customs.customs_holds where (case_id=$1 or custody_id=$2) and lifted_at is null",
          [ds.case_id, custody.A],
        )
      ).rowCount
    )
      throw new Error("retención activa");
    if (+cu.rows[0].q < 60) throw new Error("sin saldo de custodia");
    const h = await c.query(
      "select id, lot_id from wms.handling_units where id = any($1) order by id for update",
      [hus.A],
    );
    if (pause) await new Promise((x) => setTimeout(x, pause));
    for (const x of h.rows) {
      await c.query(
        "update wms.handling_units set quantity=0, reserved=0, stock_status='despachado', location_id=null where id=$1",
        [x.id],
      );
      await ins(c, "wms.stock_moves", {
        handling_unit_id: x.id,
        lot_id: x.lot_id,
        kind: "salida",
        delta: -1,
        source_type: "agd.release",
        source_id: r,
        performed_by: u.despacho,
        ...bil,
      });
    }
    await c.query(
      "update agd.custody_records set released_qty=60, status='liberado' where id=$1",
      [custody.A],
    );
    await ins(c, "agd.delivery_acts", {
      code: "E" + r,
      release_order_id: r,
      authorization_id: z,
      final_round: 2,
      delivered_by: u.despacho,
      received_by_name: "x",
      received_by_national_id: "V1",
      delivered_at: new Date(),
      ...bil,
    });
    await c.query(
      "update agd.release_orders set status='entregada' where id=$1",
      [r],
    );
  });
const hold = () =>
  tx(A, async (c) => {
    await c.query(
      "select 1 from customs.customs_cases where id=$1 for update",
      [kase],
    );
    return ins(c, "customs.customs_holds", {
      case_id: kase,
      origin: "interna",
      reason: "x",
      placed_by: u.operario,
      ...bil,
    });
  });
await fails(
  "quien solicita no autoriza",
  () =>
    tx(A, async (c) => {
      const r = await ins(c, "agd.release_orders", {
        code: "Sx",
        contract_id: ct,
        receiver_name: "x",
        receiver_national_id: "V1",
        requested_by: u.comprador,
        ...bil,
      });
      await ins(c, "agd.release_authorizations", {
        release_order_id: r,
        check_round: 1,
        authorized_by: u.comprador,
        requested_by: u.comprador,
        valid_until: new Date(),
        ...bil,
      });
    }),
  /check constraint/,
);
const r1 = await mkRelease();
await fails(
  "sin vínculo aduanero no se entrega",
  () => deliver(r1),
  /respaldo/,
);
await dossier({});
await fails(
  "una custodia tiene un solo vínculo vigente",
  () => dossier({ version_no: 2 }),
  /one_live_dossier/,
);
const hc = await tx(A, async (c) => {
  await c.query("select 1 from agd.custody_records where id=$1 for update", [
    custody.A,
  ]);
  return ins(c, "customs.customs_holds", {
    custody_id: custody.A,
    origin: "juridica",
    reason: "x",
    placed_by: u.operario,
    ...bil,
  });
});
await fails(
  "una retención sobre la custodia impide entregar",
  () => deliver(r1),
  /retención/,
);
await tx(A, (c) =>
  c.query(
    "update customs.customs_holds set lifted_at=now(), lifted_by=$2 where id=$1",
    [hc, u.juridico],
  ),
);
const h1 = await hold();
await fails(
  "una retención activa impide entregar",
  () => deliver(r1),
  /retención/,
);
s = await st();
check("tras el bloqueo no salió nada", s.disponible === 96);
await fails(
  "quien retiene no levanta",
  () =>
    tx(A, (c) =>
      c.query(
        "update customs.customs_holds set lifted_at=now(), lifted_by=placed_by where id=$1",
        [h1],
      ),
    ),
  /check constraint/,
);
await tx(A, (c) =>
  c.query(
    "update customs.customs_holds set lifted_at=now(), lifted_by=$2 where id=$1",
    [h1, u.juridico],
  ),
);
const r2 = await mkRelease();
const t0 = Date.now();
let holdAt = 0,
  delAt = 0;
const race = await Promise.allSettled([
  deliver(r1, 400).then(() => (delAt = Date.now())),
  new Promise((x) => setTimeout(x, 120))
    .then(hold)
    .then(() => (holdAt = Date.now())),
  new Promise((x) => setTimeout(x, 60)).then(() => deliver(r1)),
  new Promise((x) => setTimeout(x, 80)).then(() => deliver(r2)),
]);
check(
  "la entrega termina",
  race[0].status === "fulfilled",
  race[0].reason?.message ?? "",
);
check(
  "la retención simultánea espera a la entrega",
  holdAt >= delAt && holdAt - t0 >= 400,
);
check(
  "la misma orden no se entrega dos veces",
  race[2].status === "rejected",
  race[2].reason?.message,
);
check(
  "otra orden por el mismo saldo se rechaza",
  race[3].status === "rejected",
  race[3].reason?.message,
);
const fin = await one(
  `select (select sum(quantity) from wms.handling_units)::int q, (select sum(quantity) from wms.handling_units where stock_status='cuarentena')::int cu, (select sum(received_qty-released_qty) from agd.custody_records)::int cus, (select sum(expected_qty-found_qty) from agd.discrepancies)::int f, (select -sum(delta) from wms.stock_moves where kind='salida')::int s`,
);
check(
  "60 salidas + 38 en custodia + 2 faltantes = 100",
  fin.s === 60 && fin.q === 38 && fin.cus === 38 && fin.f === 2 && fin.cu === 2,
  JSON.stringify(fin),
);
await fails(
  "kardex inalterable",
  () => pool.query("delete from wms.stock_moves"),
  /inalterable/,
);
await fails(
  "no se certifica sin dictamen",
  () =>
    tx(A, (c) =>
      ins(c, "agd.deposit_certificates", {
        folio: "1",
        custody_id: custody.B,
        quantity: 38,
        declared_value: 1,
        holder_org_id: org.cli,
        status: "emitido",
        prepared_by: u.operario,
        approved_by: u.juridico,
        ...bil,
      }),
    ),
  /check constraint/,
);

console.log("Fiscal: ejemplo de la lámina SID-INF-048");
const R = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const cif = 11000,
  ar = R(cif * 0.1),
  ta = 50,
  iva = R((cif + ar + ta) * 0.16);
check("total 3.094,00", R(ar + ta + iva) === 3094);
const rule = (v, from, to) =>
  ins(pool, "fiscal.tax_rule_versions", {
    organization_id: org.agd,
    code: "SIM",
    version_no: v,
    name: "x",
    concept: "iva",
    base_formula: "cif",
    rate: 0.16,
    legal_source: "didáctico",
    valid_from: from,
    valid_until: to,
    drafted_by: u.contador,
    approved_by: u.juridico,
    status: "vigente",
  });
await rule(1, "2026-01-01", "2027-01-01");
await fails(
  "no hay dos reglas vigentes solapadas",
  () => rule(2, "2026-06-01", null),
  /exclusion/,
);
await rule(2, "2027-01-01", null);
check("la versión siguiente entra al terminar la anterior", true);

console.log("E5 dinero");
const bk = {};
for (const [k, lines] of [
  [
    "agd",
    [
      ["Almacenaje", 98, 3, "0.80"],
      ["Maniobra", 98, null, "1.50"],
    ],
  ],
  ["ter", [["Terminal", 1, null, "605"]]],
  ["tra", [["Transporte", 1, null, "220"]]],
]) {
  bk[k] = await tx({ org: org[k], user: u.contador }, async (c) => {
    const i = await ins(c, "erp.invoices", {
      organization_id: org[k],
      counterparty_org_id: org.cli,
      number: "1",
      seller_order_id: so[k],
      currency: "UM",
      issued_on: "2026-01-31",
      status: "emitida",
      subtotal: 0,
    });
    let l = 1;
    for (const [d, q, days, p] of lines)
      await c.query(
        "insert into erp.invoice_lines(invoice_id,line_no,description,quantity,days,unit_price,amount,organization_id,counterparty_org_id) values ($1,$2,$3,$4::numeric,$5::int,$6::numeric,round($4::numeric*coalesce($5::int,1)*$6::numeric,2),$7,$8)",
        [i, l++, d, q, days, p, org[k], org.cli],
      );
    await c.query(
      "update erp.invoices set subtotal=(select sum(amount) from erp.invoice_lines where invoice_id=$1) where id=$1",
      [i],
    );
    return i;
  });
}
const m = await one(
  "select sum(total) t, sum(round(total*0.05,2)) c, sum(total-round(total*0.05,2)) n from erp.invoices",
);
check(
  "1.207,20 / 60,36 / 1.146,84",
  m.t === "1207.20" && m.c === "60.36" && m.n === "1146.84",
  JSON.stringify(m),
);
const pd = await tx(A, (c) => mkdoc(c, "PAGO", org.agd, org.cli, u.comprador));
const pay = (ref, bank = "Banco X") =>
  tx({ org: org.agd, user: u.comprador }, (c) =>
    ins(c, "erp.payments", {
      organization_id: org.agd,
      counterparty_org_id: org.cli,
      code: "P" + n++,
      payer_bank: bank,
      reference: ref,
      currency: "UM",
      amount: 300,
      paid_on: "2027-01-31",
      document_id: pd.d,
      registered_by: u.comprador,
    }),
  );
const p1 = await pay("TRX-AGD-000567");
await fails(
  "Q08 comprobante repetido",
  () => pay("trx-agd-000567"),
  /payment_reference_uq/,
);
await tx({ org: org.agd, user: u.tesorero }, async (c) => {
  await c.query(
    "update erp.payments set status='aprobado', reviewed_by=$2, allocated=300 where id=$1",
    [p1, u.tesorero],
  );
  await ins(c, "erp.payment_allocations", {
    payment_id: p1,
    invoice_id: bk.agd,
    amount: 300,
    allocated_by: u.tesorero,
    ...bil,
  });
  await c.query(
    "update erp.invoices set paid=300, status='parcial' where id=$1",
    [bk.agd],
  );
});
check(
  "saldo 82,20",
  (await one("select total-paid s from erp.invoices where id=$1", [bk.agd]))
    .s === "82.20",
);
const per2 = await ins(pool, "erp.accounting_periods", {
  organization_id: org.agd,
  period: "[2026-01-01,2026-02-01)",
});
const ac = [];
for (const [code, kind] of [
  ["1101", "activo"],
  ["4101", "ingreso"],
])
  ac.push(
    await ins(pool, "erp.accounts", {
      organization_id: org.agd,
      code,
      name: code,
      kind,
    }),
  );
const entry = (d, cr) =>
  tx(A, async (c) => {
    const e = await ins(c, "erp.journal_entries", {
      organization_id: org.agd,
      code: "AS" + n++,
      entry_date: "2026-01-31",
      period_id: per2,
      description: "x",
      functional_currency: "UM",
      source_type: "x",
      source_id: uid(),
      status: "contabilizado",
    });
    await ins(c, "erp.journal_lines", {
      entry_id: e,
      line_no: 1,
      account_id: ac[0],
      debit: d,
      organization_id: org.agd,
    });
    await ins(c, "erp.journal_lines", {
      entry_id: e,
      line_no: 2,
      account_id: ac[1],
      credit: cr,
      organization_id: org.agd,
    });
  });
await entry("382.20", "382.20");
check("asiento cuadrado se acepta", true);
await fails(
  "asiento descuadrado",
  () => entry("382.20", "382.00"),
  /descuadrado/,
);
await pool.query("update erp.accounting_periods set status='cerrado'");
await fails("período cerrado", () => entry("1.00", "1.00"), /cerrado/);
check(
  "el cliente no ve la contabilidad del AGD",
  (await tx(C, (c) => c.query("select 1 from erp.journal_entries")))
    .rowCount === 0,
);

console.log("E6 terminal");
const rt = await ins(pool, "core.recintos", {
  organization_id: org.ter,
  code: "T",
  name: "T",
  address: "x",
  kind: "terminal",
});
const ot = { organization_id: org.ter };
const tm = await ins(pool, "tos.terminals", {
  recinto_id: rt,
  name: "T",
  teu_capacity: 100,
  ...ot,
});
const be = await ins(pool, "tos.berths", {
  terminal_id: tm,
  code: "M1",
  length_m: 300,
  draft_m: 12,
  ...ot,
});
const ve = await ins(pool, "tos.vessels", {
  imo_number: "1234567",
  name: "x",
  flag: "PA",
  length_m: 200,
  draft_m: 10,
});
const plan = async (p) => {
  const vc = await ins(pool, "tos.vessel_calls", {
    code: "V" + n++,
    terminal_id: tm,
    vessel_id: ve,
    voyage: "1",
    eta: "2026-01-01",
    etd: "2026-01-02",
    ...ot,
  });
  return ins(pool, "tos.berth_plans", {
    vessel_call_id: vc,
    berth_id: be,
    version_no: 1,
    period: p,
    status: "aprobado",
    ...ot,
  });
};
await plan("[2026-01-01,2026-01-02)");
await fails(
  "dos buques en un muelle",
  () => plan("[2026-01-01 12:00,2026-01-03)"),
  /exclusion/,
);
const yb = await ins(pool, "tos.yard_blocks", {
    terminal_id: tm,
    code: "B",
    ...ot,
  }),
  sl = await ins(pool, "tos.yard_slots", {
    block_id: yb,
    bay: 1,
    row_no: 1,
    tier: 1,
    max_teu: 2,
    ...ot,
  });
const place = async (num) => {
  const k = await ins(pool, "tos.containers", {
    number: num,
    iso_type: "45G1",
    teu: 2,
    ...ot,
  });
  const v = await ins(pool, "tos.container_visits", {
    terminal_id: tm,
    container_id: k,
    ...ot,
  });
  return ins(pool, "tos.yard_placements", {
    visit_id: v,
    slot_id: sl,
    period: "[2026-01-01,)",
    kind: "ocupacion",
    placed_by: u.operario,
    ...ot,
  });
};
await place("MSCU1234567");
await fails(
  "dos contenedores en una posición",
  () => place("MSCU7654321"),
  /exclusion/,
);

console.log("E1 identidad y bitácora");
const plat = await ins(pool, "core.organizations", {
  legal_name: "plat",
  trade_name: "plat",
  tax_id: "J-99999999-1",
  kind: "plataforma",
  status: "verificada",
});
u.revisor = await ins(pool, "core.users", {
  login: "revisor",
  full_name: "r",
  password_hash: "x",
  status: "activo",
});
const rol = await ins(pool, "core.roles", {
  code: "org_admin",
  name: "Administrador",
  org_kinds: "{cliente}",
});
const AUTH = { mode: "auth" },
  PLAT = { org: plat, user: u.revisor, mode: "platform" };
await tx(AUTH, (c) =>
  c.query(
    "insert into core.login_attempts(login,ip,succeeded) values ('ana','10.0.0.1',false),('ana','10.0.0.1',false)",
  ),
);
check(
  "el inicio de sesión cuenta los fallos",
  (
    await tx(AUTH, (c) =>
      c.query("select 1 from core.login_attempts where lower(login)='ana'"),
    )
  ).rowCount === 2,
);
check(
  "una empresa no ve los intentos",
  (await tx(C, (c) => c.query("select 1 from core.login_attempts")))
    .rowCount === 0,
);
const ih = createHash("sha256").update("codigo").digest();
await tx(C, (c) =>
  ins(c, "core.invitations", {
    organization_id: org.cli,
    login: "luis",
    role_id: rol,
    code_hash: ih,
    expires_at: "2099-01-01",
  }),
);
const luis = await tx(AUTH, async (c) => {
  const i = (
    await c.query(
      "select * from core.invitations where code_hash=$1 and accepted_at is null for update",
      [ih],
    )
  ).rows[0];
  const id = await ins(c, "core.users", {
    login: "luis",
    full_name: "Luis",
    password_hash: "x",
    status: "activo",
  });
  await ins(c, "core.memberships", {
    user_id: id,
    organization_id: i.organization_id,
    role_id: i.role_id,
  });
  await c.query(
    "update core.invitations set accepted_at=now(), accepted_by=$1 where id=$2",
    [id, i.id],
  );
  return id;
});
check(
  "canjear invitación crea la membresía",
  (
    await tx(C, (c) =>
      c.query("select 1 from core.memberships where user_id=$1", [luis]),
    )
  ).rowCount === 1,
);
check(
  "otra empresa no ve la invitación",
  (
    await tx({ org: org.otro }, (c) =>
      c.query("select 1 from core.invitations"),
    )
  ).rowCount === 0,
);
const nueva = await tx({ user: luis, mode: "auth" }, async (c) => {
  const o = await ins(c, "core.organizations", {
    legal_name: "n",
    trade_name: "n",
    tax_id: "J-88888888-1",
    kind: "cliente",
    submitted_by: luis,
  });
  await ins(c, "core.memberships", {
    user_id: luis,
    organization_id: o,
    role_id: rol,
  });
  return o;
});
const N = { org: nueva, user: luis };
const rif = await tx(N, async (c) => {
  const { d } = await mkdoc(c, "PAGO", nueva, null, luis);
  await ins(c, "core.access_grants", {
    organization_id: nueva,
    grantee_org_id: plat,
    resource_type: "document",
    resource_id: d,
    scope: "write",
    reason: "RIF",
    source_type: "revision",
    valid_until: "2099-01-01",
  });
  return d;
});
check(
  "el revisor abre el RIF solo por la concesión",
  (await tx(PLAT, (c) => c.query("select 1 from docs.documents"))).rowCount ===
    1,
);
await tx(PLAT, async (c) => {
  const v = (
    await c.query("select * from docs.document_versions where document_id=$1", [
      rif,
    ])
  ).rows[0];
  await ins(c, "docs.evidence_reviews", {
    document_version_id: v.id,
    document_id: rif,
    reviewer_id: u.revisor,
    uploaded_by: v.uploaded_by,
    result: "aprobado",
    organization_id: nueva,
  });
  await c.query(
    "update core.organizations set status='verificada', verified_by=$1 where id=$2",
    [u.revisor, nueva],
  );
});
check(
  "la empresa queda verificada",
  (await one("select status from core.organizations where id=$1", [nueva]))
    .status === "verificada",
);
await fails(
  "quien creó la empresa no la verifica",
  () =>
    tx({ ...PLAT, user: luis }, (c) =>
      c.query(
        "update core.organizations set verified_by=submitted_by where id=$1",
        [nueva],
      ),
    ),
  /check/,
);
const rr = await tx(AUTH, (c) =>
  ins(c, "core.recovery_requests", {
    user_id: luis,
    reason: "olvido",
    ip: "10.0.0.1",
  }),
);
check(
  "plataforma aprueba la recuperación",
  (
    await tx(PLAT, (c) =>
      c.query(
        "update core.recovery_requests set status='aprobada', reviewed_by=$1 where id=$2",
        [u.revisor, rr],
      ),
    )
  ).rowCount === 1,
);
const ses = await tx(AUTH, (c) =>
  ins(c, "core.sessions", {
    user_id: luis,
    token_hash: ih,
    csrf_hash: ih,
    active_org_id: nueva,
    expires_at: "2099-01-01",
  }),
);
check(
  "un tercero no revoca la sesión en modo normal",
  (
    await tx(C, (c) =>
      c.query("update core.sessions set revoked_at=now() where id=$1", [ses]),
    )
  ).rowCount === 0,
);
check(
  "el comando de revocación sí, en modo auth",
  (
    await tx(AUTH, (c) =>
      c.query(
        "update core.sessions set revoked_at=now() where user_id=$1 and active_org_id=$2",
        [luis, nueva],
      ),
    )
  ).rowCount === 1,
);
const W = { mode: "worker" };
const seal = () =>
  tx(W, (c) => c.query("select ops.seal_audit('0 seconds') s"));
await seal();
await tx(A, (c) =>
  ins(c, "ops.audit_events", {
    organization_id: org.agd,
    action: "y",
    entity_type: "x",
    result: "ok",
    access_mode: "tenant",
    trace_id: "2",
  }),
);
await seal();
await seal();
check(
  "bitácora sellada e íntegra",
  (await tx(W, (c) => c.query("select * from ops.broken_audit_seals()")))
    .rowCount === 0 &&
    (await one("select sum(row_count)::int n from ops.audit_seals")).n ===
      (await one("select count(*)::int n from ops.audit_events")).n,
);
await pool.query(
  "alter table ops.audit_events disable trigger inalterable; delete from ops.audit_events where action='y'; alter table ops.audit_events enable trigger inalterable",
);
check(
  "borrar una fila con permisos de dueño se detecta",
  (await tx(W, (c) => c.query("select * from ops.broken_audit_seals()")))
    .rowCount === 1,
);
await Promise.all([seal(), seal(), seal()]);
check("sellos simultáneos no chocan", true);
check(
  "las migraciones corren sin superusuario",
  (await one("select rolsuper s from pg_roles where rolname='agd_owner'")).s ===
    false,
);
const ajeno = (
  await tx(A, (c) => c.query("select id from docs.documents limit 1"))
).rows[0].id;
check(
  "se reconoce de quién es un registro ajeno",
  (
    await tx({ org: org.otro }, (c) =>
      c.query(
        "select (select count(*) from docs.documents where id=$1)::int v, core.owner_of('docs.documents',$1) o",
        [ajeno],
      ),
    )
  ).rows[0].o === org.agd,
);
check(
  "el worker recorre las organizaciones",
  (await tx(W, (c) => c.query("select 1 from core.organizations"))).rowCount >
    5,
);

console.log("Correcciones de la revisión de comprensión");
await fails(
  "el segundo conteo lo hace otra persona",
  () =>
    tx(A, (c) =>
      c.query(
        "update wms.receipt_lines set second_qty=first_qty, second_damaged=0, second_by=first_by",
      ),
    ),
  /check constraint/,
);
check(
  "el segundo conteo es el que vale",
  (await tx(A, async (c) => {
    const q = await c.query(
      "update wms.receipt_lines set second_qty=37, second_damaged=1, second_by=$1 where line_no=2 returning counted_qty+0 q, damaged_qty+0 d",
      [u.supervisor],
    );
    await c.query(
      "update wms.receipt_lines set second_qty=null, second_damaged=null, second_by=null",
    );
    return Number(q.rows[0].q) === 37 && Number(q.rows[0].d) === 1;
  })) === true,
);
const draft = await tx(A, (c) =>
  ins(c, "agd.deposit_contracts", {
    code: "CT-BORRADOR",
    goods_description: "por definir",
    currency: "UM",
    drafted_by: u.operario,
    ...bil,
  }),
);
check("el contrato nace incompleto como borrador", Boolean(draft));
await fails(
  "un contrato incompleto no pasa a revisión",
  () =>
    tx(A, (c) =>
      c.query(
        "update agd.deposit_contracts set status='en_revision' where id=$1",
        [draft],
      ),
    ),
  /check constraint/,
);
const regime = (code) => ({
  organization_id: org.agd,
  regime_code: code,
  name: "Importación",
  version_no: 1,
  direction: "importacion",
  legal_source: "didáctico",
  valid_from: "2026-01-01",
  drafted_by: u.juridico,
});
await tx(A, (c) => ins(c, "customs.regime_rule_versions", regime("IMP")));
check("el AGD escribe sus reglas de aduana", true);
await fails(
  "otra empresa no escribe reglas del AGD",
  () => tx(C, (c) => ins(c, "customs.regime_rule_versions", regime("IMP2"))),
  /row-level security/,
);
check(
  "una regla sin publicar no se ve desde otra empresa",
  (await tx(C, (c) => c.query("select 1 from customs.regime_rule_versions")))
    .rowCount === 0,
);
const agentCase = await tx(Ag, async (c) => {
  // el servicio ya comprobó el mandato; el expediente se crea en el contexto del AGD
  await setCtx(c, { org: org.agd, user: u.agente });
  const id = await ins(c, "customs.customs_cases", {
    code: "EXP-AGENTE",
    recinto_id: rec,
    agent_org_id: org.agente,
    ...bil,
  });
  await ins(c, "core.access_grants", {
    organization_id: org.agd,
    grantee_org_id: org.agente,
    resource_type: "customs_case",
    resource_id: id,
    scope: "write",
    reason: "mandato",
    source_type: "mandato",
    valid_until: "2099-01-01",
  });
  return id;
});
check(
  "el agente trabaja el expediente que abrió y ningún otro",
  (
    await tx(Ag, (c) =>
      c.query(
        "update customs.customs_cases set status='en_tramite' returning id",
      ),
    )
  ).rows
    .map((r) => r.id)
    .join() === agentCase,
);
const dispute = await tx(C, async (c) => {
  await setCtx(c, { org: org.tra, user: u.comprador });
  const id = await ins(c, "market.disputes", {
    seller_order_id: so.tra,
    reason: "retraso",
    organization_id: org.tra,
    counterparty_org_id: org.cli,
  });
  await ins(c, "core.access_grants", {
    organization_id: org.tra,
    grantee_org_id: plat,
    resource_type: "dispute",
    resource_id: id,
    scope: "write",
    reason: "mediación",
    source_type: "revision",
    valid_until: "2099-01-01",
  });
  return id;
});
check(
  "plataforma media en la disputa por la concesión",
  (
    await tx(PLAT, (c) =>
      c.query("update market.disputes set status='en_revision' where id=$1", [
        dispute,
      ]),
    )
  ).rowCount === 1,
);
check(
  "la concesión de la disputa no abre el subpedido",
  (await tx(PLAT, (c) => c.query("select 1 from market.seller_orders")))
    .rowCount === 0,
);
const aca = { organization_id: org.otro };
const cur = await ins(pool, "lms.courses", {
  code: "C1",
  slug: "seguridad",
  title: "Seguridad en almacén",
  category: "seguridad",
  modality: "virtual",
  ...aca,
});
const ver = await ins(pool, "lms.course_versions", {
  course_id: cur,
  version_no: 1,
  objectives: "x",
  hours: 4,
  pass_score: 70,
  authored_by: u.operario,
  ...aca,
});
await ins(pool, "lms.lessons", {
  course_version_id: ver,
  position: 1,
  title: "Lección",
  kind: "texto",
  minutes: 5,
  ...aca,
});
const coh = await ins(pool, "lms.cohorts", {
  course_version_id: ver,
  code: "K1",
  period: "[2026-01-01,2026-12-31]",
  capacity: 10,
  ...aca,
});
const enr = await ins(pool, "lms.enrollments", {
  user_id: luis,
  cohort_id: coh,
  course_version_id: ver,
  status: "activa",
  ...aca,
});
await ins(pool, "lms.training_certificates", {
  code: "CERT-1",
  enrollment_id: enr,
  verification_code: "ABC123",
  issued_on: "2026-02-01",
  ...aca,
});
const lessons = (ctx) =>
  tx(ctx, async (c) => (await c.query("select 1 from lms.lessons")).rowCount);
check(
  "el alumno sin empresa lee su curso; los demás no",
  (await lessons({ user: luis })) === 1 && (await lessons(C)) === 0,
);
const cert = (
  await tx({ mode: "public" }, (c) =>
    c.query("select * from lms.verify_certificate('ABC123')"),
  )
).rows;
check(
  "la constancia se verifica sin revelar el nombre completo",
  cert.length === 1 && /^(\S\. ?)+$/.test(cert[0].holder),
  cert[0]?.holder,
);
check(
  "un código inexistente no devuelve nada",
  (
    await tx({ mode: "public" }, (c) =>
      c.query("select * from lms.verify_certificate('NO')"),
    )
  ).rowCount === 0,
);
const mem = (await one("select id from core.memberships limit 1")).id;
check(
  "se reconoce de quién es una membresía ajena",
  Boolean(
    (
      await tx({ org: org.otro }, (c) =>
        c.query("select core.owner_of('core.memberships',$1) o", [mem]),
      )
    ).rows[0].o,
  ),
);

console.log("Correcciones de la revisión de diseño");
// ejecuta, comprueba también lo diferido y deshace
const probe = async (ctx, fn) => {
  let r;
  await tx(ctx, async (c) => {
    r = await fn(c);
    await c.query("set constraints all immediate");
    throw new Error("deshacer");
  }).catch((e) => {
    if (e.message !== "deshacer") throw e;
  });
  return r;
};
const charge = (c, source) =>
  ins(c, "agd.custody_charges", {
    contract_id: ct,
    custody_id: custody.A,
    source_id: source,
    concept: "maniobra",
    charge_basis: "unidad",
    quantity: 98,
    unit_price: "1.50",
    currency: "UM",
    amount: "147.00",
    calculation: {},
    ...bil,
  });
const fact = uid();
await fails(
  "el mismo hecho no se cobra dos veces",
  () =>
    probe(A, async (c) => {
      await charge(c, fact);
      await charge(c, fact);
    }),
  /one_charge_per_fact/,
);
check(
  "dos hechos distintos sí se cobran",
  await probe(A, async (c) => {
    await charge(c, fact);
    await charge(c, uid());
    return true;
  }),
);
const renew = (c, version_no, status) =>
  ins(c, "agd.deposit_contracts", {
    code: "CT1",
    site_id: site,
    seller_order_id: so.agd,
    version_no,
    goods_description: "carga general",
    declared_value: 1000,
    currency: "UM",
    starts_on: "2027-01-01",
    ends_on: "2027-12-31",
    status,
    drafted_by: u.operario,
    approved_by: u.juridico,
    ...bil,
  });
await fails(
  "no hay dos contratos vigentes del mismo subpedido",
  () => probe(A, (c) => renew(c, 2, "vigente")),
  /one_live_contract/,
);
check(
  "renovar conserva el subpedido",
  await probe(A, async (c) => {
    await c.query(
      "update agd.deposit_contracts set status='reemplazado' where id=$1",
      [ct],
    );
    return Boolean(await renew(c, 2, "vigente"));
  }),
);
const T = { org: org.agd, user: u.tesorero };
check(
  "una nota de crédito por 82,20 cierra la factura pagada en parte",
  await probe(
    T,
    async (c) =>
      (
        await c.query(
          "update erp.invoices set credited=82.20, status='pagada' where id=$1 returning total-paid-credited s",
          [bk.agd],
        )
      ).rows[0].s === "0.00",
  ),
);
await fails(
  "no se acredita más que el saldo",
  () =>
    probe(T, (c) =>
      c.query("update erp.invoices set credited=82.21 where id=$1", [bk.agd]),
    ),
  /check constraint/,
);
check(
  "la misma referencia de otro banco es otro pago",
  Boolean(await pay("TRX-AGD-000567", "Otro banco")),
);
const commission = (c, source_id, kind, base) =>
  ins(c, "market.commissions", {
    seller_order_id: so.agd,
    rule_id: crule,
    source_kind: kind,
    source_id,
    currency: "UM",
    base_amount: base,
    rate: 0.05,
    amount: R(base * 0.05),
    ...bil,
  });
const crule = await ins(pool, "market.commission_rules", {
  name: "general",
  rate: 0.05,
  version_no: 1,
  valid_from: "2026-01-01",
});
check(
  "cada factura mensual y su nota de crédito ajustan la comisión",
  await probe(A, async (c) => {
    await commission(c, uid(), "factura", 382.2);
    await commission(c, uid(), "factura", 382.2);
    await commission(c, uid(), "nota_credito", -382.2);
    return (
      (
        await c.query(
          "select sum(amount) s from market.commissions where seller_order_id=$1",
          [so.agd],
        )
      ).rows[0].s === "19.11"
    );
  }),
);
await fails(
  "una factura no genera dos comisiones",
  () =>
    probe(A, async (c) => {
      await commission(c, fact, "factura", 10);
      await commission(c, fact, "factura", 10);
    }),
  /commissions_source_id_key/,
);
const evidence = (o) => ({
  kind: "comprobante_tributo",
  official_reference: "REF-1",
  issued_on: "2026-02-01",
  document_id: doc.d,
  recorded_by: u.operario,
  organization_id: o,
});
check(
  "dos empresas pueden registrar la misma referencia fiscal",
  await (async () => {
    await ins(pool, "fiscal.fiscal_evidence", evidence(org.agd));
    await ins(pool, "fiscal.fiscal_evidence", evidence(org.ter));
    return true;
  })(),
);
await fails(
  "una empresa no la registra dos veces",
  () => ins(pool, "fiscal.fiscal_evidence", evidence(org.agd)),
  /fiscal_reference_uq/,
);
const act = await one(
  "select id, release_order_id r, delivered_by from agd.delivery_acts limit 1",
);
const reverse = (c, by) =>
  ins(c, "agd.delivery_reversals", {
    delivery_act_id: act.id,
    delivered_by: act.delivered_by,
    reversed_by: by,
    reason: "retención en el patio",
    ...bil,
  });
await fails(
  "quien entregó no revierte la entrega",
  () => probe(A, (c) => reverse(c, act.delivered_by)),
  /check constraint/,
);
check(
  "revertir devuelve 60 a custodia, en cuarentena y con kardex cuadrado",
  await probe(A, async (c) => {
    await reverse(c, u.supervisor);
    for (const id of hus.A) {
      const hu = (
        await c.query(
          "update wms.handling_units set quantity=1, stock_status='cuarentena' where id=$1 returning lot_id",
          [id],
        )
      ).rows[0];
      await ins(c, "wms.stock_moves", {
        handling_unit_id: id,
        lot_id: hu.lot_id,
        kind: "devolucion",
        delta: 1,
        source_type: "agd.delivery_reversal",
        source_id: act.id,
        performed_by: u.supervisor,
        ...bil,
      });
    }
    await c.query(
      "update agd.custody_records set released_qty=0, status='en_custodia' where id=$1",
      [custody.A],
    );
    await c.query(
      "update agd.release_orders set status='revertida' where id=$1",
      [act.r],
    );
    return true;
  }),
);
await fails(
  "la condición jurídica no admite justificación",
  () =>
    probe(A, (c) =>
      ins(c, "agd.release_waivers", {
        release_order_id: act.r,
        condition: "J",
        justification: "x",
        document_id: doc.d,
        requested_by: u.operario,
        ...bil,
      }),
    ),
  /check constraint/,
);
await fails(
  "nadie aprueba su propio «no aplica» en el expediente",
  () =>
    probe(A, (c) =>
      ins(c, "customs.case_requirements", {
        case_id: kase,
        document_type_code: "SAN",
        origin: "permiso",
        is_critical: true,
        needed_for: "liberacion",
        status: "no_aplica",
        waiver_reason: "x",
        waiver_requested_by: u.juridico,
        waived_by: u.juridico,
        ...bil,
      }),
    ),
  /check constraint/,
);
await seal();
const broken = () =>
  tx(W, async (c) => {
    const r = await c.query("select * from ops.broken_audit_seals()");
    return r.rowCount;
  });
const before = await broken();
await pool.query(
  "alter table ops.audit_events disable trigger inalterable; update ops.audit_events set ip='10.9.9.9' where id=(select max(id::text)::uuid from ops.audit_events); alter table ops.audit_events enable trigger inalterable",
);
check("cambiar la IP de un acceso se detecta", (await broken()) > before);

console.log("Ataques entre empresas (revisión de diseño)");
const n0 = async (ctx, q, p) =>
  (await tx(ctx, (c) => c.query(q, p))).rowCount === 0;
await tx({ org: org.otro }, (c) =>
  ins(c, "core.access_grants", {
    organization_id: org.otro,
    grantee_org_id: org.agente,
    resource_type: "document",
    resource_id: doc.d,
    scope: "write",
    reason: "ajeno",
    source_type: "mandato",
    valid_until: "2099-01-01",
  }),
);
check(
  "conceder acceso a un documento ajeno no abre nada",
  await n0(Ag, "select 1 from docs.documents where id=$1", [doc.d]),
);
await fails(
  "nadie se da una membresía en otra empresa",
  () =>
    tx(C, (c) =>
      ins(c, "core.memberships", {
        user_id: u.comprador,
        organization_id: org.agd,
        role_id: rol,
      }),
    ),
  /row-level security/,
);
check(
  "nadie mueve su membresía a otra empresa",
  await tx({ org: org.otro, user: luis }, (c) =>
    c.query("update core.memberships set organization_id=$1 where user_id=$2", [
      org.otro,
      luis,
    ]),
  ).then(
    (r) => r.rowCount === 0,
    (e) => /row-level security/.test(e.message),
  ),
);
check(
  "una empresa no cambia la contraseña de sus miembros",
  await n0(
    { org: nueva, user: u.contador },
    "update core.users set password_hash='robada' where id=$1",
    [luis],
  ),
);
check(
  "el cliente no aprueba su propio pago",
  await n0(C, "update erp.payments set rejection_reason='x'"),
);
check(
  "el cliente no cambia existencias ni custodia",
  (await n0(C, "update wms.handling_units set gross_weight_kg=1")) &&
    (await n0(C, "update agd.custody_records set adjusted_qty=0")),
);
check(
  "el cliente no toca autorizaciones de salida",
  await n0(C, "update agd.release_authorizations set revoked_reason='x'"),
);
check(
  "el cliente sí las consulta",
  !(await n0(C, "select 1 from agd.release_authorizations")),
);
const api = new pg.Client({ ...cfg, user: "agd_api", database: "agd_diseno" });
await api.connect();
check(
  "el usuario de conexión hereda RLS",
  (await api.query("select 1 from docs.documents")).rowCount === 0 &&
    (await api.query("show transaction_timeout")).rows[0]
      .transaction_timeout === "30s",
);
await fails(
  "el usuario de conexión no puede saltarse RLS",
  () => api.query("set role agd_security"),
  /permission denied/,
);
await api.end();

console.log(`\nRESULTADO: ${ok} correctas, ${bad} incorrectas`);
await pool.end();
await owner.end();
await adm.end();
process.exit(bad ? 1 : 0);
