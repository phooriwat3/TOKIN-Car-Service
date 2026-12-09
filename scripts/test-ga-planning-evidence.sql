-- Run on a disposable, fully migrated PostgreSQL database.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('fa500000-0000-0000-0000-000000000001','ga-evidence@example.test','{"employee_id":"EVID-GA"}'),
 ('fa500000-0000-0000-0000-000000000002','staff-evidence@example.test','{"employee_id":"EVID-STAFF"}');
update public.profiles set role='admin' where employee_id='EVID-GA';
insert into public.vehicles(id,license_plate,brand,model,vehicle_type,capacity)
  values('fa500001-0000-0000-0000-000000000001','BN-500','','','van',8);
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,status,category,
  using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select ('fa500002-0000-0000-0000-00000000000'||n)::uuid,id,department_id,full_name,'GA',email,'approved','business_trip',
  (now() at time zone 'Asia/Bangkok')::date-4,'09:00','10:00','Factory','Bang Na','Evidence',1,'front_area','outside_company'
  from public.profiles cross join generate_series(1,2) n where employee_id='EVID-GA';
set local role authenticated;
select set_config('request.jwt.claim.sub','fa500000-0000-0000-0000-000000000001',true);
select public.ga_save_transport_planning(jsonb_build_object('serviceDate',(now() at time zone 'Asia/Bangkok')::date-4,'version',0,'runs',
  '[{"id":"fa500003-0000-0000-0000-000000000001","vehicleId":"fa500001-0000-0000-0000-000000000001","pickup":"Factory","destination":"Bang Na",
    "startTime":"09:00","endTime":"10:00","passengerKeys":["fa500002-0000-0000-0000-000000000001:1","fa500002-0000-0000-0000-000000000002:1"]}]'::jsonb));
reset role;
update public.bookings set status='completed' where id in('fa500002-0000-0000-0000-000000000001','fa500002-0000-0000-0000-000000000002');

-- Simulate separately archived completed, cancelled, future and merely assigned
-- trips as well as a pooled booking already copied by archival.
insert into public.archived_bookings(id,booking_no,requester_name,department,status,category,request_type,using_date,
  start_time,end_time,pickup_location,destination,booking_snapshot,assignment,created_at)
select ('fa500004-0000-0000-0000-00000000000'||n)::uuid,'EVID-'||n,'Test','GA',
  case n when 3 then 'cancelled' when 4 then 'assigned' else 'completed' end,'business_trip','outside_company',
  (now() at time zone 'Asia/Bangkok')::date+case when n=5 then 1 else -4 end,'09:00','10:00','Factory','Bang Na','{}'::jsonb,
  case n when 1 then '{"manual_transport_units":[{"licensePlate":" bN 500 ","driverPhone":"private","employeeIds":["private"]}]}'::jsonb
    when 2 then '{"planning_managed":true,"manual_transport_units":[{"unitId":"fa500003-0000-0000-0000-000000000001","vehicleId":"fa500001-0000-0000-0000-000000000001"}]}'::jsonb
    when 6 then '{"manual_transport_units":[{"licensePlate":"Unknown-xyz"}]}'::jsonb
    else '{"vehicle":{"id":"fa500001-0000-0000-0000-000000000001","license_plate":"BN-500"}}'::jsonb end,now() from generate_series(1,7)n;
set local role authenticated;
do $$
declare
  scene jsonb;
  r jsonb := '{"pickup":"Factory","destinationA":"Bang Na","destinationB":"Central Bang Na","active":true}';
  reversed jsonb := '{"pickup":" FACTORY ","destinationA":"central   Bang Na","destinationB":"bang na","active":true}';
  today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  assert not has_table_privilege('authenticated','public.verified_planning_routes','insert');
  assert not has_function_privilege('anon','public.ga_planning_evidence(date)','execute');
  scene := public.ga_planning_evidence(today+10);
  assert scene->'history'='[{"vehicleId":"fa500001-0000-0000-0000-000000000001","pickup":"Factory","destination":"Bang Na","count":3}]'::jsonb;
  assert scene->'routes'='[]'::jsonb;
  assert public.ga_planning_evidence(today-4)->'history'='[]'::jsonb;
  perform public.ga_verify_planning_route(r);
  perform public.ga_verify_planning_route(reversed);
  perform public.ga_verify_planning_route(r||'{"pickup":"Other factory"}');
  assert jsonb_array_length(public.ga_planning_evidence(today)->'routes')=2;
  assert (select count(*)=2 from public.audit_logs where table_name='verified_planning_routes' and actor_id=auth.uid());
  perform public.ga_verify_planning_route(reversed||'{"active":false}');
  assert jsonb_array_length(public.ga_planning_evidence(today)->'routes')=1;
  perform public.ga_verify_planning_route(r);
  assert (select count(*)=4 from public.audit_logs where table_name='verified_planning_routes' and actor_id=auth.uid());
  begin perform public.ga_verify_planning_route(r||'{"destinationB":"bang NA"}'); raise exception 'Duplicate destination accepted';
    exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','fa500000-0000-0000-0000-000000000002',true);
  begin perform public.ga_verify_planning_route(r); raise exception 'Staff verification accepted'; exception when insufficient_privilege then null; end;
  begin perform public.ga_planning_evidence(today); raise exception 'Staff evidence read accepted'; exception when insufficient_privilege then null; end;
end $$;
rollback;
