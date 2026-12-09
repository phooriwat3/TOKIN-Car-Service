begin;

create function public.planning_stop_key(stop text) returns text
language sql immutable strict parallel safe set search_path='' as $$
  select lower(trim(regexp_replace(normalize(stop,NFKC),'[[:space:]]+',' ','g')))
$$;

create table public.verified_planning_routes (
  id uuid primary key default gen_random_uuid(),
  pickup text not null,
  destination_a text not null,
  destination_b text not null,
  active boolean not null,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz not null default now(),
  pickup_key text generated always as (public.planning_stop_key(pickup)) stored,
  a_key text generated always as (public.planning_stop_key(destination_a)) stored,
  b_key text generated always as (public.planning_stop_key(destination_b)) stored,
  check (length(pickup_key) between 1 and 500 and length(a_key) between 1 and 500 and length(b_key) between 1 and 500),
  check (a_key collate "C" < b_key collate "C"),
  unique (pickup_key,a_key,b_key)
);
alter table public.verified_planning_routes enable row level security;
revoke all on public.verified_planning_routes from public,anon,authenticated;
create trigger verified_planning_routes_audit after insert or update on public.verified_planning_routes
  for each row execute function public.audit_trigger_fn();

create function public.ga_verify_planning_route(p_route jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  pickup_label text := trim(p_route->>'pickup');
  a text := trim(p_route->>'destinationA');
  b text := trim(p_route->>'destinationB');
  swap text;
  saved public.verified_planning_routes;
begin
  perform public.require_fleet_admin();
  if jsonb_typeof(p_route->'pickup') is distinct from 'string' or jsonb_typeof(p_route->'destinationA') is distinct from 'string'
    or jsonb_typeof(p_route->'destinationB') is distinct from 'string' or jsonb_typeof(p_route->'active') is distinct from 'boolean'
    or coalesce(length(pickup_label),0) not between 1 and 500 or coalesce(length(a),0) not between 1 and 500
    or coalesce(length(b),0) not between 1 and 500 or public.planning_stop_key(a)=public.planning_stop_key(b) then
    raise exception 'Specify a pickup, two distinct destinations and verification status.' using errcode='22023';
  end if;
  if public.planning_stop_key(a) collate "C" > public.planning_stop_key(b) collate "C" then swap:=a; a:=b; b:=swap; end if;
  insert into public.verified_planning_routes(pickup,destination_a,destination_b,active,verified_by)
    values(pickup_label,a,b,(p_route->>'active')::boolean,auth.uid())
    on conflict(pickup_key,a_key,b_key) do update set active=excluded.active,verified_by=excluded.verified_by,verified_at=clock_timestamp()
    where verified_planning_routes.active<>excluded.active
    returning * into saved;
  if not found then
    select * into strict saved from public.verified_planning_routes
      where pickup_key=public.planning_stop_key(pickup_label) and a_key=public.planning_stop_key(a) and b_key=public.planning_stop_key(b);
  end if;
  return jsonb_build_object('pickup',saved.pickup,'destinationA',saved.destination_a,'destinationB',saved.destination_b,'active',saved.active);
end $$;

create function public.ga_planning_evidence(p_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cutoff date := least(p_date,(now() at time zone 'Asia/Bangkok')::date);
  history jsonb;
begin
  perform public.require_fleet_admin();
  if p_date is null then raise exception 'Select a service date.' using errcode='22023'; end if;
  -- The archive preserves assignment snapshots. A pooled run has the same UUID
  -- on every booking, including when those bookings archive at different times.
  with assignments as (
    select b.id,b.using_date,b.pickup_location,b.destination,a.planning_managed,a.manual_transport_units as units,
      a.vehicle_id::text as master_id,v.license_plate as master_plate
      from public.bookings b join public.vehicle_assignments a on a.booking_id=b.id left join public.vehicles v on v.id=a.vehicle_id
      where b.status='completed' and b.using_date<cutoff
    union all
    select b.id,b.using_date,b.pickup_location,b.destination,coalesce(b.assignment->>'planning_managed','false')='true',
      b.assignment->'manual_transport_units',coalesce(b.assignment->>'vehicle_id',b.assignment#>>'{vehicle,id}'),
      b.assignment#>>'{vehicle,license_plate}' from public.archived_bookings b
      where b.status='completed' and b.using_date<cutoff and b.assignment is not null
  ), trips as (
    select a.using_date,case when a.planning_managed then 'plan:'||(u->>'unitId')
      when public.fleet_batch_key(u,a.id) is not null then public.fleet_batch_key(u,a.id)
      else 'booking:'||a.id::text end as trip,
      coalesce(nullif(u->>'vehicleId',''),a.master_id) as roster_id,coalesce(u->>'licensePlate',a.master_plate) as plate,
      coalesce(nullif(u->>'pickup',''),a.pickup_location) as pickup,
      coalesce(nullif(u->>'destination',''),a.destination) as destination
    from assignments a cross join lateral jsonb_array_elements(case when jsonb_typeof(a.units)='array' and a.units<>'[]'
      then a.units else '[{}]'::jsonb end) u
    union all
    select r.service_date,'plan:'||r.id::text,r.vehicle_id::text,r.unit->>'licensePlate',r.pickup,r.destination
      from public.transport_runs r where r.service_date<cutoff and exists (
        select 1 from public.transport_run_riders p join public.bookings b on b.id=p.booking_id where p.run_id=r.id and b.status='completed')
  ), normalized as (
    select t.using_date,t.trip,coalesce(v.id,plate_match.id) as vehicle_id,t.pickup,t.destination,
      public.planning_stop_key(t.pickup) as pickup_key,public.planning_stop_key(t.destination) as destination_key
    from trips t left join public.vehicles v on v.id::text=t.roster_id
    left join lateral (
      select (array_agg(p.id))[1] as id from public.vehicles p
      where t.roster_id is null and public.fleet_plate_key(p.license_plate)=public.fleet_plate_key(t.plate) having count(*)=1
    ) plate_match on true
  ), counts as (
    select vehicle_id,min(pickup) as pickup,min(destination) as destination,count(distinct (using_date,trip)) as uses
      from normalized where vehicle_id is not null and pickup_key<>'' and destination_key<>'' and trip is not null
      group by vehicle_id,pickup_key,destination_key
  ) select coalesce(jsonb_agg(jsonb_build_object('vehicleId',vehicle_id,'pickup',pickup,'destination',destination,'count',uses)
      order by vehicle_id,pickup,destination),'[]') into history from counts;
  return jsonb_build_object('history',history,'routes',(select coalesce(jsonb_agg(jsonb_build_object('pickup',pickup,
    'destinationA',destination_a,'destinationB',destination_b) order by pickup_key,a_key,b_key),'[]') from public.verified_planning_routes where active));
end $$;
revoke all on function public.planning_stop_key(text),public.ga_verify_planning_route(jsonb),public.ga_planning_evidence(date) from public,anon,authenticated;
grant execute on function public.ga_verify_planning_route(jsonb),public.ga_planning_evidence(date) to authenticated;
notify pgrst,'reload schema';
commit;
