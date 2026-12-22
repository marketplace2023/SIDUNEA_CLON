import { createHash, randomBytes } from "node:crypto";
import type { Client } from "pg";
import { origin } from "../identity/session-helper.js";

export async function seedWarehouse(
  admin: Client,
  number: number,
  units: number,
) {
  const { rows } = await admin.query<{
    org: string;
    site: string;
    location: string;
    units: string[];
  }>(
    `with depot as (
      insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
      values($1,$1,$2,'agd','verificada') returning id
    ), site as (
      insert into core.recintos(organization_id,code,name,address,kind)
      select id,'LOAD','Depósito','Prueba','almacen' from depot returning *
    ), warehouse as (
      insert into wms.warehouses(organization_id,recinto_id,code,name)
      select organization_id,id,'LOAD','Almacén' from site returning *
    ), zone as (
      insert into wms.zones(organization_id,warehouse_id,code,kind)
      select organization_id,id,'STOCK','almacenaje' from warehouse returning *
    ), slot as (
      insert into wms.locations(organization_id,zone_id,code,max_handling_units)
      select organization_id,id,'LOAD',$3 from zone returning *
    ), buyer as (
      insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
      values($4,$4,$5,'cliente','verificada') returning id
    ), account as (
      insert into core.users(login,full_name,password_hash,status)
      values($6,$6,'synthetic','activo') returning id
    ), cart as (
      insert into market.carts(organization_id,user_id,currency,status)
      select buyer.id,account.id,'USD','convertido' from buyer,account returning *
    ), parent as (
      insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash)
      select organization_id,id,'LOAD','USD',1,user_id,now(),repeat('0',64) from cart returning *
    ), purchase as (
      insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total)
      select depot.id,parent.organization_id,parent.id,'LOAD',$1,$4,'USD',1 from depot,parent returning *
    ), contract as (
      insert into agd.deposit_contracts(organization_id,counterparty_org_id,seller_order_id,code,currency)
      select organization_id,counterparty_org_id,id,'LOAD','USD' from purchase returning *
    ), inbound as (
      insert into agd.inbound_orders(organization_id,counterparty_org_id,contract_id,code,expected_at,origin)
      select organization_id,counterparty_org_id,id,'LOAD',now(),'Fixture' from contract returning *
    ), inbound_line as (
      insert into agd.inbound_lines(organization_id,counterparty_org_id,inbound_order_id,line_no,description,uom_code,expected_qty)
      select organization_id,counterparty_org_id,id,1,'Pallet','PAL',$3 from inbound returning *
    ), receipt as (
      insert into wms.receipts(organization_id,counterparty_org_id,warehouse_id,source_id,code)
      select inbound.organization_id,inbound.counterparty_org_id,warehouse.id,inbound.id,'LOAD' from inbound,warehouse returning *
    ), item as (
      insert into wms.items(organization_id,counterparty_org_id,sku,name,uom_code)
      select depot.id,buyer.id,'LOAD','Pallet','PAL' from depot,buyer returning *
    ), receipt_line as (
      insert into wms.receipt_lines(organization_id,counterparty_org_id,receipt_id,source_line_id,line_no,item_id,expected_qty)
      select receipt.organization_id,receipt.counterparty_org_id,receipt.id,inbound_line.id,1,item.id,$3
      from receipt,inbound_line,item returning *
    ), lot as (
      insert into wms.lots(organization_id,counterparty_org_id,item_id,receipt_line_id,code)
      select organization_id,counterparty_org_id,item_id,id,'LOAD' from receipt_line returning *
    ), handling as (
      insert into wms.handling_units(organization_id,counterparty_org_id,lpn,lot_id,quantity,stock_status)
      select organization_id,counterparty_org_id,'LOAD-'||n,id,1,'recepcion'
      from lot,generate_series(1,$3::int) n returning *
    ), initial_stock as (
      insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,to_status,source_type,source_id,performed_by)
      select handling.organization_id,handling.counterparty_org_id,handling.id,lot_id,'entrada',1,'recepcion','receipt',receipt.id,account.id
      from handling,receipt,account
    )
    select depot.id org,site.id site,slot.id location,array(select id from handling order by lpn) units from depot,site,slot`,
    [
      "Depósito " + number,
      "J-" + (10000000 + number) + "-0",
      units,
      "Depositante " + number,
      "J-" + (20000000 + number) + "-0",
      "load.buyer." + number,
    ],
  );
  return rows[0]!;
}

export async function seedSession(
  admin: Client,
  org: string,
  site: string,
  index: number,
  role: "wms_supervisor" | "agd_despacho" = "wms_supervisor",
) {
  const token = randomBytes(32).toString("base64url");
  const csrf = randomBytes(32).toString("base64url");
  const hash = (value: string) => createHash("sha256").update(value).digest();
  await admin.query(
    `with actor as (
      insert into core.users(login,full_name,password_hash,status)
      values($1,$1,'synthetic','activo') returning id
    ), membership as (
      insert into core.memberships(user_id,organization_id,recinto_id,role_id)
      select actor.id,$2,$5,r.id from actor,core.roles r where r.code=$6
    ), factor as (
      insert into core.mfa_factors(user_id,secret_encrypted,confirmed_at)
      select id,'fixture',now() from actor
    )
    insert into core.sessions(user_id,active_org_id,active_recinto_id,token_hash,csrf_hash,mfa_verified_at,expires_at)
    select id,$2,$5,$3,$4,now(),now()+interval '1 hour' from actor`,
    ["load.operator." + index, org, hash(token), hash(csrf), site, role],
  );
  return {
    cookie: `agd_session=${token}; agd_csrf=${csrf}`,
    "x-csrf-token": csrf,
    origin,
  };
}
