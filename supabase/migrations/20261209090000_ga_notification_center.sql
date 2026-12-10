begin;

create table public.ga_notification_reads (
  admin_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid not null references public.workflow_outbox(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (admin_id, event_id)
);
alter table public.ga_notification_reads enable row level security;
revoke all on public.ga_notification_reads from public, anon, authenticated;

create index workflow_outbox_ga_history_idx on public.workflow_outbox (created_at desc, id desc)
  where event_type in ('admin.request_ready', 'admin.workflow_exception') and booking_id is not null;

create function public.ga_notification_history(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if public.app_role() is distinct from 'admin' then raise insufficient_privilege; end if;
  if p_page is null or p_page < 0 then raise invalid_parameter_value; end if;
  with events as (
    select e.id, e.booking_id, b.booking_no, e.event_type, e.created_at, e.status as delivery_status, r.read_at
    from public.workflow_outbox e
    join public.bookings b on b.id = e.booking_id
    left join public.ga_notification_reads r on r.event_id = e.id and r.admin_id = auth.uid()
    where e.event_type in ('admin.request_ready', 'admin.workflow_exception')
  ), page_rows as (
    select * from events order by created_at desc, id desc limit 25 offset (p_page::bigint * 25)
  )
  select jsonb_build_object('total', count(*), 'unread', count(*) filter (where read_at is null),
    'items', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id desc) from page_rows p), '[]'::jsonb))
  into result from events;
  return result;
end;
$$;

create function public.set_ga_notification_read(p_event_id uuid, p_read boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.app_role() is distinct from 'admin' then raise insufficient_privilege; end if;
  if p_read is null or not exists (select 1 from public.workflow_outbox
    where id = p_event_id and booking_id is not null and event_type in ('admin.request_ready', 'admin.workflow_exception'))
    then raise invalid_parameter_value; end if;
  if p_read then
    insert into public.ga_notification_reads(admin_id,event_id) values (auth.uid(),p_event_id)
    on conflict do nothing;
  else
    delete from public.ga_notification_reads where admin_id = auth.uid() and event_id = p_event_id;
  end if;
end;
$$;
revoke all on function public.ga_notification_history(integer), public.set_ga_notification_read(uuid,boolean) from public, anon;
grant execute on function public.ga_notification_history(integer), public.set_ga_notification_read(uuid,boolean) to authenticated;
commit;
