-- Two genuine approval actions feed one imported two-seat vehicle. Confirm one
-- individual notice and inspect its queued envelope locally without a worker.
begin;
insert into auth.users(id,email,raw_user_meta_data) select ('f1ac0000-0000-0000-0000-00000000000'||n)::uuid,
  'pilot-journey-'||n||'@example.test',jsonb_build_object('employee_id','PILOT-FLOW-'||n,'full_name','Pilot Employee '||n)
  from generate_series(1,4)n;
insert into public.departments(code,name) values('PILOT-FLOW','Pilot Workflow');
update public.profiles set department_id=(select id from public.departments where code='PILOT-FLOW'),
  role=case employee_id when 'PILOT-FLOW-1' then 'admin' when 'PILOT-FLOW-4' then 'approver' else 'requester' end
  where employee_id like 'PILOT-FLOW-%';
insert into public.department_approvers(department_id,approver_id)
  select department_id,id from public.profiles where employee_id='PILOT-FLOW-4' on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1ac0000-0000-0000-0000-000000000001',true);
select public.ga_import_fleet_vehicles('[{"licensePlate":"PILOT-FLOW-2","vehicleType":"van","capacity":2,"ownership":"company","active":true}]');
do $$
declare n integer; submitted jsonb;
begin
  for n in 2..3 loop
    submitted:=public.create_ga_assisted_booking(jsonb_build_object('key',gen_random_uuid(),'requestType','outside_company',
      'employeeIds',jsonb_build_array('f1ac0000-0000-0000-0000-00000000000'||n),'usingDate',current_date+24,
      'startTime','08:00','endTime','09:00','pickupLocation','Factory','destination','Bang Na','purpose','Pilot visit','meetingPoint','front_area'));
    assert submitted->>'status'='pending_approval';
  end loop;
end $$;
reset role;
set local role service_role;
do $$
declare a public.workflow_action_issuances; decision jsonb; n int:=0;
begin
  for a in select wa.* from public.workflow_action_issuances wa where wa.subject_email='pilot-journey-4@example.test' loop
    decision:=public.execute_approval_command(a.action_key,encode(extensions.digest(a.action_key,'sha256'),'hex'),a.booking_id,
      'approved',a.expected_version,a.subject_email,'29:pilot-approver','Pilot Approver','','teams',gen_random_uuid(),a.expires_at,
      null,null,null,'{"schemaVersion":1,"adminNotification":{"audience":"admin"}}'::jsonb);
    assert decision->>'status'='approved';
    n:=n+1;
  end loop;
  assert n=2;
end $$;
reset role;
set local role authenticated;
do $$
declare day jsonb; vehicle uuid; selected jsonb; cmd jsonb; preview jsonb; saved jsonb;
begin
  assert public.ga_notification_history(0)->>'unread'='2';
  day:=public.ga_transport_planning(current_date+24);
  select jsonb_agg(p->'key' order by p->>'name') into selected from jsonb_array_elements(day->'passengers') p;
  assert jsonb_array_length(selected)=2;
  select (v->>'id')::uuid into strict vehicle from jsonb_array_elements(public.ga_fleet_directory()->'vehicles')v where v->>'licensePlate'='PILOT-FLOW-2';
  day:=public.ga_save_transport_planning(jsonb_build_object('serviceDate',current_date+24,'version',0,'runs',
    jsonb_build_array(jsonb_build_object('id','f1ac0001-0000-0000-0000-000000000001','vehicleId',vehicle,'pickup','Factory',
    'destination','Bang Na','startTime','08:00','endTime','09:00','passengerKeys',selected))));
  assert day->>'version'='1' and jsonb_array_length(day#>'{runs,0,passengerKeys}')=2;
  cmd:=jsonb_build_object('kind','employee','serviceDate',current_date+24,'version',1,'action','preview','runIds',
    jsonb_build_array('f1ac0001-0000-0000-0000-000000000001'),'passengerKey',selected->>0);
  preview:=public.ga_transport_order(cmd);
  assert preview->>'recipient'='Pilot Employee 2' and preview->>'body' not like '%Pilot Employee 3%';
  cmd:=cmd||jsonb_build_object('action','confirm','confirmed',true,'expectedRecipient',preview->>'recipient','expectedBody',preview->>'body');
  saved:=public.ga_transport_order(cmd);
  assert saved->>'status'='queued' and public.ga_transport_order(cmd)=saved;
end $$;
reset role;
do $$ begin
  assert (select count(*)=2 from public.bookings where requester_employee_id like 'PILOT-FLOW-%' and status='assigned');
  assert (select count(*)=1 from public.workflow_outbox where event_type='assignment.confirmed'
    and payload#>>'{recipient,email}'='pilot-journey-2@example.test' and status='pending' and attempt_count=0);
  assert not exists(select 1 from public.workflow_deliveries);
end $$;
rollback;
