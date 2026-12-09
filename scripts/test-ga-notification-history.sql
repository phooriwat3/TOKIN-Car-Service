-- Run with psql -v ON_ERROR_STOP=1 on an empty, migrated local test database.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('f1000001-0000-0000-0000-000000000001','ga1@example.test','{}'),
 ('f1000002-0000-0000-0000-000000000002','ga2@example.test','{}');
update public.profiles set role='admin' where email in ('ga1@example.test','ga2@example.test');
insert into public.bookings(id,booking_no,requester_id,department_id,status,category,using_date,start_time,end_time,
 pickup_location,destination,purpose,num_passengers,meeting_point,request_type,requester_name,requester_email,requester_department)
select 'f2000000-0000-0000-0000-000000000001','GA-FIXTURE',id,department_id,'approved','business_trip',
 current_date+1,'09:00','11:00','Office','Depot','Local fixture',1,'front_area','outside_company',full_name,email,'GA'
from public.profiles where email='ga1@example.test';
insert into public.workflow_outbox(booking_id,event_type,deduplication_key,payload,correlation_id,status)
select 'f2000000-0000-0000-0000-000000000001','admin.request_ready','fixture-ga-'||n,'{"private":"test"}',gen_random_uuid(),
 (array['pending','processing','delivered','failed','dead_letter'])[1+n%5] from generate_series(1,27) n;
insert into public.workflow_outbox(booking_id,event_type,deduplication_key,payload,correlation_id)
values ('f2000000-0000-0000-0000-000000000001','request.confirmed','fixture-employee','{}',gen_random_uuid());

set local role authenticated;
select set_config('request.jwt.claim.sub','f1000001-0000-0000-0000-000000000001',true);
do $$
declare
  history jsonb := public.ga_notification_history();
  event_id uuid := (history #>> '{items,0,id}')::uuid;
begin
  assert history->>'total' = '27' and history->>'unread' = '27';
  assert jsonb_array_length(history->'items')=25 and jsonb_array_length(public.ga_notification_history(1)->'items')=2;
  assert not ((history #> '{items,0}') ? 'payload');
  assert (select count(distinct item->>'delivery_status') from jsonb_array_elements(history->'items') item)=5;
  perform public.set_ga_notification_read(event_id,true);
  perform public.set_ga_notification_read(event_id,true);
  assert public.ga_notification_history()->>'unread'='26';
  perform set_config('request.jwt.claim.sub','f1000002-0000-0000-0000-000000000002',true);
  assert public.ga_notification_history()->>'unread'='27';
  perform set_config('request.jwt.claim.sub','f1000001-0000-0000-0000-000000000001',true);
  perform public.set_ga_notification_read(event_id,false);
  assert public.ga_notification_history()->>'unread'='27';
  assert not has_function_privilege('anon','public.ga_notification_history(integer)','execute');
  assert not has_table_privilege('authenticated','public.ga_notification_reads','insert');
end $$;
reset role;
update public.profiles set is_active=false where email='ga1@example.test';
set local role authenticated;
do $$ begin
  begin perform public.ga_notification_history(); raise exception 'Inactive GA accessed history';
  exception when insufficient_privilege then null; end;
  begin perform public.set_ga_notification_read(gen_random_uuid(),true); raise exception 'Inactive GA changed a receipt';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.profiles set role='requester', is_active=true where email='ga1@example.test';
set local role authenticated;
do $$ begin
  begin perform public.ga_notification_history(); raise exception 'Requester accessed GA history';
  exception when insufficient_privilege then null; end;
  begin perform public.set_ga_notification_read(gen_random_uuid(),true); raise exception 'Requester changed GA read state';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.workflow_outbox where deduplication_key like 'fixture-%')=28;
  assert (select count(distinct status) from public.workflow_outbox where deduplication_key like 'fixture-ga-%')=5;
end $$;
rollback;
