-- Only the database owner assigns facilities to a port. The directory view reads them.
alter table core.port_facilities enable row level security;
alter table core.port_facilities force row level security;
create policy mantener on core.port_facilities to agd_owner using (true) with check (true);
