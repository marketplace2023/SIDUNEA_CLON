create table agd.transfer_intakes (
 id uuid primary key default uuidv7(), contract_id uuid not null references agd.deposit_contracts(id),
 container_number text not null, uom_code text not null references core.uom(code), expected_at timestamptz not null,
 inbound_order_id uuid unique references agd.inbound_orders(id), linked_at timestamptz);
create table tos.transfer_orders (                   -- organización = terminal; contraparte = AGD receptor
  id uuid primary key default uuidv7(), code text not null, intake_id uuid not null unique references agd.transfer_intakes(id), visit_id uuid not null references tos.container_visits(id), gate_event_id uuid references tos.gate_events(id),
  carrier_org_id uuid references core.organizations(id), expected_packages numeric(18,4) not null, seal_number text not null,
  status text not null default 'preparada' check (status in ('preparada','en_transito','recibida','conciliada','con_discrepancia')),
  departed_at timestamptz, received_at timestamptz, received_packages numeric(18,4), received_seal text, act_id uuid unique references agd.reception_acts(id), signed_version_id uuid unique references docs.document_versions(id), custody_at timestamptz, inbound_order_id uuid references agd.inbound_orders(id),
  check (status not in ('recibida','conciliada','con_discrepancia') or received_packages is not null));


create table tos.transfer_discrepancies (
 id uuid primary key default uuidv7(), transfer_id uuid not null unique references tos.transfer_orders(id),
 difference numeric(18,4) not null, seal_mismatch boolean not null, responsible text not null default 'por_determinar',
 status text not null default 'abierta', check(difference<>0 or seal_mismatch));
select core.register_table('agd.transfer_intakes','bilateral');
drop policy borrar on agd.transfer_intakes;
alter table agd.transfer_intakes alter column counterparty_org_id set not null;
select core.register_table('tos.transfer_orders','bilateral');
drop policy borrar on tos.transfer_orders;
alter table tos.transfer_orders alter column counterparty_org_id set not null;
select core.register_table('tos.transfer_discrepancies','bilateral');
drop policy borrar on tos.transfer_discrepancies;
alter table tos.transfer_discrepancies alter column counterparty_org_id set not null;
alter table tos.transfer_orders add unique(organization_id,code),add unique(visit_id),add unique(gate_event_id),add unique(inbound_order_id),
 add check(expected_packages>0 and expected_packages=trunc(expected_packages)),add check(status='preparada' or (gate_event_id is not null and departed_at is not null)),
 add check((custody_at is null)=(signed_version_id is null)),add check(custody_at is null or act_id is not null);
create unique index pending_container_intake on agd.transfer_intakes(organization_id,counterparty_org_id,container_number) where linked_at is null;
