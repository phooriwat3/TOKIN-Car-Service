-- Transactional regression, runnable via psql -v ON_ERROR_STOP=1.
begin;
create extension if not exists pgtap with schema extensions;
select plan(1);
insert into auth.users(id,email,raw_user_meta_data)
select ('18300000-0000-4000-8000-00000000000'||n)::uuid,'privacy-'||n||'@example.test',
  jsonb_build_object('employee_id','PRIVACY-'||n,'full_name','Privacy Person '||n)
from generate_series(1,6)n;
update public.profiles set role=case employee_id when 'PRIVACY-1' then 'admin'
  when 'PRIVACY-3' then 'driver' when 'PRIVACY-4' then 'approver' when 'PRIVACY-6' then 'admin'
  else 'requester' end,is_active=employee_id<>'PRIVACY-6' where employee_id like 'PRIVACY-%';
insert into public.department_approvers(department_id,approver_id)
select department_id,id from public.profiles where employee_id='PRIVACY-4' on conflict do nothing;
insert into public.vehicles(id,license_plate,brand,model,vehicle_type,capacity,notes)
select ('18300000-0000-4000-8000-00000000001'||n)::uuid,'PRIVATE-'||n,'Make','Model','van',5,'GA only'
from generate_series(1,2)n;
insert into public.drivers(id,user_id,full_name,phone,license_number,license_expiry)
select '18300000-0000-4000-8000-000000000021',id,'Assigned driver','private phone','private licence',current_date+30
from public.profiles where employee_id='PRIVACY-3';
insert into public.bookings(id,booking_no,requester_id,department_id,status,category,using_date,start_time,end_time,
  pickup_location,destination,purpose,num_passengers,meeting_point,request_type,requester_name,requester_email,requester_department)
select ('18300000-0000-4000-8000-00000000003'||n)::uuid,'PRIVATE-TRIP-'||n,id,department_id,
  case n when 3 then 'pending_approval' else 'assigned' end,'business_trip',current_date+n,'08:00','09:00',
  'Office','Sensitive stop','Purpose',1,'front_area',case n when 1 then 'outside_company' else 'overtime' end,
  full_name,email,'IT' from public.profiles cross join generate_series(1,3)n where employee_id='PRIVACY-2';
insert into public.booking_passengers(booking_id,name,seq)
select id,'Another rider',0 from public.bookings where booking_no like 'PRIVATE-TRIP-%';
insert into public.overtime_employees(booking_id,employee_id,employee_name,work_description,work_start,work_end,total_weekly_hours,bus_stop)
select id,'OTHER','Other rider','private HR detail','06:00','08:00',8,'private address' from public.bookings
where booking_no like 'PRIVATE-TRIP-%' and request_type='overtime';
insert into public.vehicle_assignments(booking_id,vehicle_id,driver_id,assigned_by)
select id,'18300000-0000-4000-8000-000000000011','18300000-0000-4000-8000-000000000021','18300000-0000-4000-8000-000000000001'
from public.bookings where booking_no in ('PRIVATE-TRIP-1','PRIVATE-TRIP-2');
insert into public.workflow_outbox(id,booking_id,event_type,deduplication_key,payload,correlation_id,status)
values ('18300000-0000-4000-8000-000000000041','18300000-0000-4000-8000-000000000031','admin.request_ready',
  'privacy-retry','{}',gen_random_uuid(),'failed');

set local role authenticated;
select set_config('request.jwt.claim.sub','18300000-0000-4000-8000-000000000002',true);
do $$ declare directory jsonb:=public.booking_fleet_display(); begin
  assert (select count(*) from public.drivers)=0 and (select count(*) from public.vehicles)=0;
  assert jsonb_array_length(directory->'vehicles')=1 and jsonb_array_length(directory->'drivers')=1;
  assert not ((directory#>'{drivers,0}') ?| array['phone','license_number','license_expiry','notes','employee_id']);
  assert (select count(*) from public.booking_passengers)=2 and (select count(*) from public.overtime_employees)=1;
  assert (select count(*) from public.vehicle_assignments)=1;
  assert (select count(*) from public.active_approver_directory)>0;
end $$;
select set_config('request.jwt.claim.sub','18300000-0000-4000-8000-000000000005',true);
do $$ begin
  assert (select count(*) from public.bookings)=0 and (select count(*) from public.overtime_employees)=0;
  assert public.booking_fleet_display()='{"drivers":[],"vehicles":[]}'::jsonb;
end $$;
select set_config('request.jwt.claim.sub','18300000-0000-4000-8000-000000000003',true);
do $$ begin
  assert public.booking_fleet_display()#>>'{drivers,0,user_id}'=auth.uid()::text;
  assert (select count(*) from public.overtime_employees)=1;
end $$;
select set_config('request.jwt.claim.sub','18300000-0000-4000-8000-000000000004',true);
do $$ begin assert (select count(*) from public.overtime_employees)=2; end $$;
select set_config('request.jwt.claim.sub','18300000-0000-4000-8000-000000000001',true);
do $$ begin
  assert (select count(*) from public.drivers)=1 and (select count(*) from public.vehicles)=2;
  assert (select count(*) from public.overtime_employees)=2;
end $$;
do $test$ declare subject text; cmd text; begin
  foreach subject in array array['18300000-0000-4000-8000-000000000006', -- inactive admin
                                  '18300000-0000-4000-8000-000000000099', -- missing profile
                                  '18300000-0000-4000-8000-000000000005'] loop -- unrelated requester
    perform set_config('request.jwt.claim.sub',subject,true);
    foreach cmd in array array[
      $$select public.save_assignment_draft('18300000-0000-4000-8000-000000000031','18300000-0000-4000-8000-000000000011','18300000-0000-4000-8000-000000000021','')$$,
      $$select public.record_driver_dispatch_event(array['18300000-0000-4000-8000-000000000031'::uuid],'unit','sent')$$,
      $$select public.admin_retry_workflow_delivery('18300000-0000-4000-8000-000000000041')$$,
      $$select public.admin_workflow_delivery_overview(10)$$,
      $$select public.set_ga_notification_read('18300000-0000-4000-8000-000000000041',true)$$
    ] loop
      begin
        execute cmd;
        raise exception 'Unexpectedly allowed %',cmd;
      exception when insufficient_privilege then null;
        when raise_exception then
          if sqlerrm !~* 'admin (access|role) required' then raise; end if;
      end;
    end loop;
  end loop;
end $test$;
reset role;
update public.profiles set is_active=false where employee_id='PRIVACY-2';
set local role authenticated;
select set_config('request.jwt.claim.sub','18300000-0000-4000-8000-000000000002',true);
do $$ begin
  assert (select count(*) from public.bookings)=0 and (select count(*) from public.booking_passengers)=0;
  assert (select count(*) from public.active_approver_directory)=0;
end $$;
reset role;
do $$ begin
  assert not exists(select from public.assignment_drafts);
  assert not exists(select from public.driver_dispatch_events);
  assert not exists(select from public.ga_notification_reads);
  assert (select status='failed' from public.workflow_outbox where deduplication_key='privacy-retry');
end $$;
select pass('Active GA operations and booking-scoped directories and rosters');
select * from finish();
rollback;
