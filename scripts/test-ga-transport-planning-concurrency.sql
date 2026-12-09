-- Run once against a disposable database; the two connections see committed fixtures.
\set ON_ERROR_STOP on
begin;
create extension if not exists dblink;
insert into auth.users(id,email,raw_user_meta_data) values
 ('fac40000-0000-0000-0000-000000000001','plan-race@example.test','{"employee_id":"PLAN-RACE"}');
update public.profiles set role='admin' where employee_id='PLAN-RACE';
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,status,category,
  using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select ('fac40001-0000-0000-0000-00000000000'||n)::uuid,id,department_id,full_name,'GA',email,'approved','business_trip',
  current_date+40+(n-1)/2,'09:00','10:00','Office','Plant','Race',1,'front_area','outside_company'
  from public.profiles cross join generate_series(1,6) n where employee_id='PLAN-RACE';
insert into public.vehicles(id,license_plate,brand,model,vehicle_type,capacity) select
  ('fac40002-0000-0000-0000-00000000000'||n)::uuid,'PLAN-RACE-'||n,'','','car',1 from generate_series(1,2) n;
commit;

do $$
declare
  connection text;
  n int;
  d date;
  one jsonb;
  two jsonb;
  cmd jsonb;
  rival text;
  error_message text;
begin
  foreach connection in array array['plan_one','plan_two'] loop
    perform dblink_connect(connection,'dbname='||current_database()||' port='||current_setting('port'));
    perform dblink_exec(connection,'set role authenticated');
    perform dblink_exec(connection,'set request.jwt.claim.sub=''fac40000-0000-0000-0000-000000000001''');
  end loop;
  -- Same last seat, same passenger in different vehicles, then planning versus legacy.
  for n in 0..2 loop
    d := current_date+40+n;
    one := jsonb_build_object('id',gen_random_uuid(),'vehicleId','fac40002-0000-0000-0000-000000000001','startTime','09:00',
      'endTime','10:00','pickup','Office','destination','Plant','passengerKeys',jsonb_build_array('fac40001-0000-0000-0000-00000000000'||(2*n+1)||':1'));
    two := one||jsonb_build_object('id',gen_random_uuid());
    if n=1 then two := two||'{"vehicleId":"fac40002-0000-0000-0000-000000000002"}';
    else two := two||jsonb_build_object('passengerKeys',jsonb_build_array('fac40001-0000-0000-0000-00000000000'||(2*n+2)||':1')); end if;
    cmd := jsonb_build_object('serviceDate',d,'version',0);
    rival := format('select public.ga_save_transport_planning(%L)',cmd||jsonb_build_object('runs',jsonb_build_array(two)));
    if n=2 then rival := 'select public.assign_booking_manual(''fac40001-0000-0000-0000-000000000006'',
      ''[{"unitId":"unrelated","vehicleId":"fac40002-0000-0000-0000-000000000001"}]'')'; end if;
    perform dblink_exec('plan_one','begin');
    perform * from dblink('plan_one',format('select public.ga_save_transport_planning(%L)',cmd||jsonb_build_object('runs',jsonb_build_array(one)))) t(j jsonb);
    perform dblink_send_query('plan_two',rival);
    perform pg_sleep(0.15);
    assert dblink_is_busy('plan_two')=1;
    perform dblink_exec('plan_one','commit');
    perform * from dblink_get_result('plan_two',false) t(j text);
    error_message := dblink_error_message('plan_two');
    assert case when n=2 then error_message like '%already reserved%' else error_message like '%Planning changed%' end;
    perform * from dblink_get_result('plan_two',false) t(j text);
    assert (select count(*)=1 from public.transport_runs where service_date=d);
    assert (select count(*)=1 from public.bookings where using_date=d and status='assigned');
  end loop;
  perform dblink_disconnect('plan_one');
  perform dblink_disconnect('plan_two');
end $$;
