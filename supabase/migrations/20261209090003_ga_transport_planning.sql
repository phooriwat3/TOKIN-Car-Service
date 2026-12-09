begin;

alter table public.fleet_assignment_days add column plan_version bigint not null default 0;
alter table public.vehicle_assignments add column planning_managed boolean not null default false;

create table public.transport_runs (
  id uuid primary key,
  service_date date not null references public.fleet_assignment_days,
  vehicle_id uuid not null references public.vehicles,
  start_time time not null,
  end_time time not null check(end_time>start_time),
  pickup text not null check(length(trim(pickup)) between 1 and 500),
  destination text not null check(length(trim(destination)) between 1 and 500),
  unit jsonb not null
);
create index transport_runs_service_date_idx on public.transport_runs(service_date);
create table public.transport_run_riders (
  passenger_key text primary key,
  run_id uuid not null references public.transport_runs on delete cascade,
  booking_id uuid not null references public.bookings on delete cascade,
  passenger_ref text not null,
  passenger_name text not null,
  seq integer not null
);
create index transport_run_riders_run_idx on public.transport_run_riders(run_id);
create index transport_run_riders_booking_idx on public.transport_run_riders(booking_id);
alter table public.transport_runs enable row level security;
alter table public.transport_run_riders enable row level security;
revoke all on public.transport_runs,public.transport_run_riders from public,anon,authenticated;

-- Preserve named passenger row identities. Earlier forms sometimes recorded just
-- a head count; each remaining seat gets a stable booking-scoped identity.
-- A dispatched booking and any trips sharing its passengers' booking groups
-- retain their manifests. Other runs on the same day remain editable.
create function public.planning_locked_runs(day date) returns table(id uuid)
language sql stable set search_path='' as $$
  with recursive locked(id) as (
    select r.id from public.transport_runs r join public.transport_run_riders p on p.run_id=r.id
      join public.bookings b on b.id=p.booking_id where r.service_date=day and b.status not in ('approved','assigned')
    union
    select other.run_id from locked l join public.transport_run_riders p on p.run_id=l.id
      join public.transport_run_riders other on other.booking_id=p.booking_id
  ) select id from locked
$$;

create function public.planning_passengers(day date) returns table (
  key text, booking_id uuid, booking_no text, name text, passenger_ref text,
  pickup text, destination text, start_time time, end_time time
) language sql stable set search_path='' as $$
  with eligible as (
    select b.* from public.bookings b left join public.vehicle_assignments a on a.booking_id=b.id
    where b.using_date=day and (b.status='approved' and a.id is null or b.status='assigned' and a.planning_managed)
      and public.fleet_trip_eligible(b) and not exists (select 1 from public.transport_run_riders pr join public.planning_locked_runs(day) l on l.id=pr.run_id where pr.booking_id=b.id)
  ), named as (
    select p.*,row_number() over(partition by p.booking_id order by p.seq,p.id)::integer as pos
    from public.booking_passengers p join eligible b on b.id=p.booking_id where b.request_type<>'overtime'
  )
  select e.id::text,b.id,b.booking_no,e.employee_name,e.employee_id,b.pickup_location,coalesce(nullif(e.bus_stop,''),b.destination),
    b.start_time,b.end_time from eligible b join public.overtime_employees e on e.booking_id=b.id
    where b.request_type='overtime' and e.transport_required
  union all
  select n.id::text,b.id,b.booking_no,n.name,'passenger:'||(n.pos-1),b.pickup_location,b.destination,b.start_time,b.end_time
    from eligible b join named n on n.booking_id=b.id
  union all
  select b.id::text||':'||pos,b.id,b.booking_no,case when pos=1 then coalesce(nullif(b.requester_name,''),'Passenger 1')
    else 'Passenger '||pos end,'passenger:'||(pos-1),b.pickup_location,b.destination,b.start_time,b.end_time
    from eligible b cross join lateral generate_series(1+(select count(*)::integer from named n where n.booking_id=b.id),b.num_passengers) pos
    where b.request_type<>'overtime'
$$;

create function public.planning_legacy_slots(day date) returns table(start_time time,end_time time,unit jsonb)
language sql stable set search_path='' as $$
  select b.start_time,b.end_time,u from public.vehicle_assignments a join public.bookings b on b.id=a.booking_id
    left join public.vehicles v on v.id=a.vehicle_id left join public.drivers d on d.id=a.driver_id
    cross join lateral jsonb_array_elements(case when a.vehicle_id is not null and jsonb_array_length(a.manual_transport_units)=0 then
      jsonb_build_array(jsonb_build_object('vehicleId',a.vehicle_id,'licensePlate',v.license_plate,'driverName',d.full_name,'driverPhone',d.phone))
      else a.manual_transport_units end) u
    where b.using_date=day and b.status in ('assigned','scheduled','in_progress') and not a.planning_managed
  union all
  select r.start_time,r.end_time,r.unit from public.transport_runs r join public.planning_locked_runs(day) l on l.id=r.id
    where exists(select 1 from public.transport_run_riders p join public.bookings b on b.id=p.booking_id
      where p.run_id=r.id and b.status in ('approved','assigned','scheduled','in_progress'))
$$;

create function public.ga_transport_planning(p_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform public.require_fleet_admin();
  if p_date is null then raise exception 'Select a service date.' using errcode='22023'; end if;
  return jsonb_build_object('serviceDate',p_date,'version',coalesce((select plan_version from public.fleet_assignment_days where service_date=p_date),0),
    'passengers',(select coalesce(jsonb_agg(jsonb_build_object('key',p.key,'bookingId',p.booking_id,'bookingNo',p.booking_no,
      'name',p.name,'pickup',p.pickup,'destination',p.destination,'startTime',to_char(p.start_time,'HH24:MI'),'endTime',to_char(p.end_time,'HH24:MI'))
      order by p.start_time,p.booking_no,p.key),'[]') from public.planning_passengers(p_date) p),
    'runs',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'vehicleId',r.vehicle_id,'startTime',to_char(r.start_time,'HH24:MI'),
      'endTime',to_char(r.end_time,'HH24:MI'),'pickup',r.pickup,'destination',r.destination,'driverName',r.unit->>'driverName',
      'driverPhone',r.unit->>'driverPhone','passengerKeys',(select jsonb_agg(passenger_key order by seq) from public.transport_run_riders where run_id=r.id))
      order by r.start_time,r.id),'[]') from public.transport_runs r where r.service_date=p_date and r.id not in(select id from public.planning_locked_runs(p_date))),
    'busy',(select coalesce(jsonb_agg(jsonb_build_object('vehicleId',s.unit->>'vehicleId','licensePlate',s.unit->>'licensePlate',
      'driverName',coalesce(s.unit->>'driverName',''),'startTime',to_char(s.start_time,'HH24:MI'),'endTime',to_char(s.end_time,'HH24:MI'))),'[]')
      from public.planning_legacy_slots(p_date) s));
end $$;

-- Both entry points serialize on the same service-day row. Only generated
-- projections can use planner-owned bookings through the legacy assignment API.
create function public.planning_booking_units(target uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_agg(u order by u->>'unitId') from (
    select r.unit||jsonb_build_object('startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),
      'pickup',r.pickup,'destination',r.destination,'employeeIds',jsonb_agg(p.passenger_ref order by p.seq),
      'passengerNames',jsonb_agg(p.passenger_name order by p.seq)) as u
    from public.transport_run_riders p join public.transport_runs r on r.id=p.run_id where p.booking_id=target group by r.id
  ) units
$$;

create function public.guard_planning_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare b public.bookings;
begin
  select * into strict b from public.bookings where id=new.booking_id;
  insert into public.fleet_assignment_days(service_date) values(b.using_date)
    on conflict(service_date) do update set service_date=excluded.service_date;
  if new.planning_managed then
    if new.vehicle_id is not null or new.driver_id is not null or new.manual_transport_units is distinct from public.planning_booking_units(new.booking_id) then
      raise exception 'Edit this trip in Transport Planning.' using errcode='22023';
    end if;
  elsif exists(select 1 from public.transport_run_riders p where p.booking_id=b.id) or
    exists(select 1 from public.transport_runs r cross join lateral jsonb_array_elements(new.manual_transport_units) u
      where r.service_date=b.using_date and r.start_time<b.end_time and b.start_time<r.end_time and public.fleet_units_conflict(r.unit,u)
      and exists(select 1 from public.transport_run_riders pr join public.bookings live on live.id=pr.booking_id
        where pr.run_id=r.id and live.status in ('approved','assigned','scheduled','in_progress'))) then
    raise exception 'Passenger, vehicle or driver already reserved in Transport Planning.' using errcode='23P01';
  end if;
  return new;
end $$;
create trigger validate_fleet_planning_guard before insert or update of vehicle_id,driver_id,manual_transport_units,planning_managed
  on public.vehicle_assignments for each row execute function public.guard_planning_assignment();

create or replace function public.check_fleet_trip_availability() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  target public.bookings;
  unit jsonb;
  occupied integer;
  seats integer;
  conflict boolean;
begin
  select * into strict target from public.bookings where id=new.booking_id;
  insert into public.fleet_assignment_days(service_date) values(target.using_date)
    on conflict(service_date) do update set service_date=excluded.service_date;
  if exists(select 1 from jsonb_array_elements(new.manual_transport_units) with ordinality a(unit,pos),
      jsonb_array_elements(new.manual_transport_units) with ordinality b(unit,pos)
    where a.pos<b.pos and public.fleet_units_conflict(a.unit,b.unit)) then
    raise exception 'Each vehicle and driver can appear only once.' using errcode='22023';
  end if;
  for unit in select value from jsonb_array_elements(new.manual_transport_units) loop
    -- The existing batch screen explicitly submits one vehicle and the same
    -- dispatch UUID for each booking. Only that exact group can share capacity.
    with overlapping_units as (
      select b.id,b.num_passengers,b.request_type,other,
        coalesce(jsonb_array_length(new.manual_transport_units)=1 and jsonb_array_length(existing.manual_transport_units)=1
          and public.fleet_batch_key(unit,target.id)=public.fleet_batch_key(other,b.id)
          and case when nullif(unit->>'vehicleId','') is not null and nullif(other->>'vehicleId','') is not null
            then unit->>'vehicleId'=other->>'vehicleId'
            else public.fleet_plate_key(unit->>'licensePlate')=public.fleet_plate_key(other->>'licensePlate') end
          and (nullif(trim(unit->>'driverName'),'') is null or nullif(trim(other->>'driverName'),'') is null or
            lower(trim(unit->>'driverName'))=lower(trim(other->>'driverName')))
          and (nullif(trim(unit->>'driverPhone'),'') is null or nullif(trim(other->>'driverPhone'),'') is null or
            trim(unit->>'driverPhone')=trim(other->>'driverPhone')),false) as shared_batch
      from public.vehicle_assignments existing join public.bookings b on b.id=existing.booking_id
      cross join lateral jsonb_array_elements(existing.manual_transport_units) other
      where not existing.planning_managed and b.id<>target.id and b.status in ('assigned','scheduled','in_progress') and b.using_date=target.using_date
        and b.start_time<target.end_time and target.start_time<b.end_time
        and (existing.vehicle_id=new.vehicle_id or existing.driver_id=new.driver_id or public.fleet_units_conflict(unit,other))
    )
    select coalesce(bool_or(not shared_batch),false),coalesce(sum(case when request_type='overtime'
      then jsonb_array_length(coalesce(other->'employeeIds','[]')) else num_passengers end),0)
      into conflict,occupied from overlapping_units;
    if conflict then
      raise exception 'Vehicle or driver is already assigned to an overlapping trip.' using errcode='23P01';
    end if;
    if occupied>0 and nullif(unit->>'vehicleId','') is not null then
      select capacity into seats from public.vehicles where id=(unit->>'vehicleId')::uuid;
      if occupied + (case when target.request_type='overtime' then jsonb_array_length(coalesce(unit->'employeeIds','[]'))
        else target.num_passengers end)>seats then
        raise exception 'Shared batch exceeds vehicle capacity.' using errcode='22023';
      end if;
    end if;
  end loop;
  return new;
end $$;

drop trigger validate_fleet_trip_availability on public.vehicle_assignments;
create trigger validate_fleet_trip_availability before insert or update of vehicle_id,driver_id,manual_transport_units
  on public.vehicle_assignments for each row when (not new.planning_managed) execute function public.check_fleet_trip_availability();

create function public.ga_save_transport_planning(p_plan jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  day date := (p_plan->>'serviceDate')::date;
  revision bigint;
  item jsonb;
  run_key uuid;
  roster public.vehicles;
  snapshot jsonb;
  previous_units jsonb;
  roster_rows jsonb;
  riders integer;
  starts time;
  ends time;
  driver text;
  phone text;
  company text;
  target uuid;
  projection jsonb;
  affected uuid[];
  frozen uuid[];
begin
  perform public.require_fleet_admin();
  if day is null or jsonb_typeof(p_plan->'runs') is distinct from 'array' then
    raise exception 'Invalid planning day or runs.' using errcode='22023';
  end if;
  -- Legacy assignment functions lock the booking before the day.
  perform b.id from public.bookings b where b.using_date=day and b.status in ('approved','assigned','scheduled','in_progress') order by b.id for update;
  insert into public.fleet_assignment_days(service_date) values(day) on conflict(service_date) do update set service_date=excluded.service_date
    returning plan_version into revision;
  if revision is distinct from (p_plan->>'version')::bigint then raise exception 'Planning changed. Reload the day.' using errcode='40001'; end if;
  select jsonb_agg(to_jsonb(p)) into roster_rows from public.planning_passengers(day) p;
  select coalesce(array_agg(id),'{}') into frozen from public.planning_locked_runs(day);
  select array_agg(distinct p.booking_id),jsonb_object_agg(r.id,r.unit) into affected,previous_units
    from public.transport_runs r join public.transport_run_riders p on p.run_id=r.id where r.service_date=day and r.id<>all(frozen);
  delete from public.transport_runs where service_date=day and id<>all(frozen);
  for item in select value from jsonb_array_elements(p_plan->'runs') loop
    run_key := (item->>'id')::uuid;
    if coalesce(item->>'startTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
      coalesce(item->>'endTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
      jsonb_typeof(item->'passengerKeys') is distinct from 'array' then raise exception 'Invalid trip times or passengers.' using errcode='22023'; end if;
    starts := (item->>'startTime')::time;
    ends := (item->>'endTime')::time;
    select * into roster from public.vehicles where id=(item->>'vehicleId')::uuid and is_active and deleted_at is null for share;
    if not found then raise exception 'Select an active vehicle.' using errcode='22023'; end if;
    riders := jsonb_array_length(item->'passengerKeys');
    if riders<1 or riders>roster.capacity then raise exception 'Select passengers within capacity or add another vehicle.' using errcode='22023'; end if;
    driver := trim(coalesce(item->>'driverName',''));
    phone := trim(coalesce(item->>'driverPhone',''));
    if length(driver)>160 or length(phone)>40 or (driver='' and phone<>'') then raise exception 'Invalid driver details.' using errcode='22023'; end if;
    snapshot := previous_units->run_key::text;
    if (snapshot->>'vehicleId') is distinct from roster.id::text then
      select p.company_name into company from public.fleet_vehicle_details d join public.fleet_providers p on p.id=d.provider_id where d.vehicle_id=roster.id;
      snapshot := jsonb_build_object('unitId',run_key,'vehicleId',roster.id,'licensePlate',roster.license_plate,'vehicleType',roster.vehicle_type,
        'brand',roster.brand,'contractorName',company);
    end if;
    snapshot := snapshot || jsonb_build_object('driverName',driver,'driverPhone',phone);
    if exists(select 1 from public.planning_legacy_slots(day) s where s.start_time<ends and starts<s.end_time and public.fleet_units_conflict(snapshot,s.unit))
      or exists(select 1 from public.transport_runs r where r.service_date=day and r.id<>all(frozen) and r.start_time<ends and starts<r.end_time and public.fleet_units_conflict(snapshot,r.unit)) then
      raise exception 'Vehicle or driver has an overlapping trip.' using errcode='23P01';
    end if;
    insert into public.transport_runs(id,service_date,vehicle_id,start_time,end_time,pickup,destination,unit)
      values(run_key,day,roster.id,starts,ends,trim(item->>'pickup'),trim(item->>'destination'),snapshot);
    insert into public.transport_run_riders(passenger_key,run_id,booking_id,passenger_ref,passenger_name,seq)
      select k,run_key,(p->>'booking_id')::uuid,p->>'passenger_ref',p->>'name',ord from jsonb_array_elements_text(item->'passengerKeys') with ordinality keys(k,ord)
        join jsonb_array_elements(roster_rows) p on p->>'key'=k;
    if (select count(*) from public.transport_run_riders where run_id=run_key)<>riders then raise exception 'Passenger unavailable.' using errcode='22023'; end if;
  end loop;
  for target in select unnest(affected) union select p.booking_id from public.transport_run_riders p join public.transport_runs r on r.id=p.run_id where r.service_date=day and r.id<>all(frozen) loop
    if (select count(*) from jsonb_array_elements(roster_rows) p where p->>'booking_id'=target::text) =
       (select count(*) from public.transport_run_riders where booking_id=target) and exists(select 1 from public.transport_run_riders where booking_id=target) then
      projection := public.planning_booking_units(target);
      insert into public.vehicle_assignments(booking_id,assigned_by,manual_transport_units,planning_managed)
        values(target,auth.uid(),projection,true) on conflict(booking_id) do update set manual_transport_units=excluded.manual_transport_units,
        assigned_by=excluded.assigned_by,assigned_at=now(),driver_accepted=false,driver_accepted_at=null
        where vehicle_assignments.planning_managed and vehicle_assignments.manual_transport_units is distinct from excluded.manual_transport_units;
      update public.bookings set status='assigned',updated_at=now() where id=target and status='approved';
    else
      delete from public.vehicle_assignments where booking_id=target and planning_managed;
      update public.bookings set status='approved',updated_at=now() where id=target and status='assigned';
    end if;
  end loop;
  update public.fleet_assignment_days set plan_version=plan_version+1 where service_date=day;
  return public.ga_transport_planning(day);
end $$;

-- Cancellation preserves the existing assignment snapshot for the cancellation
-- workflow, while releasing the passenger and any newly empty vehicle run.
create function public.guard_reserved_vehicle() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.transport_runs r join public.transport_run_riders pr on pr.run_id=r.id
    join public.bookings b on b.id=pr.booking_id where r.vehicle_id=new.id and r.service_date >= (now() at time zone 'Asia/Bangkok')::date
    and b.status in ('approved','assigned','scheduled','in_progress') group by r.id
    having not new.is_active or new.deleted_at is not null or count(*)>new.capacity) then
    raise exception 'Reassign reserved passengers in Transport Planning before reducing capacity or archiving this vehicle.' using errcode='22023';
  end if;
  return new;
end $$;
create trigger guard_reserved_vehicle before update of capacity,is_active,deleted_at on public.vehicles for each row
  when (new.capacity<old.capacity or (old.is_active and not new.is_active) or (old.deleted_at is null and new.deleted_at is not null))
  execute function public.guard_reserved_vehicle();
revoke all on function public.guard_reserved_vehicle() from public,anon,authenticated;

create function public.release_planning_booking() returns trigger
language plpgsql security definer set search_path='' as $$
declare run_ids uuid[];
begin
  select array_agg(distinct run_id) into run_ids from public.transport_run_riders where booking_id=old.id;
  if run_ids is not null then
    update public.fleet_assignment_days set plan_version=plan_version+1 where service_date=old.using_date;
    delete from public.transport_run_riders where booking_id=old.id;
    delete from public.transport_runs r where r.id=any(run_ids) and not exists(select 1 from public.transport_run_riders p where p.run_id=r.id);
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger release_planning_booking_cancel before update of status on public.bookings for each row
  when (new.status='cancelled' and old.status<>new.status) execute function public.release_planning_booking();
create trigger release_planning_booking_delete before delete on public.bookings for each row execute function public.release_planning_booking();

revoke all on function public.planning_locked_runs(date),public.planning_booking_units(uuid),public.release_planning_booking()
  from public,anon,authenticated;

revoke all on function public.planning_passengers(date),public.planning_legacy_slots(date),public.guard_planning_assignment(),
  public.ga_transport_planning(date),public.ga_save_transport_planning(jsonb) from public,anon,authenticated;
grant execute on function public.ga_transport_planning(date),public.ga_save_transport_planning(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
