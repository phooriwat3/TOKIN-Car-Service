-- Run once on an isolated, migrated PostgreSQL database as its owner. dblink
-- uses two local socket connections; committed fixtures are confined to that DB.
\set ON_ERROR_STOP on
create extension if not exists dblink;
insert into auth.users(id,email,raw_user_meta_data) values
  ('f3aa0000-0000-0000-0000-000000000001','fleet-race@example.test','{"employee_id":"FLEET-RACE"}');
update public.profiles set role='admin' where employee_id='FLEET-RACE';
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,status,
  category,using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select ('f3aa0000-0000-0000-0000-00000000000'||n)::uuid,id,department_id,full_name,'GA',email,'approved',
  'business_trip',current_date+20,'09:00','10:00','Office','Plant','Fleet race',1,'front_area','outside_company'
from public.profiles cross join generate_series(2,3) n where employee_id='FLEET-RACE';

do $$
declare
  connection text;
  create_vehicle text := 'select public.ga_save_fleet_vehicle(''{"licensePlate":"Race-333","vehicleType":"van","capacity":4}'')';
  assign_trip text := 'select public.assign_booking_manual(''f3aa0000-0000-0000-0000-00000000000X'',
    ''[{"unitId":"X","licensePlate":"RACE333","vehicleType":"car"}]'')';
  edit_driver text := 'select public.ga_set_trip_driver(''{"bookingId":"f3aa0000-0000-0000-0000-000000000002",
    "unitId":"X","driverName":"Driver X"}'')';
begin
  foreach connection in array array['fleet_one','fleet_two'] loop
    perform dblink_connect(connection,'dbname='||current_database());
    perform dblink_exec(connection,'set role authenticated');
    perform dblink_exec(connection,'set request.jwt.claim.sub=''f3aa0000-0000-0000-0000-000000000001''');
  end loop;
  perform dblink_exec('fleet_one','begin');
  perform * from dblink('fleet_one',create_vehicle) as t(j jsonb);
  perform dblink_send_query('fleet_two',replace(create_vehicle,'Race-333','rACE 333'));
  perform pg_sleep(0.2);
  assert dblink_is_busy('fleet_two')=1;
  perform dblink_exec('fleet_one','commit');
  perform * from dblink_get_result('fleet_two',false) as t(j jsonb);
  assert dblink_error_message('fleet_two') like '%vehicles_normalized_plate_uidx%';
  perform * from dblink_get_result('fleet_two',false) as t(j jsonb);
  assert (select count(*)=1 from public.vehicles where public.fleet_plate_key(license_plate)='RACE333');

  perform dblink_exec('fleet_one','begin');
  perform * from dblink('fleet_one',replace(assign_trip,'X','2')) as t(j text);
  perform dblink_send_query('fleet_two',replace(assign_trip,'X','3'));
  perform pg_sleep(0.2);
  assert dblink_is_busy('fleet_two')=1;
  perform dblink_exec('fleet_one','commit');
  perform * from dblink_get_result('fleet_two',false) as t(j text);
  assert dblink_error_message('fleet_two') like '%overlapping trip%';
  perform * from dblink_get_result('fleet_two',false) as t(j text);
  assert (select status='approved' from public.bookings where id='f3aa0000-0000-0000-0000-000000000003');

  perform * from dblink('fleet_one','select public.assign_booking_manual(''f3aa0000-0000-0000-0000-000000000002'',
    ''[{"unitId":"A","licensePlate":"RACE333","vehicleType":"van"},{"unitId":"B","licensePlate":"Race777","vehicleType":"van"}]'')') as t(j text);
  perform dblink_exec('fleet_one','begin');
  perform * from dblink('fleet_one',replace(edit_driver,'X','A')) as t(j jsonb);
  perform dblink_send_query('fleet_two',replace(edit_driver,'X','B'));
  perform pg_sleep(0.2);
  assert dblink_is_busy('fleet_two')=1;
  perform dblink_exec('fleet_one','commit');
  perform * from dblink_get_result('fleet_two') as t(j jsonb);
  assert (select manual_transport_units#>>'{0,driverName}'='Driver A' and manual_transport_units#>>'{1,driverName}'='Driver B'
    from public.vehicle_assignments where booking_id='f3aa0000-0000-0000-0000-000000000002');
  perform dblink_disconnect('fleet_one');
  perform dblink_disconnect('fleet_two');
end $$;
