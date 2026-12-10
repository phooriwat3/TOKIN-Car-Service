-- Run against a disposable migrated database with psql -v ON_ERROR_STOP=1.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('face0000-0000-0000-0000-000000000001','planner@example.test','{"employee_id":"PLAN-GA"}'),
 ('face0000-0000-0000-0000-000000000002','staff@example.test','{"employee_id":"PLAN-STAFF"}');
update public.profiles set role='admin' where employee_id='PLAN-GA';
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,status,category,
  using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select ('face0001-0000-0000-0000-00000000000'||n)::uuid,id,department_id,full_name,'GA',email,'approved','business_trip',
  current_date+33,'09:00','10:00','Office','Plant','Planning',case when n=1 then 2 else 1 end,'front_area','outside_company'
  from public.profiles cross join generate_series(1,4) n where employee_id='PLAN-STAFF';
insert into public.booking_passengers(id,booking_id,name) values
 ('face0002-0000-0000-0000-000000000001','face0001-0000-0000-0000-000000000001','Named rider');
-- Simulate a historical master-only assignment imported without a JSON snapshot.
insert into public.vehicles(id,license_plate,brand,model,vehicle_type,capacity)
  values('face0003-0000-0000-0000-000000000001','PLAN-MASTER','','','van',2);
insert into public.drivers(id,full_name,phone,license_number,license_expiry)
  values('face0004-0000-0000-0000-000000000001','Master Driver','123','PLAN-MASTER',current_date+100);
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,status,category,
  using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select 'face0001-0000-0000-0000-000000000005',id,department_id,full_name,'GA',email,'assigned','business_trip',
  current_date+34,'09:00','10:00','Office','Plant','Historical master',1,'front_area','outside_company' from public.profiles where employee_id='PLAN-GA';
alter table public.vehicle_assignments disable trigger snapshot_master_transport_unit;
insert into public.vehicle_assignments(booking_id,vehicle_id,driver_id,assigned_by)
  values('face0001-0000-0000-0000-000000000005','face0003-0000-0000-0000-000000000001','face0004-0000-0000-0000-000000000001','face0000-0000-0000-0000-000000000001');
alter table public.vehicle_assignments enable trigger snapshot_master_transport_unit;
set local role authenticated;
select set_config('request.jwt.claim.sub','face0000-0000-0000-0000-000000000002',true);
do $$ begin
  assert not has_table_privilege('authenticated','public.transport_run_riders','select');
  assert not has_function_privilege('anon','public.ga_transport_planning(date)','execute');
  begin perform public.ga_transport_planning(current_date+33); raise exception 'Staff read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.ga_save_transport_planning('{}'); raise exception 'Staff write allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','face0000-0000-0000-0000-000000000001',true);
do $$
declare
  d date := current_date+33;
  first_booking uuid := 'face0001-0000-0000-0000-000000000001';
  second_booking uuid := 'face0001-0000-0000-0000-000000000002';
  third_booking uuid := 'face0001-0000-0000-0000-000000000003';
  legacy_booking uuid := 'face0001-0000-0000-0000-000000000004';
  first_key text := 'face0002-0000-0000-0000-000000000001';
  second_key text := first_booking::text||':2';
  third_key text := second_booking::text||':1';
  vehicle jsonb := public.ga_save_fleet_vehicle('{"licensePlate":"PLAN4-1","vehicleType":"van","capacity":2}');
  other jsonb := public.ga_save_fleet_vehicle('{"licensePlate":"PLAN4-2","vehicleType":"van","capacity":3}');
  legacy_unit jsonb;
  a jsonb;
  b jsonb;
  state jsonb;
  cmd jsonb;
begin
  assert public.ga_transport_planning(d+1)#>>'{busy,0,driverName}'='Master Driver';
  assert public.ga_transport_planning(d+1)#>>'{busy,0,licensePlate}'='PLAN-MASTER';
  legacy_unit := jsonb_build_array(jsonb_build_object('unitId','legacy','vehicleId',other->>'id','driverName','Lee'));
  perform public.assign_booking_manual(legacy_booking,legacy_unit);
  state := public.ga_transport_planning(d);
  assert jsonb_array_length(state->'passengers')=4 and jsonb_array_length(state->'busy')=1;
  cmd := jsonb_build_object('serviceDate',d,'version',0);
  a := jsonb_build_object('id',gen_random_uuid(),'vehicleId',vehicle->>'id','startTime','09:00','endTime','10:00',
    'driverName','','driverPhone','','pickup','Office','destination','Plant','passengerKeys',jsonb_build_array(first_key,third_key));
  b := a || jsonb_build_object('id',gen_random_uuid(),'passengerKeys',jsonb_build_array(second_key));
  begin perform public.ga_save_transport_planning(cmd||jsonb_build_object('runs',jsonb_build_array(a||jsonb_build_object('vehicleId',other->>'id'))));
    raise exception 'Legacy vehicle reused'; exception when exclusion_violation then null; end;
  begin perform public.ga_save_transport_planning(cmd||jsonb_build_object('runs',jsonb_build_array(a||'{"driverName":"Lee"}')));
    raise exception 'Legacy driver reused'; exception when exclusion_violation then null; end;
  begin perform public.ga_save_transport_planning(cmd||jsonb_build_object('runs',jsonb_build_array(a,b)));
    raise exception 'Overlapping vehicle reused'; exception when exclusion_violation then null; end;
  b := b||'{"startTime":"10:00","endTime":"11:00"}';
  begin perform public.ga_save_transport_planning(cmd||jsonb_build_object('runs',jsonb_build_array(a,b||jsonb_build_object('passengerKeys',jsonb_build_array(first_key)))));
    raise exception 'Duplicate passenger allocated'; exception when unique_violation then null; end;
  begin perform public.ga_save_transport_planning(cmd||jsonb_build_object('runs',jsonb_build_array(a||jsonb_build_object('passengerKeys',jsonb_build_array(first_key,third_key,second_key)))));
    raise exception 'Overcapacity accepted'; exception when invalid_parameter_value then null; end;
  assert public.ga_transport_planning(d)=state;
  state := public.ga_save_transport_planning(cmd||jsonb_build_object('runs',jsonb_build_array(a)));
  begin perform public.ga_save_fleet_vehicle(vehicle||'{"active":false}');
    raise exception 'Reserved vehicle archived'; exception when invalid_parameter_value then null; end;
  begin perform public.ga_save_fleet_vehicle(vehicle||'{"capacity":1}');
    raise exception 'Reserved seats removed'; exception when invalid_parameter_value then null; end;
  assert state->>'version'='1' and state#>>'{runs,0,driverName}'='';
  assert (select status='approved' from public.bookings where id=first_booking);
  assert (select status='assigned' from public.bookings where id=second_booking);
  begin perform public.assign_booking_manual(first_booking,jsonb_build_array(jsonb_build_object('unitId','tmp','licensePlate','PLAN4-3','vehicleType','van')));
    raise exception 'Allocated passenger taken by legacy API'; exception when exclusion_violation then null; end;
  begin perform public.assign_booking_manual(third_booking,jsonb_build_array(jsonb_build_object('unitId','tmp','vehicleId',vehicle->>'id')));
    raise exception 'Planner vehicle taken by legacy API'; exception when exclusion_violation then null; end;
  begin perform public.ga_save_transport_planning(cmd||jsonb_build_object('runs','[]'::jsonb));
    raise exception 'Stale command applied'; exception when serialization_failure then null; end;
  state := public.ga_save_transport_planning(cmd||jsonb_build_object('version',1,'runs',jsonb_build_array(a,b)));
  assert jsonb_array_length(state->'runs')=2;
  assert (select status='assigned' from public.bookings where id=first_booking);
  assert (select jsonb_array_length(manual_transport_units)=2 from public.vehicle_assignments where booking_id=first_booking);
  state := public.ga_save_transport_planning(cmd||jsonb_build_object('version',2,'runs',jsonb_build_array(b||jsonb_build_object('passengerKeys',jsonb_build_array(first_key,second_key)))));
  assert (select status='approved' from public.bookings where id=second_booking);
  assert not exists(select 1 from public.vehicle_assignments where booking_id=second_booking);
  state := public.ga_save_transport_planning(cmd||'{"version":3,"runs":[]}');
  assert jsonb_array_length(state->'runs')=0 and state->>'version'='4';
  assert (select status='approved' from public.bookings where id=first_booking);
end $$;
rollback;
