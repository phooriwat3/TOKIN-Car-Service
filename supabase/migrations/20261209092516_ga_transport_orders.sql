begin;

-- Existing runs retain only the provider label. Record an ID when the
-- historical label identifies the current provider unambiguously. An unresolved
-- binding requires an explicit replan before the run can be disclosed.
update public.transport_runs r set unit=r.unit||(
  select case when (r.unit->>'contractorName') is not distinct from p.company_name
    and (p.id is null or (select count(*) from public.fleet_providers same where same.company_name=p.company_name)=1)
    then jsonb_build_object('providerId',p.id) else '{"providerBindingUnknown":true}'::jsonb end
  from public.vehicles v left join public.fleet_vehicle_details d on d.vehicle_id=v.id
    left join public.fleet_providers p on p.id=d.provider_id where v.id=r.vehicle_id
);

create function public.snapshot_planning_run_provider() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  provider uuid;
  company text;
begin
  -- Editing an existing run copies its saved unit across the day replacement.
  if new.unit ? 'providerId' or new.unit ? 'providerBindingUnknown' then return new; end if;
  select d.provider_id into provider from public.fleet_vehicle_details d where d.vehicle_id=new.vehicle_id for share;
  if provider is not null then select p.company_name into company from public.fleet_providers p where p.id=provider for share; end if;
  if company is distinct from new.unit->>'contractorName' then
    raise exception 'Vehicle provider changed. Reload and save the run again.' using errcode='40001';
  end if;
  new.unit:=new.unit||jsonb_build_object('providerId',provider);
  return new;
end $$;
create trigger snapshot_planning_run_provider before insert on public.transport_runs
  for each row execute function public.snapshot_planning_run_provider();
revoke all on function public.snapshot_planning_run_provider() from public,anon,authenticated;

create table public.transport_orders (
  id uuid primary key default gen_random_uuid(),
  service_date date not null,
  plan_version bigint not null,
  kind text not null check(kind in ('provider','employee')),
  selection_key text not null unique,
  passenger_key text,
  run_ids uuid[] not null,
  recipient_id uuid,
  recipient_label text not null,
  body text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  handed_off_by uuid references public.profiles(id) on delete set null,
  handed_off_at timestamptz,
  outbox_id uuid unique references public.workflow_outbox(id)
);
create index transport_orders_day_idx on public.transport_orders(service_date,created_at desc);
alter table public.transport_orders enable row level security;
revoke all on public.transport_orders from public,anon,authenticated;

create function public.transport_order_json(o public.transport_orders) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',o.id,'serviceDate',o.service_date,'version',o.plan_version,'kind',o.kind,'recipient',o.recipient_label,
    'status',case when o.id is null then 'preview' when o.handed_off_at is not null then 'handed_off' when o.kind='provider' then 'prepared'
      when e.status='delivered' then 'accepted' when e.status='dead_letter' then 'failed' when e.status='failed' or e.attempt_count>1 then 'retrying'
      else 'queued' end,'createdAt',o.created_at,'body',o.body,'runIds',o.run_ids)
  from (values(1)) anchor(n) left join public.workflow_outbox e on e.id=o.outbox_id
$$;
create function public.ga_transport_orders(p_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform public.require_fleet_admin();
  if p_date is null then raise exception 'Select a service date.' using errcode='22023'; end if;
  return (select coalesce(jsonb_agg(public.transport_order_json(o) order by o.created_at desc,o.id),'[]') from public.transport_orders o where o.service_date=p_date);
end $$;

create function public.transport_order_label(label text) returns text
language sql immutable strict set search_path='' as $$
  select trim(regexp_replace(label,'[[:cntrl:][:space:]]+',' ','g'))
$$;

-- Free-text passenger names and submitted email fields never identify an inbox.
-- Linked passenger profiles come from the GA roster. OT identity is the stable
-- employee number. The synthetic first seat is the authenticated booking owner.
create function public.transport_notice_recipient(rider public.transport_run_riders)
returns table(recipient_id uuid,display_name text,inbox text) language plpgsql set search_path='' as $$
declare
  b public.bookings;
  profile_id uuid;
  ot_number text;
begin
  select * into strict b from public.bookings where id=rider.booking_id;
  if b.request_type='overtime' then
    select e.employee_id into ot_number from public.overtime_employees e where e.id::text=rider.passenger_key and e.booking_id=b.id and e.transport_required for share;
    if ot_number is not null then
      select p.id into profile_id from public.profiles p where p.employee_id=ot_number for share;
    end if;
  else
    select p.employee_profile_id into profile_id from public.booking_passengers p where p.id::text=rider.passenger_key and p.booking_id=b.id for share;
    if profile_id is null and rider.passenger_key=b.id::text||':1' then profile_id:=b.requester_id; end if;
  end if;
  if profile_id is not null then
    return query select p.id,p.full_name,p.email from public.profiles p where p.id=profile_id and p.is_active for share;
  end if;
end $$;

create function public.ga_transport_order(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  action text := p_command->>'action';
  day date := (p_command->>'serviceDate')::date;
  revision bigint := (p_command->>'version')::bigint;
  current_version bigint;
  chosen uuid[];
  total int;
  rider_key text := nullif(p_command->>'passengerKey','');
  recipient_mail text;
  recipient_id uuid;
  recipient_label text;
  provider_count int;
  has_internal boolean;
  selection text;
  rider public.transport_run_riders;
  booking_no text;
  snapshot public.transport_orders;
  existing public.transport_orders;
  run_body text;
  event_id uuid;
begin
  perform public.require_fleet_admin();
  if day is null or revision is null or coalesce(action,'') not in ('preview','confirm','handoff')
    or coalesce(p_command->>'kind','') not in ('provider','employee') or jsonb_typeof(p_command->'runIds') is distinct from 'array'
    or (action<>'preview' and p_command->'confirmed' is distinct from 'true'::jsonb) then
    raise exception 'Select saved runs and explicitly confirm the action.' using errcode='22023';
  end if;
  select array_agg(distinct id order by id),count(*) into chosen,total from (
    select value::uuid as id from jsonb_array_elements_text(p_command->'runIds')) ids;
  if total=0 or cardinality(chosen)<>total or array_position(chosen,null) is not null then
    raise exception 'Select distinct vehicle runs.' using errcode='22023';
  end if;
  perform b.id from public.bookings b where exists(select 1 from public.transport_run_riders p where p.booking_id=b.id and p.run_id=any(chosen))
    order by b.id for share;
  if action='preview' then
    select plan_version into current_version from public.fleet_assignment_days where service_date=day for share;
  else
    select plan_version into current_version from public.fleet_assignment_days where service_date=day for update;
  end if;
  if revision is distinct from current_version then raise exception 'Planning changed. Reload and preview again.' using errcode='40001'; end if;
  if (select count(*) from public.transport_runs r where r.id=any(chosen) and r.service_date=day)<>total
    or exists(select 1 from public.transport_run_riders p join public.bookings b on b.id=p.booking_id where p.run_id=any(chosen)
      and (b.status not in ('approved','assigned','scheduled') or not public.fleet_trip_eligible(b))) then
    raise exception 'The selected runs are no longer eligible.' using errcode='22023';
  end if;
  snapshot.kind:=p_command->>'kind';
  snapshot.plan_version:=revision;
  snapshot.run_ids:=chosen;
  snapshot.service_date:=day;
  if snapshot.kind='employee' then
    if total<>1 or rider_key is null or action='handoff' then raise exception 'Select one run and one eligible employee.' using errcode='22023'; end if;
    select * into rider from public.transport_run_riders where run_id=chosen[1] and passenger_key=rider_key;
    if not found then raise exception 'Passenger is not in this run.' using errcode='22023'; end if;
    select r.recipient_id,r.display_name,r.inbox into recipient_id,recipient_label,recipient_mail from public.transport_notice_recipient(rider) r;
    if recipient_id is null or recipient_mail is null or trim(recipient_mail) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
      raise exception 'Passenger has no verified active employee recipient.' using errcode='22023';
    end if;
    select b.booking_no into booking_no from public.bookings b where b.id=rider.booking_id;
  else
    if rider_key is not null then raise exception 'Passenger selection is only for an employee notice.' using errcode='22023'; end if;
    perform v.id from public.vehicles v join public.transport_runs r on r.vehicle_id=v.id where r.id=any(chosen) order by v.id for share of v;
    perform d.vehicle_id from public.fleet_vehicle_details d join public.transport_runs r on r.vehicle_id=d.vehicle_id where r.id=any(chosen) for share of d;
    if exists(select 1 from public.transport_runs r left join public.fleet_vehicle_details d on d.vehicle_id=r.vehicle_id
      where r.id=any(chosen) and (not (r.unit ? 'providerId') or r.unit->>'providerId' is distinct from d.provider_id::text)) then
      raise exception 'The vehicle provider differs from the saved run. Replan before preparing or sharing an order.' using errcode='22023';
    end if;
    select count(distinct d.provider_id),bool_or(d.provider_id is null),(array_agg(d.provider_id order by d.provider_id))[1]
      into provider_count,has_internal,recipient_id from public.transport_runs r left join public.fleet_vehicle_details d on d.vehicle_id=r.vehicle_id where r.id=any(chosen);
    if has_internal then
      if total<>1 or action='handoff' then raise exception 'Internal transport supports one run and has no provider handoff.' using errcode='22023'; end if;
      recipient_label:='Internal transport';
    elsif provider_count=1 then
      select company_name into recipient_label from public.fleet_providers where id=recipient_id and active for share;
      if not found then raise exception 'An active provider is required.' using errcode='22023'; end if;
    else raise exception 'Select runs for one service provider.' using errcode='22023'; end if;
  end if;
  snapshot.recipient_label:=public.transport_order_label(recipient_label);
  snapshot.recipient_id:=recipient_id;
  select string_agg(
    to_char(r.start_time,'HH24:MI')||' - '||to_char(r.end_time,'HH24:MI')||E'\nVehicle: '||public.transport_order_label(r.unit->>'licensePlate')||
    ' ('||public.transport_order_label(r.unit->>'vehicleType')||')'||E'\nPickup: '||public.transport_order_label(r.pickup)||
    E'\nDestination: '||public.transport_order_label(r.destination)||
    case when nullif(r.unit->>'driverName','') is not null then E'\nDriver: '||public.transport_order_label(r.unit->>'driverName')||
      case when snapshot.kind='provider' then coalesce(' ('||nullif(public.transport_order_label(r.unit->>'driverPhone'),'')||')','') else '' end else E'\nDriver: Pending' end||
    case when snapshot.kind='employee' then E'\nPassenger: '||snapshot.recipient_label
      else (select format(E'\nPassengers (%s): %s',count(*),string_agg(public.transport_order_label(p.passenger_name),', ' order by p.seq))
        from public.transport_run_riders p where p.run_id=r.id) end,
    E'\n\n' order by r.start_time,r.id) into run_body from public.transport_runs r where r.id=any(chosen);
  snapshot.body:=case when snapshot.kind='provider' then 'Transport order' else 'Your transport notice' end||' - '||day::text||
    E'\n'||snapshot.recipient_label||E'\n\n'||run_body||E'\n\nPlease meet at the listed pickup point at the scheduled time.';
  selection:=encode(extensions.digest(jsonb_build_array(day,revision,snapshot.kind,chosen,rider_key)::text,'sha256'),'hex');
  if action='preview' then return public.transport_order_json(snapshot); end if;
  if action='confirm' and (snapshot.body is distinct from p_command->>'expectedBody' or snapshot.recipient_label is distinct from p_command->>'expectedRecipient') then
    raise exception 'Preview changed. Review the current order before confirming.' using errcode='40001';
  end if;
  select * into existing from public.transport_orders where selection_key=selection for update;
  if found then
    if existing.body is distinct from snapshot.body or existing.recipient_id is distinct from recipient_id or existing.recipient_label is distinct from snapshot.recipient_label then
      raise exception 'Recipient or trip details changed. Save a new plan revision before confirming.' using errcode='40001';
    end if;
    if action='handoff' then
      if existing.id is distinct from (p_command->>'orderId')::uuid then raise exception 'Select this prepared order.' using errcode='22023'; end if;
      if existing.handed_off_at is null then
        update public.transport_orders set handed_off_by=auth.uid(),handed_off_at=clock_timestamp() where id=existing.id returning * into existing;
      end if;
    end if;
    return public.transport_order_json(existing);
  end if;
  if action='handoff' then raise exception 'Prepare the order before recording handoff.' using errcode='22023'; end if;
  snapshot.id:=gen_random_uuid();
  if snapshot.kind='employee' then
    insert into public.workflow_outbox(event_type,deduplication_key,payload,correlation_id)
      values('assignment.confirmed','transport-order:'||selection,jsonb_build_object('schemaVersion',1,'audience','requester',
        'event','assignment.confirmed','transportOrderId',snapshot.id,'requestId',rider.booking_id,'requestNo',booking_no,'recipient',jsonb_build_object('email',lower(trim(recipient_mail))),
        'adaptiveCard',jsonb_build_object('type','AdaptiveCard','version','1.4','body',jsonb_build_array(
          jsonb_build_object('type','TextBlock','text',snapshot.body,'wrap',true)))),gen_random_uuid()) returning id into event_id;
  end if;
  insert into public.transport_orders(id,service_date,plan_version,kind,selection_key,passenger_key,run_ids,recipient_id,recipient_label,body,created_by,outbox_id)
    values(snapshot.id,day,revision,snapshot.kind,selection,rider_key,chosen,recipient_id,snapshot.recipient_label,snapshot.body,auth.uid(),event_id) returning * into existing;
  return public.transport_order_json(existing);
end $$;
-- This is a worker preflight for the currently claimed attempt, including retries.
-- A stale plan or a removed/readdressed employee cannot authorize delivery.
create function public.authorize_transport_notice_delivery(p_outbox_id uuid,p_worker_id uuid,p_attempt_no integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  o public.transport_orders;
  recipient record;
  rider public.transport_run_riders;
  event public.workflow_outbox;
begin
  select * into event from public.workflow_outbox where id=p_outbox_id and status='processing' and locked_by=p_worker_id
    and attempt_count=p_attempt_no and event_type='assignment.confirmed' for share;
  if not found then return false; end if;
  select * into o from public.transport_orders where outbox_id=event.id and kind='employee';
  if not found or event.payload->>'transportOrderId' is distinct from o.id::text then return false; end if;
  select p.* into rider from public.transport_run_riders p join public.transport_runs r on r.id=p.run_id
    join public.fleet_assignment_days f on f.service_date=r.service_date join public.bookings b on b.id=p.booking_id
    where p.passenger_key=o.passenger_key and p.run_id=o.run_ids[1] and f.service_date=o.service_date and f.plan_version=o.plan_version
      and b.status in ('approved','assigned','scheduled') and public.fleet_trip_eligible(b);
  if not found then return false; end if;
  select * into recipient from public.transport_notice_recipient(rider);
  return found and recipient.recipient_id is not distinct from o.recipient_id
    and lower(trim(recipient.inbox)) is not distinct from event.payload#>>'{recipient,email}'
    and public.transport_order_label(recipient.display_name) is not distinct from o.recipient_label;
end $$;
revoke all on function public.authorize_transport_notice_delivery(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.authorize_transport_notice_delivery(uuid,uuid,integer) to service_role;

revoke all on function public.transport_order_json(public.transport_orders),public.transport_order_label(text),public.transport_notice_recipient(public.transport_run_riders),
  public.ga_transport_orders(date),public.ga_transport_order(jsonb) from public,anon,authenticated;
grant execute on function public.ga_transport_orders(date),public.ga_transport_order(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
