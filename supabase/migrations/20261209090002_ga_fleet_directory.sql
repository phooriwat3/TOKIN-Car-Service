begin;

create table public.fleet_providers (
  id uuid primary key default gen_random_uuid(),
  company_name text not null check (length(trim(company_name)) between 1 and 160),
  contact_number text check (length(contact_number) <= 40),
  active boolean not null default true
);
alter table public.fleet_providers enable row level security;
revoke all on public.fleet_providers from public,anon,authenticated;

-- The original vehicle catalog is readable by every signed-in user. Keep GA contact
-- and provider details behind the fleet RPCs while retaining the original vehicle ID.
create table public.fleet_vehicle_details (
  vehicle_id uuid primary key references public.vehicles(id) on delete cascade,
  ownership text not null check (ownership in ('company','regular_hire','temporary')),
  provider_id uuid references public.fleet_providers(id),
  contact_number text check (length(contact_number) <= 40)
);
alter table public.fleet_vehicle_details enable row level security;
revoke all on public.fleet_vehicle_details from public,anon,authenticated;
create index fleet_vehicle_provider_idx on public.fleet_vehicle_details(provider_id);

-- Keep distinct pre-existing rows and their references when legacy plates differ
-- only in case, spacing or hyphens. Exceptions can leave a collision group but
-- no insert or rename can join one, including via the legacy vehicle editor.
create function public.fleet_plate_key(plate text) returns text
language sql immutable strict parallel safe set search_path='' as $$
  select upper(regexp_replace(plate,'[[:space:]-]+','','g'))
$$;
alter table public.vehicles add column legacy_plate_collision boolean not null default false;
update public.vehicles v set legacy_plate_collision=true where public.fleet_plate_key(v.license_plate) in
  (select public.fleet_plate_key(license_plate) from public.vehicles group by 1 having count(*)>1);
create unique index vehicles_normalized_plate_uidx on public.vehicles (public.fleet_plate_key(license_plate))
  where not legacy_plate_collision;
create index vehicles_legacy_plate_idx on public.vehicles (public.fleet_plate_key(license_plate))
  where legacy_plate_collision;
create function public.guard_fleet_plate() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.license_plate=old.license_plate then
    new.legacy_plate_collision := old.legacy_plate_collision;
    return new;
  end if;
  new.legacy_plate_collision := false;
  if exists(select 1 from public.vehicles v where v.legacy_plate_collision
    and public.fleet_plate_key(v.license_plate)=public.fleet_plate_key(new.license_plate) and v.id<>new.id) then
    raise exception 'Plate is already registered.' using errcode='23505';
  end if;
  return new;
end $$;
revoke all on function public.guard_fleet_plate() from public,anon,authenticated;
create trigger guard_fleet_plate before insert or update on public.vehicles for each row execute function public.guard_fleet_plate();

create function public.require_fleet_admin() returns void
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.profiles where id=auth.uid() and role='admin' and is_active for share;
  if not found or (auth.jwt()->>'exp')::numeric <= extract(epoch from clock_timestamp()) then
    raise exception 'Active administrator session required.' using errcode='42501';
  end if;
end $$;
revoke all on function public.require_fleet_admin() from public,anon,authenticated;

create function public.fleet_provider_json(p public.fleet_providers) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('id',p.id,'companyName',p.company_name,'contactNumber',p.contact_number,'active',p.active)
$$;
create function public.fleet_vehicle_json(v public.vehicles,d public.fleet_vehicle_details) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('id',v.id,'licensePlate',v.license_plate,'vehicleType',v.vehicle_type,'capacity',v.capacity,
    'ownership',coalesce(d.ownership,'company'),'providerId',d.provider_id,'contactNumber',d.contact_number,
    'active',v.is_active and v.deleted_at is null)
$$;
revoke all on function public.fleet_provider_json(public.fleet_providers),
  public.fleet_vehicle_json(public.vehicles,public.fleet_vehicle_details) from public,anon,authenticated;

create function public.ga_fleet_directory() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform public.require_fleet_admin();
  return jsonb_build_object('vehicles',(select coalesce(jsonb_agg(public.fleet_vehicle_json(v,d) order by v.license_plate,v.id),'[]')
    from public.vehicles v left join public.fleet_vehicle_details d on d.vehicle_id=v.id),
    'providers',(select coalesce(jsonb_agg(public.fleet_provider_json(p) order by p.company_name,p.id),'[]') from public.fleet_providers p),
    'previousVehicles',(with trip_units as (
      select u->>'licensePlate' as plate,u->>'vehicleType' as vehicle_type,u->>'vehicleId' as vehicle_id,a.assigned_at as used_at
        from public.vehicle_assignments a cross join lateral jsonb_array_elements(a.manual_transport_units) u
      union all
      select u->>'licensePlate',u->>'vehicleType',u->>'vehicleId',a.archived_at
        from public.archived_bookings a cross join lateral jsonb_array_elements(
          case when jsonb_typeof(a.assignment->'manual_transport_units')='array'
            then a.assignment->'manual_transport_units' else '[]' end) u
      union all
      select a.assignment#>>'{vehicle,license_plate}',a.assignment#>>'{vehicle,vehicle_type}',
        a.assignment#>>'{vehicle,id}',a.archived_at from public.archived_bookings a where a.assignment#>>'{vehicle,id}' is not null
    ), past_units as (
      select plate,vehicle_type,used_at from trip_units
      union all
      select license_plate,vehicle_type,last_used_at from public.transport_unit_memories
    ), recent as (
      select distinct on(public.fleet_plate_key(plate)) trim(plate) as plate,trim(vehicle_type) as vehicle_type
        from past_units where nullif(public.fleet_plate_key(plate),'') is not null and nullif(trim(vehicle_type),'') is not null
          and not exists(select 1 from public.vehicles v where public.fleet_plate_key(v.license_plate)=public.fleet_plate_key(past_units.plate))
          and not exists(select 1 from trip_units t join public.vehicles v on v.id::text=t.vehicle_id
            where public.fleet_plate_key(t.plate)=public.fleet_plate_key(past_units.plate))
        order by public.fleet_plate_key(plate),used_at desc,plate,vehicle_type
    ) select coalesce(jsonb_agg(jsonb_build_object('licensePlate',plate,'vehicleType',vehicle_type) order by plate),'[]') from recent));
end $$;

create function public.ga_save_fleet_provider(p_provider jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  saved public.fleet_providers;
  provider_id uuid;
  name text;
  contact text;
  enabled boolean;
begin
  perform public.require_fleet_admin();
  provider_id := (p_provider->>'id')::uuid;
  if provider_id is not null then
    select * into saved from public.fleet_providers where id=provider_id for update;
    if not found then raise exception 'Provider not found.' using errcode='P0002'; end if;
  end if;
  name := trim(coalesce(p_provider->>'companyName',saved.company_name));
  contact := case when p_provider ? 'contactNumber' then nullif(trim(p_provider->>'contactNumber'),'') else saved.contact_number end;
  enabled := coalesce((p_provider->>'active')::boolean,saved.active,true);
  if coalesce(length(name),0) not between 1 and 160 or length(contact)>40 then
    raise exception 'Invalid provider name or contact.' using errcode='22023';
  end if;
  if provider_id is null then
    insert into public.fleet_providers(company_name,contact_number,active) values(name,contact,enabled) returning * into saved;
  else
    update public.fleet_providers set company_name=name,contact_number=contact,active=enabled where id=provider_id returning * into saved;
  end if;
  return public.fleet_provider_json(saved);
end $$;

create function public.ga_save_fleet_vehicle(p_vehicle jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  saved public.vehicles;
  detail public.fleet_vehicle_details;
  roster_id uuid;
  provider uuid;
  plate text;
  kind text;
  seats integer;
  class text;
  contact text;
  enabled boolean;
begin
  perform public.require_fleet_admin();
  roster_id := (p_vehicle->>'id')::uuid;
  if roster_id is not null then
    select * into saved from public.vehicles where id=roster_id for update;
    if not found then raise exception 'Vehicle not found.' using errcode='P0002'; end if;
    select * into detail from public.fleet_vehicle_details where vehicle_id=roster_id;
  end if;
  plate := trim(coalesce(p_vehicle->>'licensePlate',saved.license_plate));
  kind := coalesce(p_vehicle->>'vehicleType',saved.vehicle_type);
  seats := coalesce((p_vehicle->>'capacity')::integer,saved.capacity);
  class := coalesce(p_vehicle->>'ownership',detail.ownership,'company');
  contact := case when p_vehicle ? 'contactNumber' then nullif(trim(p_vehicle->>'contactNumber'),'') else detail.contact_number end;
  provider := case when p_vehicle ? 'providerId' then (p_vehicle->>'providerId')::uuid else detail.provider_id end;
  enabled := coalesce((p_vehicle->>'active')::boolean,saved.is_active and saved.deleted_at is null,true);
  if coalesce(length(public.fleet_plate_key(plate)),0)=0 or length(plate)>40
    or kind is null or kind not in ('van','car','pickup','other') or seats is null or seats not between 1 and 999
    or class not in ('company','regular_hire','temporary') or length(contact)>40 then
    raise exception 'Invalid vehicle details.' using errcode='22023';
  end if;
  if provider is distinct from detail.provider_id and provider is not null then
    perform 1 from public.fleet_providers where id=provider and active for share;
    if not found then raise exception 'Select an active provider.' using errcode='22023'; end if;
  end if;
  if roster_id is null then
    insert into public.vehicles(license_plate,brand,model,vehicle_type,capacity,is_active)
      values(plate,'','',kind,seats,enabled) returning * into saved;
  else
    update public.vehicles set license_plate=plate,vehicle_type=kind,capacity=seats,is_active=enabled,
      deleted_at=case when enabled then null else deleted_at end,updated_at=now() where id=roster_id returning * into saved;
  end if;
  insert into public.fleet_vehicle_details(vehicle_id,ownership,provider_id,contact_number)
    values(saved.id,class,provider,contact) on conflict(vehicle_id) do update
    set ownership=excluded.ownership,provider_id=excluded.provider_id,contact_number=excluded.contact_number returning * into detail;
  return public.fleet_vehicle_json(saved,detail);
end $$;

create function public.fleet_trip_eligible(b public.bookings) returns boolean
language sql immutable set search_path='' as $$
  select b.request_type <> 'overtime' or b.ot_verification_status='verified' or
    (b.request_origin='hr_direct' and b.ot_verification_mode='manager_exception' and b.ot_verification_status='not_required')
$$;
revoke all on function public.fleet_trip_eligible(public.bookings) from public,anon,authenticated;

create or replace function public.assign_booking_manual(p_booking_id uuid,p_transport_units jsonb,p_notes text default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  target public.bookings;
  unit jsonb;
  roster public.vehicles;
  company text;
  units jsonb := '[]';
  unit_ids text[] := '{}';
  selected_id uuid;
  expected text[];
  assigned text[];
begin
  perform public.require_fleet_admin();
  select * into target from public.bookings where id=p_booking_id for update;
  if not found or target.status not in ('approved','assigned') or not public.fleet_trip_eligible(target) then
    raise exception 'Request is not ready for assignment.' using errcode='22023';
  end if;
  if jsonb_typeof(p_transport_units) is distinct from 'array' or jsonb_array_length(p_transport_units)=0 then
    raise exception 'At least one vehicle is required.' using errcode='22023';
  end if;
  for unit in select value from jsonb_array_elements(p_transport_units) loop
    if nullif(trim(unit->>'unitId'),'') is null or (unit->>'unitId')=any(unit_ids)
      or (unit ? 'employeeIds' and jsonb_typeof(unit->'employeeIds') is distinct from 'array') then
      raise exception 'Invalid transport unit or passenger references.' using errcode='22023';
    end if;
    unit_ids := array_append(unit_ids,unit->>'unitId');
    selected_id := nullif(unit->>'vehicleId','')::uuid;
    if selected_id is null then
      begin
        select id into strict selected_id from public.vehicles
          where public.fleet_plate_key(license_plate)=public.fleet_plate_key(unit->>'licensePlate') for share;
      exception
        when no_data_found then selected_id := null;
        when too_many_rows then raise exception 'Legacy plate matches multiple records; select a vehicle.' using errcode='22023';
      end;
    end if;
    if selected_id is not null then
      select * into roster from public.vehicles where id=selected_id and is_active and deleted_at is null for share;
      if not found then raise exception 'Select an active vehicle.' using errcode='22023'; end if;
      select p.company_name into company from public.fleet_vehicle_details d join public.fleet_providers p on p.id=d.provider_id
        where d.vehicle_id=roster.id;
      unit := unit || jsonb_build_object('vehicleId',roster.id,'licensePlate',roster.license_plate,'vehicleType',roster.vehicle_type,
        'brand',roster.brand,'contractorName',coalesce(company,unit->>'contractorName'));
      if jsonb_array_length(coalesce(unit->'employeeIds','[]')) > roster.capacity or
        (target.request_type <> 'overtime' and jsonb_array_length(p_transport_units)=1 and target.num_passengers > roster.capacity) then
        raise exception 'Vehicle has insufficient seats.' using errcode='22023';
      end if;
    end if;
    if nullif(public.fleet_plate_key(unit->>'licensePlate'),'') is null or nullif(trim(unit->>'vehicleType'),'') is null
      or length(trim(unit->>'driverName'))>160 or length(trim(unit->>'driverPhone'))>40
      or (nullif(trim(unit->>'driverPhone'),'') is not null and nullif(trim(unit->>'driverName'),'') is null) then
      raise exception 'Invalid vehicle or driver details.' using errcode='22023';
    end if;
    units := units || jsonb_build_array(unit || jsonb_build_object('driverName',coalesce(trim(unit->>'driverName'),''),
      'driverPhone',coalesce(trim(unit->>'driverPhone'),'')));
  end loop;
  if target.request_type='overtime' then
    select array_agg(employee_id order by employee_id) into expected from public.overtime_employees
      where booking_id=p_booking_id and transport_required;
    select array_agg(e order by e) into assigned from jsonb_array_elements(units) u,
      lateral jsonb_array_elements_text(u->'employeeIds') e;
    if expected is null or expected is distinct from assigned then
      raise exception 'Assign every OT passenger exactly once.' using errcode='22023';
    end if;
  end if;
  insert into public.vehicle_assignments(booking_id,vehicle_id,driver_id,assigned_by,notes,manual_transport_units,
    driver_accepted,driver_accepted_at,assigned_at) values(p_booking_id,null,null,auth.uid(),p_notes,units,false,null,now())
    on conflict(booking_id) do update set vehicle_id=null,driver_id=null,assigned_by=excluded.assigned_by,notes=excluded.notes,
      manual_transport_units=excluded.manual_transport_units,driver_accepted=false,driver_accepted_at=null,assigned_at=now();
  update public.bookings set status='assigned',updated_at=now() where id=p_booking_id;
end $$;

create or replace function public.assign_overtime_booking_manual(p_booking_id uuid,p_transport_units jsonb,p_notes text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.require_fleet_admin();
  perform 1 from public.bookings where id=p_booking_id and request_type='overtime' for update;
  if not found then raise exception 'OT request required.' using errcode='22023'; end if;
  perform public.assign_booking_manual(p_booking_id,p_transport_units,p_notes);
end $$;

create or replace function public.assign_booking(
  p_booking_id uuid, p_vehicle_id uuid, p_driver_id uuid, p_notes text default null
)
returns void language plpgsql security definer set search_path = ''
as $$
declare target public.bookings;
begin
  perform public.require_fleet_admin();
  select * into target from public.bookings where id = p_booking_id for update;
  if target.id is null or target.status not in ('approved','assigned') or not public.fleet_trip_eligible(target) then
    raise exception 'Only approved bookings can be assigned.';
  end if;
  if not exists (
    select 1 from public.vehicles
    where id = p_vehicle_id and is_active and deleted_at is null and capacity >= target.num_passengers for share
  ) then raise exception 'Vehicle is unavailable or too small.'; end if;
  if p_driver_id is not null and not exists (
    select 1 from public.drivers
    where id = p_driver_id and is_active and license_expiry >= target.using_date for share
  ) then raise exception 'Driver is unavailable or the license expires before the trip.'; end if;
  if p_driver_id is null then
    perform public.assign_booking_manual(p_booking_id,jsonb_build_array(jsonb_build_object(
      'unitId',p_booking_id,'vehicleId',p_vehicle_id,'employeeIds',
      (select coalesce(jsonb_agg(employee_id order by seq),'[]') from public.overtime_employees
        where booking_id=p_booking_id and transport_required))),p_notes);
    return;
  end if;
  insert into public.vehicle_assignments
    (booking_id, vehicle_id, driver_id, assigned_by, notes, driver_accepted, driver_accepted_at, assigned_at)
  values (p_booking_id, p_vehicle_id, p_driver_id, auth.uid(), p_notes, false, null, now())
  on conflict (booking_id) do update set
    vehicle_id = excluded.vehicle_id,
    driver_id = excluded.driver_id,
    assigned_by = excluded.assigned_by,
    notes = excluded.notes,
    driver_accepted = false,
    driver_accepted_at = null,
    assigned_at = now();
  update public.bookings set status = 'assigned', updated_at = now() where id = p_booking_id;
end;
$$;

-- Preserve what the old master-based UI would show at migration time. Keep the
-- relational links so legacy driver access and overlap checks continue to work.
create function public.snapshot_master_transport_unit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.vehicle_id is not null and new.driver_id is not null then
    select jsonb_build_array(jsonb_build_object('unitId',new.booking_id,'vehicleId',v.id,
      'licensePlate',v.license_plate,'vehicleType',v.vehicle_type,'brand',v.brand,
      'driverName',d.full_name,'driverPhone',d.phone,'contractorName',p.company_name,'employeeIds',
      (select coalesce(jsonb_agg(e.employee_id order by e.seq),'[]') from public.overtime_employees e
        where e.booking_id=new.booking_id and e.transport_required)))
      into new.manual_transport_units from public.vehicles v join public.drivers d on d.id=new.driver_id
      left join public.fleet_vehicle_details detail on detail.vehicle_id=v.id
      left join public.fleet_providers p on p.id=detail.provider_id where v.id=new.vehicle_id;
  end if;
  return new;
end $$;
revoke all on function public.snapshot_master_transport_unit() from public,anon,authenticated;
create trigger snapshot_master_transport_unit before insert or update of vehicle_id,driver_id on public.vehicle_assignments
  for each row execute function public.snapshot_master_transport_unit();
-- A backfill is not an assignment action; preserve old draft and audit records.
alter table public.vehicle_assignments disable trigger clear_assignment_draft_after_assign;
alter table public.vehicle_assignments disable trigger vehicle_assignments_audit;
update public.vehicle_assignments set vehicle_id=vehicle_id where vehicle_id is not null and driver_id is not null
  and manual_transport_units='[]';
alter table public.vehicle_assignments enable trigger vehicle_assignments_audit;
alter table public.vehicle_assignments enable trigger clear_assignment_draft_after_assign;

-- A trip can retain its original master vehicle link when GA replaces its driver.
alter table public.vehicle_assignments drop constraint vehicle_assignments_source_check;
alter table public.vehicle_assignments add constraint vehicle_assignments_source_check check (
  (vehicle_id is not null and driver_id is not null) or
  (driver_id is null and jsonb_typeof(manual_transport_units)='array' and jsonb_array_length(manual_transport_units)>0)
);

-- One row lock per service day serializes the availability check across both
-- assignment RPCs and late driver edits, including manual-only resources.
-- Concurrent repeatable-read writers fail with a serialization error instead
-- of validating against an old snapshot.
create table public.fleet_assignment_days (service_date date primary key);
alter table public.fleet_assignment_days enable row level security;
revoke all on public.fleet_assignment_days from public,anon,authenticated;

create function public.fleet_units_conflict(a jsonb,b jsonb) returns boolean
language sql immutable set search_path='' as $$
  select (nullif(a->>'vehicleId','')=b->>'vehicleId')
    or public.fleet_plate_key(a->>'licensePlate')=public.fleet_plate_key(b->>'licensePlate')
    or nullif(lower(trim(a->>'driverName')),'')=lower(trim(b->>'driverName'))
    or nullif(trim(a->>'driverPhone'),'')=trim(b->>'driverPhone')
$$;
revoke all on function public.fleet_units_conflict(jsonb,jsonb) from public,anon,authenticated;

create function public.fleet_batch_key(unit jsonb,booking_id uuid) returns text
language sql immutable set search_path='' as $$
  select case when unit->>'unitId'=split_part(unit->>'unitId',':',1)||':'||booking_id::text
    and split_part(unit->>'unitId',':',1) ~ '^batch-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(unit->>'unitId',':',1) end
$$;
revoke all on function public.fleet_batch_key(jsonb,uuid) from public,anon,authenticated;

create function public.check_fleet_trip_availability() returns trigger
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
      where b.id<>target.id and b.status in ('assigned','scheduled','in_progress') and b.using_date=target.using_date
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
revoke all on function public.check_fleet_trip_availability() from public,anon,authenticated;
-- PostgreSQL runs triggers in name order. Validate after the master snapshot is populated.
create trigger validate_fleet_trip_availability before insert or update of vehicle_id,driver_id,manual_transport_units
  on public.vehicle_assignments for each row execute function public.check_fleet_trip_availability();

create function public.ga_set_trip_driver(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  target public.bookings;
  assignment public.vehicle_assignments;
  unit_id text;
  name text;
  phone text;
  matches integer;
  updated jsonb;
begin
  perform public.require_fleet_admin();
  select * into target from public.bookings where id=(p_command->>'bookingId')::uuid for update;
  if not found or target.status <> 'assigned' or not public.fleet_trip_eligible(target) then
    raise exception 'Trip is not available for driver edits.' using errcode='22023';
  end if;
  select * into assignment from public.vehicle_assignments where booking_id=target.id for update;
  if not found then raise exception 'Assignment not found.' using errcode='P0002'; end if;
  unit_id := nullif(trim(p_command->>'unitId'),'');
  if unit_id is null and jsonb_array_length(assignment.manual_transport_units)=1 then
    unit_id := assignment.manual_transport_units#>>'{0,unitId}';
  end if;
  name := coalesce(trim(p_command->>'driverName'),'');
  phone := coalesce(trim(p_command->>'driverPhone'),'');
  if not (p_command ? 'driverName') or length(name)>160 or length(phone)>40 or (name='' and phone<>'') then
    raise exception 'Invalid driver name or phone.' using errcode='22023';
  end if;
  select count(*) filter(where u->>'unitId'=unit_id),jsonb_agg(case when u->>'unitId'=unit_id
    then u || jsonb_build_object('driverName',name,'driverPhone',phone) else u end order by seq)
    into matches,updated from jsonb_array_elements(assignment.manual_transport_units) with ordinality as item(u,seq);
  if matches<>1 then raise exception 'Select one transport unit.' using errcode='22023'; end if;
  if updated is distinct from assignment.manual_transport_units then
    -- A replaced legacy driver no longer has access through their old master ID.
    update public.vehicle_assignments set manual_transport_units=updated,driver_id=null,
      driver_accepted=false,driver_accepted_at=null where booking_id=target.id;
  end if;
  return jsonb_build_object('bookingId',target.id,'unitId',unit_id,'driverName',name,'driverPhone',phone);
end $$;

-- Historical cancellation handoffs address the previously assigned unit. Only
-- a new dispatch requires a driver on the current assignment.
create function public.guard_driver_dispatch_unit() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  units jsonb;
begin
  perform public.require_fleet_admin();
  if new.action in ('copied','opened','sent') then
    perform 1 from public.bookings where id=new.booking_id and status='assigned' for share;
    if not found then raise exception 'Assigned booking required.' using errcode='22023'; end if;
    select manual_transport_units into units from public.vehicle_assignments where booking_id=new.booking_id for share;
    if not exists(select 1 from jsonb_array_elements(units) u where nullif(trim(u->>'driverName'),'') is not null
      and (u->>'unitId'=new.transport_unit_id or u->>'unitId'=new.transport_unit_id||':'||new.booking_id::text
        or (new.transport_unit_id is null and jsonb_array_length(units)=1))) then
      raise exception 'Select an assigned unit with a driver before dispatch.' using errcode='22023';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_driver_dispatch_unit() from public,anon,authenticated;
create trigger guard_driver_dispatch_unit before insert on public.driver_dispatch_events
  for each row execute function public.guard_driver_dispatch_unit();

revoke all on function public.ga_fleet_directory(),public.ga_save_fleet_provider(jsonb),public.ga_save_fleet_vehicle(jsonb),
  public.ga_set_trip_driver(jsonb),public.assign_booking(uuid,uuid,uuid,text),public.assign_booking_manual(uuid,jsonb,text),public.assign_overtime_booking_manual(uuid,jsonb,text)
  from public,anon;
grant execute on function public.ga_fleet_directory(),public.ga_save_fleet_provider(jsonb),public.ga_save_fleet_vehicle(jsonb),
  public.ga_set_trip_driver(jsonb),public.assign_booking(uuid,uuid,uuid,text),public.assign_booking_manual(uuid,jsonb,text),public.assign_overtime_booking_manual(uuid,jsonb,text)
  to authenticated;

notify pgrst,'reload schema';
commit;
