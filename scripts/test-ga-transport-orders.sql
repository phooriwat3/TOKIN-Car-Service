-- Disposable PostgreSQL only. No worker runs, and delivery results are simulated locally.
begin;
create function pg_temp.fixture_id(prefix int,n int) returns uuid language sql immutable as $$
  select ('fa60000'||prefix||'-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data) select pg_temp.fixture_id(0,n),'ga-orders-'||n||'@example.test',
  jsonb_build_object('employee_id','ORDER-'||n,'full_name',case when n=1 then 'Order Admin' else 'Employee '||n end)
  from generate_series(1,3)n;
update public.profiles set role='admin' where employee_id='ORDER-1';
insert into public.fleet_providers(id,company_name) select pg_temp.fixture_id(1,n),'Provider '||n from generate_series(1,2)n;
insert into public.vehicles(id,license_plate,brand,model,vehicle_type,capacity) select pg_temp.fixture_id(2,n),
  'ORDER-'||lpad(n::text,2,'0'),'','','van',2 from generate_series(1,10)n;
insert into public.fleet_vehicle_details(vehicle_id,ownership,provider_id) select pg_temp.fixture_id(2,n),'regular_hire',
  case when n<7 then pg_temp.fixture_id(1,1) when n<=9 then pg_temp.fixture_id(1,2) end from generate_series(1,10)n;
insert into public.bookings(id,requester_id,department_id,requester_name,requester_department,requester_email,status,category,
  using_date,start_time,end_time,pickup_location,destination,purpose,num_passengers,meeting_point,request_type)
select pg_temp.fixture_id(3,n),id,department_id,full_name,'GA','unverified-form@example.test','approved','business_trip',
  current_date+9,'09:00','10:00','Factory','Bang Na','Private HR reason',case when n=1 then 2 else 1 end,'front_area','outside_company'
  from public.profiles cross join generate_series(1,10)n where employee_id='ORDER-2';
insert into public.booking_passengers(id,booking_id,name,seq,employee_profile_id)
  select pg_temp.fixture_id(4,n),pg_temp.fixture_id(3,n),'Rider '||lpad(n::text,2,'0'),0,
  case when n<>9 then pg_temp.fixture_id(0,2) end from generate_series(1,10)n;
insert into public.booking_passengers(id,booking_id,name,seq,employee_profile_id)
  values(pg_temp.fixture_id(4,11),pg_temp.fixture_id(3,1),'Other passenger',1,pg_temp.fixture_id(0,3));
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(0,1)::text,true);
select public.ga_save_transport_planning(jsonb_build_object('serviceDate',current_date+9,'version',0,'runs',
  jsonb_agg(jsonb_build_object('id',pg_temp.fixture_id(5,n),'vehicleId',pg_temp.fixture_id(2,n),'pickup','Factory','destination','Bang Na',
    'startTime','09:00','endTime','10:00','driverName',case when n=1 then 'Driver One' else '' end,'driverPhone',case when n=1 then '555' else '' end,
    'passengerKeys',case when n=1 then jsonb_build_array(pg_temp.fixture_id(4,n),pg_temp.fixture_id(4,11)) else jsonb_build_array(pg_temp.fixture_id(4,n)) end))))
  from generate_series(1,10)n;

do $$
declare
  base jsonb := jsonb_build_object('serviceDate',current_date+9,'version',1,'kind','provider','action','preview',
    'runIds',(select jsonb_agg(pg_temp.fixture_id(5,n) order by n desc) from generate_series(1,6)n));
  preview jsonb;
  ord jsonb;
  receipt jsonb;
  internal jsonb;
  employee jsonb;
  confirmation jsonb;
begin
  assert not has_table_privilege('authenticated','public.transport_orders','select');
  assert not has_function_privilege('anon','public.ga_transport_order(jsonb)','execute');
  preview:=public.ga_transport_order(base);
  assert preview->>'status'='preview' and preview->>'recipient'='Provider 1';
  assert jsonb_array_length(preview->'runIds')=6 and preview->>'body' like '%ORDER-06%' and preview->>'body' not like '%ORDER-07%';
  assert preview->>'body' like '%Passengers (2): Rider 01, Other passenger%' and preview->>'body' like '%Driver One (555)%';
  assert preview->>'body' not like '%Private HR%' and preview->>'body' not like '%@%';
  assert public.ga_transport_orders(current_date+9)='[]'::jsonb;
  begin perform public.ga_transport_order(base||'{"action":"confirm","confirmed":true}'); raise exception 'Missing preview accepted';
    exception when serialization_failure then null; end;
  begin perform public.ga_transport_order(base||'{"action":"confirm"}'); raise exception 'Missing confirmation accepted';
    exception when invalid_parameter_value then null; end;
  confirmation:=base||jsonb_build_object('action','confirm','confirmed',true,'expectedBody',preview->>'body','expectedRecipient',preview->>'recipient');
  ord:=public.ga_transport_order(confirmation);
  assert ord->>'status'='prepared' and ord->>'createdAt' is not null;
  assert ord=public.ga_transport_order(confirmation||jsonb_build_object('runIds',preview->'runIds'));
  receipt:=public.ga_transport_order(confirmation||jsonb_build_object('action','handoff','orderId',ord->>'id'));
  assert receipt->>'status'='handed_off';
  assert receipt=public.ga_transport_order(confirmation||jsonb_build_object('action','handoff','orderId',ord->>'id'));
  begin perform public.ga_transport_order(base||jsonb_build_object('runIds',jsonb_build_array(pg_temp.fixture_id(5,6),pg_temp.fixture_id(5,7))));
    raise exception 'Cross-provider order accepted'; exception when invalid_parameter_value then null; end;
  internal:=base||jsonb_build_object('runIds',jsonb_build_array(pg_temp.fixture_id(5,10)));
  preview:=public.ga_transport_order(internal);
  assert preview->>'recipient'='Internal transport';
  internal:=internal||jsonb_build_object('action','confirm','confirmed',true,'expectedBody',preview->>'body','expectedRecipient',preview->>'recipient');
  ord:=public.ga_transport_order(internal);
  begin perform public.ga_transport_order(internal||jsonb_build_object('action','handoff','orderId',ord->>'id'));
    raise exception 'Providerless handoff accepted'; exception when invalid_parameter_value then null; end;
  employee:=base||jsonb_build_object('kind','employee','runIds',jsonb_build_array(pg_temp.fixture_id(5,1)),'passengerKey',pg_temp.fixture_id(4,1));
  preview:=public.ga_transport_order(employee||'{"recipient":"someone@example.test","body":"not authoritative"}');
  assert preview->>'recipient'='Employee 2' and preview->>'body' like '%Passenger: Employee 2%';
  assert preview->>'body' not like '%Other passenger%' and preview->>'body' not like '%@%' and preview->>'body' not like '%555%';
  begin perform public.ga_transport_order(employee||jsonb_build_object('runIds',jsonb_build_array(pg_temp.fixture_id(5,9)),'passengerKey',pg_temp.fixture_id(4,9)));
    raise exception 'Free-text passenger linked'; exception when invalid_parameter_value then null; end;
  begin perform public.ga_transport_order(employee||jsonb_build_object('passengerKey',pg_temp.fixture_id(4,2)));
    raise exception 'Passenger outside selected run accepted'; exception when invalid_parameter_value then null; end;
  employee:=employee||jsonb_build_object('action','confirm','confirmed',true,'expectedBody',preview->>'body','expectedRecipient',preview->>'recipient');
  ord:=public.ga_transport_order(employee);
  assert ord->>'status'='queued' and ord=public.ga_transport_order(employee);
  assert jsonb_array_length(public.ga_transport_orders(current_date+9))=3;
  perform set_config('request.jwt.claim.sub',pg_temp.fixture_id(0,2)::text,true);
  begin perform public.ga_transport_order(employee); raise exception 'Non-GA confirmation accepted'; exception when insufficient_privilege then null; end;
  begin perform public.ga_transport_orders(current_date+9); raise exception 'Non-GA read accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare
  event public.workflow_outbox;
  saved public.transport_orders;
  handoff jsonb;
begin
  perform set_config('request.jwt.claim.sub',pg_temp.fixture_id(0,1)::text,true);
  select * into strict saved from public.transport_orders where kind='employee' and service_date=current_date+9;
  select * into strict event from public.workflow_outbox where deduplication_key like 'transport-order:%';
  assert event.id=saved.outbox_id and event.event_type='assignment.confirmed' and event.payload#>>'{recipient,email}'='ga-orders-2@example.test';
  assert event.payload#>>'{adaptiveCard,body,0,text}'=saved.body;
  assert not (event.payload::text like '%Other passenger%' or event.payload::text like '%unverified-form%');
  assert not has_function_privilege('authenticated','public.authorize_transport_notice_delivery(uuid,uuid,integer)','execute');
  assert has_function_privilege('service_role','public.authorize_transport_notice_delivery(uuid,uuid,integer)','execute');
  update public.workflow_outbox set status='processing',locked_by=pg_temp.fixture_id(6,1),locked_at=now(),attempt_count=1 where id=event.id;
  assert public.authorize_transport_notice_delivery(event.id,pg_temp.fixture_id(6,1),1);
  assert not public.authorize_transport_notice_delivery(event.id,pg_temp.fixture_id(6,1),2);
  update public.profiles set is_active=false where id=saved.recipient_id;
  assert not public.authorize_transport_notice_delivery(event.id,pg_temp.fixture_id(6,1),1);
  update public.profiles set is_active=true,email='changed-route@example.test' where id=saved.recipient_id;
  assert not public.authorize_transport_notice_delivery(event.id,pg_temp.fixture_id(6,1),1);
  update public.profiles set email='ga-orders-2@example.test' where id=saved.recipient_id;
  update public.workflow_outbox set attempt_count=2 where id=event.id;
  assert public.authorize_transport_notice_delivery(event.id,pg_temp.fixture_id(6,1),2);
  update public.workflow_outbox set status='failed',attempt_count=2 where id=event.id;
  assert public.transport_order_json(saved)->>'status'='retrying';
  update public.workflow_outbox set status='dead_letter' where id=event.id;
  assert public.transport_order_json(saved)->>'status'='failed';
  update public.workflow_outbox set status='delivered',delivered_at=now() where id=event.id;
  assert public.transport_order_json(saved)->>'status'='accepted';
  select jsonb_build_object('orderId',id,'runIds',run_ids,'kind',kind,'serviceDate',service_date,'version',plan_version,'action','handoff','confirmed',true)
    into handoff from public.transport_orders where handed_off_at is not null;
  -- Even providers with identical display names have distinct recipient identities.
  update public.fleet_providers set company_name='Provider 1' where id=pg_temp.fixture_id(1,2);
  update public.fleet_vehicle_details set provider_id=pg_temp.fixture_id(1,2) where vehicle_id=pg_temp.fixture_id(2,1);
  begin perform public.ga_transport_order(handoff||jsonb_build_object('action','preview','runIds',jsonb_build_array(pg_temp.fixture_id(5,1))));
    raise exception 'Saved run silently rerouted'; exception when invalid_parameter_value then null; end;
  begin perform public.ga_transport_order(handoff); raise exception 'Changed provider handoff accepted'; exception when invalid_parameter_value then null; end;
  update public.fleet_vehicle_details set provider_id=null where vehicle_id=pg_temp.fixture_id(2,1);
  begin perform public.ga_transport_order(handoff||jsonb_build_object('action','preview','runIds',jsonb_build_array(pg_temp.fixture_id(5,1))));
    raise exception 'Removed provider converted to internal order'; exception when invalid_parameter_value then null; end;
  update public.fleet_vehicle_details set provider_id=pg_temp.fixture_id(1,1) where vehicle_id=pg_temp.fixture_id(2,1);
  update public.fleet_assignment_days set plan_version=2 where service_date=current_date+9;
  begin perform public.ga_transport_order(handoff); raise exception 'Stale handoff accepted'; exception when serialization_failure then null; end;
end $$;
rollback;
