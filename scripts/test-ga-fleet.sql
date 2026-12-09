-- Run with psql -v ON_ERROR_STOP=1 against a disposable migrated database.
begin;
insert into auth.users(id,email,raw_user_meta_data) select
  ('f3000000-0000-0000-0000-00000000000'||n)::uuid,'fleet-'||n||'@example.test',
  jsonb_build_object('employee_id','FLEET-'||n) from generate_series(1,3) n;
update public.profiles set role='admin',is_active=employee_id='FLEET-1' where employee_id in ('FLEET-1','FLEET-3');
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,
  status,category,using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select ('f3100000-0000-0000-0000-00000000000'||n)::uuid,id,department_id,full_name,'GA',email,
  'approved','business_trip',current_date+3+least(n,4),case when n=7 then '10:00'::time else '09:00'::time end,
  case when n=7 then '11:00'::time else '10:00'::time end,'Office','Plant','Test assignment',2,'front_area','outside_company'
from public.profiles cross join generate_series(1,7) n where employee_id='FLEET-2';
insert into public.archived_bookings(id,booking_no,requester_name,department,status,category,request_type,using_date,
  start_time,end_time,pickup_location,destination,booking_snapshot,assignment,created_at)
values ('f3200000-0000-0000-0000-000000000001','FLEET-OLD','Staff','GA','completed','business_trip','outside_company',
  current_date-180,'09:00','10:00','Office','Plant','{}',
  '{"manual_transport_units":[{"licensePlate":"OLD-FLEET-1","vehicleType":"van","driverName":"Private"}]}',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','f3000000-0000-0000-0000-000000000001',true);

do $$
declare
  provider jsonb;
  vehicle jsonb;
  snapshot jsonb;
  updated jsonb;
  trip uuid := 'f3100000-0000-0000-0000-000000000001';
  second uuid := 'f3100000-0000-0000-0000-000000000002';
  cmd jsonb;
  overtime uuid;
  ot_unit jsonb;
  group_key text := 'batch-519c8ac3-3d79-41d6-8678-b55e45ff515b:';
  grouped uuid := 'f3100000-0000-0000-0000-000000000004';
  joining uuid := 'f3100000-0000-0000-0000-000000000005';
  extra uuid := 'f3100000-0000-0000-0000-000000000006';
  adjacent uuid := 'f3100000-0000-0000-0000-000000000007';
  shared_unit jsonb;
  previous jsonb;
begin
  assert not has_function_privilege('anon','public.ga_fleet_directory()','execute');
  assert not has_function_privilege('authenticated','public.require_fleet_admin()','execute');
  assert not has_table_privilege('authenticated','public.fleet_vehicle_details','select');
  assert not has_table_privilege('authenticated','public.fleet_providers','insert');
  provider := public.ga_save_fleet_provider('{"companyName":" Bus Company ","contactNumber":"099"}');
  assert provider->>'companyName'='Bus Company' and (provider->>'active')::boolean;
  vehicle := public.ga_save_fleet_vehicle(jsonb_build_object('licensePlate','Ph3-123','vehicleType','van','capacity',8,
    'ownership','regular_hire','providerId',provider->>'id','contactNumber','0123'));
  assert public.ga_fleet_directory()->'vehicles' @> jsonb_build_array(vehicle);
  assert public.ga_fleet_directory()->'providers' @> jsonb_build_array(provider);
  begin perform public.ga_save_fleet_vehicle((vehicle-'id')||'{"licensePlate":"ph3 123"}');
    raise exception 'Duplicate plate accepted'; exception when unique_violation then null; end;
  begin perform public.ga_save_fleet_vehicle(vehicle||'{"capacity":0}');
    raise exception 'Invalid capacity accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.ga_save_fleet_vehicle(vehicle||'{"licensePlate":" - "}');
    raise exception 'Empty normalized plate accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.ga_save_fleet_vehicle(vehicle||'{"vehicleType":"spaceship"}');
    raise exception 'Invalid vehicle type accepted'; exception when invalid_parameter_value then null; end;
  perform public.assign_booking_manual(trip,jsonb_build_array(jsonb_build_object('unitId','batch1:'||trip,
    'vehicleId',vehicle->>'id','licensePlate','wrong','vehicleType','wrong','driverName',''),
    '{"unitId":"manual","licensePlate":"Manual 1","vehicleType":"truck","driverName":"","employeeIds":[]}'::jsonb),'Keep notes');
  select manual_transport_units into snapshot from public.vehicle_assignments where booking_id=trip;
  assert snapshot#>>'{0,licensePlate}'='Ph3-123' and snapshot#>>'{0,vehicleType}'='van' and snapshot#>>'{0,contractorName}'='Bus Company';
  begin perform public.record_driver_dispatch_event(array[trip],'batch1','sent');
    raise exception 'Driverless dispatch accepted'; exception when invalid_parameter_value then null; end;
  select public.ga_fleet_directory()->'previousVehicles' into previous;
  assert previous @> '[{"licensePlate":"Manual 1","vehicleType":"truck"},{"licensePlate":"OLD-FLEET-1","vehicleType":"van"}]';
  assert not exists(select 1 from jsonb_array_elements(previous) p where p->>'licensePlate'='Ph3-123'
    or p-'{licensePlate,vehicleType}'::text[] <> '{}'::jsonb);
  cmd := jsonb_build_object('bookingId',trip,'driverName','Driver One','driverPhone','555');
  begin perform public.ga_set_trip_driver(cmd);
    raise exception 'Ambiguous unit accepted'; exception when invalid_parameter_value then null; end;
  perform public.ga_save_fleet_provider(provider||'{"active":false,"companyName":"Renamed Bus Company"}');
  perform public.ga_save_fleet_vehicle(vehicle||'{"active":false,"licensePlate":"NEW 987"}');
  begin perform public.ga_save_fleet_vehicle((vehicle-'id')||'{"licensePlate":"UNUSED 234"}');
    raise exception 'Archived provider accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.assign_booking_manual(second,jsonb_build_array(jsonb_build_object('unitId','x','vehicleId',vehicle->>'id')));
    raise exception 'Archived vehicle assigned'; exception when invalid_parameter_value then null; end;
  begin perform public.assign_booking_manual(second,'[{"unitId":"unused","licensePlate":"new-987","vehicleType":"car"}]');
    raise exception 'Archived plate assigned by hand'; exception when invalid_parameter_value then null; end;
  assert (select manual_transport_units=snapshot from public.vehicle_assignments where booking_id=trip);
  updated := public.ga_set_trip_driver(cmd||jsonb_build_object('unitId','batch1:'||trip));
  assert updated->>'driverName'='Driver One' and updated->>'driverPhone'='555';
  assert not exists(select 1 from jsonb_array_elements(public.ga_fleet_directory()->'previousVehicles') p
    where public.fleet_plate_key(p->>'licensePlate') in ('PH3123','NEW987'));
  assert public.record_driver_dispatch_event(array[trip],'batch1','sent')=1;
  begin perform public.record_driver_dispatch_event(array[trip],'manual','sent');
    raise exception 'Wrong driverless unit dispatched'; exception when invalid_parameter_value then null; end;
  perform public.ga_set_trip_driver(cmd||jsonb_build_object('unitId','batch1:'||trip,'driverName','','driverPhone',''));
  assert (select manual_transport_units=snapshot and notes='Keep notes' from public.vehicle_assignments where booking_id=trip);
  assert (select count(*) from public.driver_dispatch_events where booking_id=trip and action='sent')=1;
  perform public.ga_save_fleet_vehicle(vehicle||'{"active":true}');
  perform public.assign_booking(second,(vehicle->>'id')::uuid,null,'Single unit');
  updated := public.ga_set_trip_driver(jsonb_build_object('bookingId',second,'driverName','Driver Two'));
  assert updated->>'unitId'=second::text and updated->>'driverName'='Driver Two';
  ot_unit := jsonb_build_array(jsonb_build_object('unitId','ot','vehicleId',vehicle->>'id',
    'employeeIds',jsonb_build_array('FLEET-2')));
  overtime := public.create_admin_transport_booking('f3000000-0000-0000-0000-000000000002',
    current_date+14,'17:00','18:00','Office','Plant','Pending OT','front_area',false,null,'tiger_space');
  begin perform public.assign_overtime_booking_manual(overtime,ot_unit);
    raise exception 'Unverified OT assigned'; exception when invalid_parameter_value then null; end;
  perform public.verify_tiger_space_booking(overtime,'verified','Matched roster');
  begin perform public.assign_overtime_booking_manual(overtime,jsonb_set(ot_unit,'{0,employeeIds}','[]'));
    raise exception 'Missing passenger accepted'; exception when invalid_parameter_value then null; end;
  perform public.assign_overtime_booking_manual(overtime,ot_unit);
  assert public.ga_set_trip_driver(jsonb_build_object('bookingId',overtime,'driverName','OT Driver'))->>'unitId'='ot';
  overtime := public.create_admin_transport_booking('f3000000-0000-0000-0000-000000000002',
    current_date+15,'17:00','18:00','Office','Plant','Exception OT','front_area',false,null,'manager_exception');
  perform public.assign_overtime_booking_manual(overtime,ot_unit);
  perform public.ga_save_fleet_vehicle(vehicle||'{"capacity":4}');
  shared_unit := jsonb_build_object('vehicleId',vehicle->>'id','driverName','Group Driver','driverPhone','888');
  perform public.assign_booking_manual(grouped,jsonb_build_array(shared_unit||jsonb_build_object('unitId',group_key||grouped)));
  begin perform public.assign_booking_manual(joining,'[{"unitId":"freehand","licensePlate":"PH 3123","vehicleType":"other"}]');
    raise exception 'Overlapping historical/roster plate assigned'; exception when exclusion_violation then null; end;
  begin perform public.assign_booking(joining,(vehicle->>'id')::uuid,null);
    raise exception 'Master RPC accepted overlapping vehicle'; exception when exclusion_violation then null; end;
  begin perform public.assign_booking_manual(joining,'[{"unitId":"manual","licensePlate":"XYZ","vehicleType":"other","driverName":"group driver"}]');
    raise exception 'Overlapping driver assigned'; exception when exclusion_violation then null; end;
  perform public.assign_booking_manual(joining,'[{"unitId":"manual","licensePlate":"XYZ","vehicleType":"other"}]');
  begin perform public.ga_set_trip_driver(jsonb_build_object('bookingId',joining,'driverName','Another','driverPhone','888'));
    raise exception 'Late edit accepted busy driver'; exception when exclusion_violation then null; end;
  perform public.assign_booking_manual(joining,jsonb_build_array((shared_unit-'driverName'-'driverPhone')
    ||jsonb_build_object('unitId',group_key||joining)));
  begin perform public.ga_set_trip_driver(jsonb_build_object('bookingId',joining,'driverName','Other Driver'));
    raise exception 'Conflicting known batch driver accepted'; exception when exclusion_violation then null; end;
  perform public.ga_set_trip_driver(jsonb_build_object('bookingId',joining,'driverName','group driver'));
  perform public.ga_set_trip_driver(jsonb_build_object('bookingId',joining,'driverName','Group Driver','driverPhone','888'));
  begin perform public.ga_set_trip_driver(jsonb_build_object('bookingId',joining,'driverName','Group Driver','driverPhone','777'));
    raise exception 'Conflicting known batch driver phone accepted'; exception when exclusion_violation then null; end;
  begin perform public.assign_booking_manual(extra,jsonb_build_array(shared_unit||jsonb_build_object('unitId',group_key||extra)));
    raise exception 'Shared batch exceeds seats'; exception when invalid_parameter_value then null; end;
  perform public.assign_booking_manual(adjacent,jsonb_build_array(shared_unit||'{"unitId":"adjacent"}'));
  perform set_config('request.jwt.claims','{"exp":1}',true);
  begin perform public.ga_fleet_directory(); raise exception 'Expired session accepted'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('request.jwt.claim.sub','f3000000-0000-0000-0000-000000000002',true);
  begin perform public.ga_save_fleet_provider(provider); raise exception 'Requester wrote fleet'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','f3000000-0000-0000-0000-000000000003',true);
  begin perform public.ga_set_trip_driver(cmd); raise exception 'Inactive admin wrote trip'; exception when insufficient_privilege then null; end;
end $$;
rollback;
