create table ops.pilots(
 id uuid primary key default uuidv7(),organization_id uuid not null references core.organizations(id),
 plan jsonb not null,legal_by uuid references core.users(id),agreed_at timestamptz,
 snapshot jsonb,captured_at timestamptz,report text,digest text,
 check(legal_by is null or agreed_at is not null),
 check(snapshot is null or agreed_at is not null),
 check(report is null or (snapshot is not null and digest is not null))
);
select core.register_table('ops.pilots','propia');
drop policy borrar on ops.pilots;
alter table ops.pilots add check(legal_by is distinct from created_by);
create function ops.guard_pilot() returns trigger language plpgsql as $$
begin
 if old.report is not null or old.plan<>new.plan or old.created_by is distinct from new.created_by or old.organization_id<>new.organization_id
 or (old.legal_by is not null and (old.legal_by,old.agreed_at) is distinct from (new.legal_by,new.agreed_at))
 or (old.snapshot is not null and (old.snapshot,old.captured_at) is distinct from (new.snapshot,new.captured_at))
 then raise exception 'frozen pilot'; end if;
 return new;
end $$;
create trigger frozen_pilot before update on ops.pilots for each row execute function ops.guard_pilot();
create table ops.pilot_decisions(
 id uuid primary key default uuidv7(),pilot_id uuid not null references ops.pilots(id),
 responsibility text not null check(responsibility in ('operaciones','juridico')),
 digest text not null,accepted boolean not null,reason text not null check(length(trim(reason))>=3),
 unique(pilot_id,responsibility)
);
select core.register_table('ops.pilot_decisions','propia');
alter table ops.pilot_decisions add unique(pilot_id,created_by);
select core.make_append_only('ops.pilot_decisions');
