import console from "node:console";
import { randomBytes } from "node:crypto";
import process from "node:process";
import { URL } from "node:url";
import { Client } from "pg";
import { createPasswordHash } from "../dist/modules/identity/domain/password-policy.js";

const accounts = [
  ["cliente", "comprador", "buyer"],
  ["gerencia", "agd_gerente", "warehouse"],
  ["operaciones", "agd_operaciones", "warehouse"],
  ["wms", "wms_supervisor", "warehouse"],
  ["aduana", "aduana_coordinador", "warehouse"],
  ["despacho", "agd_despacho", "warehouse"],
  ["finanzas", "finanzas", "warehouse"],
  ["terminal", "tos_puerta", "port"],
  ["formacion", "org_admin", "warehouse"],
  ["ti", "ti", "platform"],
];

// This fixture uses the PostgreSQL administrator from the project's local Compose instance.
const url = new URL(process.env.DATABASE_OWNER_URL);
if (
  !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
  url.pathname !== "/agd"
)
  throw new Error("La demostración requiere la base AGD local.");
if (!process.env.POSTGRES_PASSWORD)
  throw new Error("Falta la configuración local de PostgreSQL.");
url.username = "postgres";
url.password = process.env.POSTGRES_PASSWORD;
const db = new Client({ connectionString: url.href });

async function one(sql, parameters = []) {
  const { rows } = await db.query(sql, parameters);
  if (rows.length !== 1)
    throw new Error("Se esperaba un registro en la semilla demo.");
  return rows[0];
}

async function seedDemoCatalog() {
  const services = [
    {
      org: "J-79011841-0",
      name: "Depósito Demo AGD",
      kind: "agd",
      seller: "deposito-demo-agd",
      slug: "almacenaje-de-pallets-demo",
      title: "Almacenaje de pallets",
      category: "almacenaje",
      executor: "agd",
      uom: "PAL",
      description:
        "Custodia de pallets en almacén y seguimiento del inventario por lote.",
      rate: "0.80",
      basis: "unidad_dia",
    },
    {
      org: "J-79011841-0",
      name: "Depósito Demo AGD",
      kind: "agd",
      seller: "deposito-demo-agd",
      slug: "conteo-y-ubicacion-demo",
      title: "Conteo y ubicación de carga",
      category: "operaciones-de-almacen",
      executor: "wms",
      uom: "PAL",
      description:
        "Conteo de mercancía recibida y ubicación de unidades de manejo.",
      rate: null,
      basis: null,
    },
    {
      org: "J-79011843-0",
      name: "Terminal Demo",
      kind: "terminal",
      seller: "terminal-demo-agd",
      slug: "maniobra-de-contenedores-demo",
      title: "Maniobra de contenedores",
      category: "servicios-de-terminal",
      executor: "tos",
      uom: "UND",
      description:
        "Movimiento y atención de contenedores en el patio de la terminal.",
      rate: null,
      basis: null,
    },
  ];
  for (const service of services) {
    const { id: org, site } = await one(
      `select o.id,r.id site from core.organizations o join core.recintos r on r.organization_id=o.id
       where o.tax_id=$1 and o.legal_name=$2 and o.kind=$3 and r.code='DEMO'`,
      [service.org, service.name, service.kind],
    );
    const existing = await db.query(
      "select organization_id from market.listings where slug=$1",
      [service.slug],
    );
    if (existing.rowCount) {
      if (existing.rows[0].organization_id !== org)
        throw new Error("Identificador de catálogo demo ocupado.");
      continue;
    }
    await db.query(
      `insert into market.seller_profiles(organization_id,slug,headline,description,coverage)
       values($1,$2,$3,'Prestador sintético para explorar el catálogo local.',array['Recinto de demostración'])
       on conflict(organization_id) do nothing`,
      [org, service.seller, service.name],
    );
    const title = service.title + " · Demo";
    const { listing_id: listing, variant_id: variant } = await one(
      `with item as (
         insert into market.catalog_items(organization_id,code,name,description,kind,executor,is_public)
         values($1,$2,$3,$4,'servicio',$5,true) returning id
       ), variant as (
         insert into market.catalog_variants(organization_id,catalog_item_id,sku,name,uom_code,is_public)
         select $1,id,$2,$3,$6,true from item returning id
       ), listing as (
         insert into market.listings(organization_id,catalog_item_id,slug,title,recinto_id,mode,status,is_public,search_text)
         select $1,id,$2,$3,$7,$8,'publicada',true,$9 from item returning id
       )
       select listing.id listing_id,variant.id variant_id from listing,variant`,
      [
        org,
        service.slug,
        title,
        service.description + " Servicio de demostración.",
        service.executor,
        service.uom,
        site,
        service.rate ? "tarifa" : "cotizacion",
        (title + " " + service.description)
          .normalize("NFD")
          .replace(/\p{M}/gu, "")
          .toLowerCase(),
      ],
    );
    await db.query(
      `insert into market.listing_categories(organization_id,listing_id,category_id,is_public)
       select $1,$2,id,true from market.categories where slug=$3`,
      [org, listing, service.category],
    );
    if (service.rate) {
      await db.query(
        `with tariff as (
           insert into market.price_lists(organization_id,listing_id,name,currency,version_no,valid_from,status,is_public)
           values($1,$2,'Tarifa demo','USD',1,current_date,'vigente',true) returning id
         )
         insert into market.offers(organization_id,price_list_id,listing_id,variant_id,charge_basis,unit_price,is_public)
         select $1,id,$2,$3,$4,$5,true from tariff`,
        [org, listing, variant, service.basis, service.rate],
      );
    }
    await db.query(
      "update market.seller_profiles set is_public=true where organization_id=$1 and slug=$2",
      [org, service.seller],
    );
  }
}

try {
  await db.connect();
  await db.query("begin");
  await db.query("select pg_advisory_xact_lock(hashtext('agd:demo:roles'))");
  const logins = accounts.map(([name]) => "demo." + name);
  const { total } = await one(
    "select count(*)::int total from core.users where login=any($1)",
    [logins],
  );
  if (total) {
    if (total !== accounts.length)
      throw new Error("Algunos usuarios demo ya están en uso.");
    await seedDemoCatalog();
    await db.query("commit");
    console.log(
      "Los usuarios de demostración ya existen. Se conservaron sus claves y datos.",
    );
  } else {
    const password = "Agd!" + randomBytes(18).toString("base64url") + "9";
    const digest = await createPasswordHash(password);
    const organizations = {};
    for (const [key, kind, name, rif] of [
      ["warehouse", "agd", "Depósito Demo AGD", "J-79011841-0"],
      ["buyer", "cliente", "Importadora Demo", "J-79011842-0"],
      ["port", "terminal", "Terminal Demo", "J-79011843-0"],
    ]) {
      const { id } = await one(
        "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,$3,'verificada') returning id",
        [name, rif, kind],
      );
      organizations[key] = { id, kind };
    }
    organizations.platform = await one(
      "select id,kind from core.organizations where tax_id='J-00000000-0' and kind='plataforma'",
    );
    const warehouse = organizations.warehouse.id;
    const port = organizations.port.id;
    const buyer = organizations.buyer.id;

    for (const [key, name, kind] of [
      ["warehouse", "Depósito de demostración", "almacen"],
      ["port", "Terminal de demostración", "terminal"],
    ]) {
      const { id } = await one(
        "insert into core.recintos(organization_id,code,name,address,kind) values($1,'DEMO',$2,'Recinto sintético',$3) returning id",
        [organizations[key].id, name, kind],
      );
      organizations[key].site = id;
    }

    const users = {};
    for (const [name, role, organization] of accounts) {
      const context = organizations[organization];
      const target = await one(
        "select id,name,scope,requires_mfa from core.roles where code=$1 and $2=any(org_kinds)",
        [role, context.kind],
      );
      const login = "demo." + name;
      const { id } = await one(
        "insert into core.users(login,full_name,password_hash,status) values($1,$2,$3,'activo') returning id",
        [login, "Demo · " + target.name, digest],
      );
      await db.query(
        "insert into core.memberships(user_id,organization_id,recinto_id,role_id) values($1,$2,$3,$4)",
        [
          id,
          context.id,
          target.scope === "recinto" ? context.site : null,
          target.id,
        ],
      );
      users[name] = id;
    }

    await db.query(
      "insert into agd.agd_sites(organization_id,recinto_id,capacity_units,capacity_uom) values($1,$2,240,'PAL')",
      [warehouse, organizations.warehouse.site],
    );
    await db.query(
      `with depot as (
        insert into wms.warehouses(organization_id,recinto_id,code,name)
        values($1,$2,'ALM-DEMO','Almacén Demo') returning id
      ), zone as (
        insert into wms.zones(organization_id,warehouse_id,code,kind)
        select $1,id,'A','almacenaje' from depot returning id
      )
      insert into wms.locations(organization_id,zone_id,code,max_handling_units)
      select $1,id,'A-' || n,40 from zone,generate_series(1,3) n`,
      [warehouse, organizations.warehouse.site],
    );

    await db.query(
      `with cart as (
        insert into market.carts(organization_id,user_id,currency,status)
        values($1,$2,'USD','convertido') returning id
      ), parent as (
        insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash)
        select $1,id,'ORD-DEMO-001','USD',120,$2,now(),repeat('0',64) from cart returning id
      ), suborder as (
        insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total)
        select $3,$1,id,'SUB-DEMO-001','Depósito Demo AGD','Importadora Demo','USD',120 from parent returning id
      )
      insert into market.order_items(organization_id,counterparty_org_id,seller_order_id,executor,description,charge_basis,
      quantity,days,uom_code,unit_price,line_total)
      select $3,$1,id,'agd','Almacenaje de pallets','unidad_dia',24,5,'PAL',1,120 from suborder`,
      [buyer, users.cliente, warehouse],
    );

    await db.query(
      `with terminal as (
        insert into tos.terminals(organization_id,recinto_id,name,teu_capacity)
        values($1,$2,'Terminal Demo',320) returning id
      ), vessel as (
        insert into tos.vessels(organization_id,name,flag,length_m,draft_m)
        values($1,'Nave Demo','VE',160,9) returning id
      )
      insert into tos.vessel_calls(organization_id,terminal_id,vessel_id,code,voyage,eta,etd)
      select $1,terminal.id,vessel.id,'ESC-DEMO-001','DEMO-01',now()+interval '1 day',now()+interval '2 days'
      from terminal,vessel`,
      [port, organizations.port.site],
    );

    await db.query(
      `with position as (
        insert into lms.job_positions(organization_id,code,name)
        values($1,'WMS-DEMO','Supervisión de inventario') returning id
      ), requirement as (
        insert into lms.position_competencies(organization_id,position_id,competency_code)
        select $1,id,'CONTROL-INVENTARIO' from position
      )
      insert into lms.position_assignments(organization_id,position_id,user_id,since)
      select $1,id,$2,current_date from position`,
      [warehouse, users.wms],
    );

    await seedDemoCatalog();
    await db.query("commit");
    console.log(JSON.stringify({ users: logins, password }));
  }
} catch (error) {
  await db.query("rollback").catch(() => {});
  throw error;
} finally {
  await db.end();
}
