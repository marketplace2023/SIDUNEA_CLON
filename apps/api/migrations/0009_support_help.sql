alter table ops.support_tickets add column resolution text;
alter table ops.help_articles add column stage text not null default 'E2'
  check (stage ~ '^E[0-8]$');

alter policy leer on ops.help_articles using (status='publicado' or core.access_mode()='platform');
alter policy leer on ops.support_tickets using (
  (core.access_mode()='platform' and counterparty_org_id=core.current_org())
  or (requester_id=core.current_user_id() and (organization_id=core.current_org() or organization_id=counterparty_org_id))
);
alter policy crear on ops.support_tickets with check (
  requester_id=core.current_user_id() and organization_id=coalesce(core.current_org(),counterparty_org_id)
);
alter policy cambiar on ops.support_tickets using (
  (core.access_mode()='platform' and counterparty_org_id=core.current_org())
  or (requester_id=core.current_user_id() and (organization_id=core.current_org() or organization_id=counterparty_org_id))
) with check (
  (core.access_mode()='platform' and counterparty_org_id=core.current_org())
  or (requester_id=core.current_user_id() and (organization_id=core.current_org() or organization_id=counterparty_org_id))
);
drop policy borrar on ops.support_tickets;

alter policy leer on ops.ticket_messages using (
  exists (select 1 from ops.support_tickets t where t.id=ticket_id
    and (not is_internal or (core.access_mode()='platform' and t.counterparty_org_id=core.current_org())))
);
alter policy crear on ops.ticket_messages with check (
  author_id=core.current_user_id()
  and exists(select 1 from ops.support_tickets t where t.id=ticket_id
    and t.organization_id=ticket_messages.organization_id
    and t.counterparty_org_id is not distinct from ticket_messages.counterparty_org_id
    and (not is_internal or (core.access_mode()='platform' and t.counterparty_org_id=core.current_org())))
);
drop policy cambiar on ops.ticket_messages;
drop policy borrar on ops.ticket_messages;

create unique index support_ticket_code on ops.support_tickets(code);
create index support_ticket_requester on ops.support_tickets(requester_id,id desc);
create index support_ticket_queue on ops.support_tickets(counterparty_org_id,status,first_response_due,id);
create index support_thread on ops.ticket_messages(ticket_id,id);
create index help_public_articles on ops.help_articles(id desc) where status='publicado';

create function ops.support_response_due(start_at timestamptz, allowance_minutes integer) returns timestamptz
language plpgsql stable strict set search_path='' as $$
declare
  work_date date := (start_at at time zone 'America/Caracas')::date;
  left_to_work interval := make_interval(mins => allowance_minutes);
  shift_start timestamptz;
  shift_end timestamptz;
begin
  if allowance_minutes < 1 or not isfinite(start_at) then
    raise exception 'Invalid support response allowance' using errcode='22023';
  end if;
  loop
    if extract(isodow from work_date)<=5 and not exists(select 1 from core.holidays where day=work_date) then
      shift_start := greatest(start_at,(work_date+time '08:00') at time zone 'America/Caracas');
      shift_end := (work_date+time '17:00') at time zone 'America/Caracas';
      if shift_start<shift_end then
        if left_to_work<=shift_end-shift_start then return shift_start+left_to_work; end if;
        left_to_work := left_to_work-(shift_end-shift_start);
      end if;
    end if;
    work_date := work_date+1;
  end loop;
end $$;
revoke execute on function ops.support_response_due(timestamptz,integer) from public;
grant execute on function ops.support_response_due(timestamptz,integer) to agd_app;
