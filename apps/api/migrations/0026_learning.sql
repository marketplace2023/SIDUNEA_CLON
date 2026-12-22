alter table lms.cohorts add column listing_id uuid unique references market.listings(id);
alter table lms.enrollments
  add column seller_order_id uuid references market.seller_orders(id),
  add unique (id,organization_id,course_version_id),
  add unique (seller_order_id,cohort_id),
  drop constraint enrollments_user_id_cohort_id_key;
create unique index one_enrollment on lms.enrollments(user_id,cohort_id) where status<>'cancelada';
create index enrolled_by_cohort on lms.enrollments(cohort_id);
alter table lms.lessons add unique(id,organization_id,course_version_id);

create table lms.learning_progress (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  enrollment_id uuid not null,
  lesson_id uuid not null,
  seconds integer not null default 0 check(seconds>=0),
  completed_at timestamptz,
  unique(enrollment_id,lesson_id),
  foreign key(enrollment_id,organization_id,course_version_id) references lms.enrollments(id,organization_id,course_version_id),
  foreign key(lesson_id,organization_id,course_version_id) references lms.lessons(id,organization_id,course_version_id)
);
select core.register_table('lms.learning_progress','bilateral');
drop policy borrar on lms.learning_progress;
drop policy crear on lms.learning_progress;
drop policy cambiar on lms.learning_progress;
create policy alumno on lms.learning_progress for all to agd_app using (
  exists(select from lms.enrollments e where e.id=enrollment_id and e.user_id=core.current_user_id()
         and e.status in ('activa','completada'))
) with check (
  exists(select from lms.enrollments e where e.id=enrollment_id and e.user_id=core.current_user_id() and e.status='activa')
);
revoke delete on lms.learning_progress from agd_app;

-- La reserva comercial cuenta desde la confirmación, incluso si el worker aún no ha creado la solicitud.
create index course_order_items on market.order_items(listing_id,seller_order_id) where executor='lms';
create view lms.pending_seats with (security_invoker=true) as
select g.id cohort_id,s.id seller_order_id,s.created_by user_id
from lms.cohorts g join market.order_items i on i.listing_id=g.listing_id and i.executor='lms'
join market.seller_orders s on s.id=i.seller_order_id and s.organization_id=g.organization_id
left join lms.enrollments e on e.seller_order_id=s.id and e.cohort_id=g.id
where g.organization_id=core.current_org() and s.status<>'cancelado' and (e.id is null or e.status='solicitada');
grant select on lms.pending_seats to agd_app;

-- Marketplace llama estas funciones en la transacción del subpedido bajo el contexto del vendedor.
create function lms.reserve_course(p_listing uuid,p_student uuid) returns boolean
language plpgsql as $$
declare g uuid;
begin
  select c.id into g from lms.cohorts c join lms.course_versions v on v.id=c.course_version_id
  where c.listing_id=p_listing and c.organization_id=core.current_org() and v.status='publicada'
    and c.ends_on>=(now() at time zone 'America/Caracas')::date
  for share of v for update of c;
  if g is null or exists(select from lms.enrollments where cohort_id=g and user_id=p_student and status<>'cancelada')
    or exists(select from lms.pending_seats where cohort_id=g and user_id=p_student) then
    return false;
  end if;
  update lms.cohorts set enrolled=enrolled+1 where id=g and enrolled<capacity;
  return found;
end $$;
create function lms.cancel_course_order(p_order uuid) returns void
language plpgsql as $$
begin
  update lms.cohorts c set enrolled=enrolled-1
  from market.order_items i join market.seller_orders s on s.id=i.seller_order_id
  where i.seller_order_id=p_order and i.executor='lms' and i.listing_id=c.listing_id
    and c.organization_id=core.current_org() and s.organization_id=c.organization_id and s.status='cancelado';
  update lms.enrollments set status='cancelada' where organization_id=core.current_org()
    and seller_order_id=p_order and exists(select from market.seller_orders where id=p_order and status='cancelado');
end $$;
revoke all on function lms.reserve_course(uuid,uuid),lms.cancel_course_order(uuid) from public;
grant execute on function lms.reserve_course(uuid,uuid),lms.cancel_course_order(uuid) to agd_app;
