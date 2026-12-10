-- Run with psql -v ON_ERROR_STOP=1 on a disposable, migrated database.
begin;
insert into auth.users(id,email,raw_user_meta_data)
select ('e0000000-0000-0000-0000-00000000000'||n)::uuid,'phase2-'||n||'@example.test',
  jsonb_build_object('employee_id','GA2-'||n,'full_name','Employee '||n)
from generate_series(1,5) n;
update public.profiles set department_id=(select id from public.departments where code='IT'),
  role=case employee_id when 'GA2-1' then 'admin' when 'GA2-4' then 'approver' else 'requester' end
where employee_id like 'GA2-%';
update public.profiles set department_id=(select id from public.departments where code='QA') where employee_id='GA2-5';

set local role authenticated;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000001',true);
do $$
declare
  cmd jsonb := '{"key":"ec000000-0000-0000-0000-000000000001","requestType":"outside_company",
    "employeeIds":["e0000000-0000-0000-0000-000000000002","e0000000-0000-0000-0000-000000000003"],
    "usingDate":"2030-01-10","startTime":"09:00","endTime":"11:00","pickupLocation":"Office","destination":"Plant",
    "purpose":"Factory visit","meetingPoint":"front_area","verificationMode":"tiger_space",
    "createdBy":"e0000000-0000-0000-0000-000000000005"}';
  result jsonb;
  alternate jsonb;
begin
  assert not has_function_privilege('anon','public.create_ga_assisted_booking(jsonb)','execute');
  assert not has_function_privilege('authenticated','public.issue_ga_assisted_review_link(text,text)','execute');
  assert not has_table_privilege('authenticated','public.ga_assisted_booking_commands','insert');
  result := public.create_ga_assisted_booking(cmd);
  assert result->>'status'='pending_approval' and result->>'bookingNo' is not null;
  assert result = public.create_ga_assisted_booking(cmd);
  begin perform public.create_ga_assisted_booking(cmd || '{"destination":"Other"}');
    raise exception 'Expected key conflict'; exception when unique_violation then null; end;
  alternate := cmd || jsonb_build_object('key',gen_random_uuid());
  begin perform public.create_ga_assisted_booking(alternate || '{"usingDate":"2000-01-01"}');
    raise exception 'Expected past service date rejection'; exception when invalid_parameter_value then null; end;
  begin perform public.create_ga_assisted_booking(alternate || jsonb_build_object('purpose',repeat('a',1001)));
    raise exception 'Expected long purpose rejection'; exception when invalid_parameter_value then null; end;
  begin perform public.create_ga_assisted_booking(alternate || jsonb_build_object('employeeIds',
      jsonb_build_array(cmd#>>'{employeeIds,0}',cmd#>>'{employeeIds,0}')));
    raise exception 'Expected duplicate employee rejection'; exception when invalid_parameter_value then null; end;
  begin perform public.create_ga_assisted_booking(alternate || jsonb_build_object('employeeIds',
      jsonb_build_array(cmd#>>'{employeeIds,0}','e0000000-0000-0000-0000-000000000005')));
    raise exception 'Expected mixed department rejection'; exception when invalid_parameter_value then null; end;
  begin perform public.create_ga_assisted_booking(alternate || '{"employeeIds":["e0000000-0000-0000-0000-000000000005"]}');
    raise exception 'Expected missing approver rejection'; exception when invalid_parameter_value then null; end;
  begin perform public.create_ga_assisted_booking(alternate || '{"verificationMode":"manager_exception"}');
    raise exception 'Expected off-site exception rejection'; exception when invalid_parameter_value then null; end;
  begin perform public.create_ga_assisted_booking(alternate || '{"requestType":"overtime"}');
    raise exception 'Expected multi-employee Tiger Space rejection'; exception when invalid_parameter_value then null; end;
  perform public.create_ga_assisted_booking(alternate || jsonb_build_object('requestType','overtime',
    'employeeIds',jsonb_build_array(cmd#>>'{employeeIds,0}')));
  perform public.create_ga_assisted_booking(alternate || jsonb_build_object('key',gen_random_uuid(),
    'requestType','overtime','verificationMode','manager_exception'));
  perform set_config('request.jwt.claims','{"exp":1}',true);
  begin perform public.create_ga_assisted_booking(cmd);
    raise exception 'Expected expired session rejection'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000004',true);
  begin perform public.create_ga_assisted_booking(cmd);
    raise exception 'Expected non-admin rejection'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare
  b public.bookings;
  a public.workflow_action_issuances;
  o public.workflow_outbox;
  decision jsonb;
begin
  assert (select count(*) from public.ga_assisted_booking_commands)=3;
  assert (select count(*) from public.workflow_outbox where event_type='request.approval_requested')=1;
  assert (select count(*) from public.workflow_outbox where event_type='admin.request_ready'
    and payload->>'assistedOt'='true')=2;
  assert (select count(distinct payload->>'verificationMode') from public.workflow_outbox where event_type='admin.request_ready')=2;
  select * into strict b from public.bookings where request_type='outside_company';
  assert b.created_by='e0000000-0000-0000-0000-000000000001' and b.request_origin='hr_direct'
    and b.requester_id='e0000000-0000-0000-0000-000000000002' and b.approver_id='e0000000-0000-0000-0000-000000000004'
    and b.num_passengers=2 and not b.urgent;
  assert (select array_agg(employee_profile_id order by seq) from public.booking_passengers where booking_id=b.id)
    = array['e0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000003']::uuid[];
  select * into strict a from public.workflow_action_issuances where booking_id=b.id;
  select * into strict o from public.workflow_outbox where booking_id=b.id;
  assert o.payload->>'actionId'=a.action_key and o.payload#>>'{recipient,email}'=a.subject_email
    and (o.payload#>>'{cardInput,expiresAt}')::timestamptz=a.expires_at and not o.payload ? 'reviewToken';
  perform public.issue_ga_assisted_review_link(a.action_key,repeat('e',64));
  perform public.issue_ga_assisted_review_link(a.action_key,repeat('e',64));
  assert (select count(*) from public.request_access_tokens where booking_id=b.id)=1;
  decision := public.execute_approval_command(a.action_key,repeat('c',64),b.id,'approved',a.expected_version,
    a.subject_email,'29:phase2','Department approver','','teams',gen_random_uuid(),a.expires_at,
    null,null,null,'{"schemaVersion":1}'::jsonb);
  assert decision->>'status'='approved' and (select status='approved' from public.bookings where id=b.id);
  begin perform public.issue_ga_assisted_review_link(a.action_key,repeat('e',64));
    raise exception 'Expected stale action rejection'; exception when invalid_parameter_value then null; end;

  select * into strict b from public.bookings where request_type='overtime' and ot_verification_mode='tiger_space';
  assert b.status='approved' and b.ot_verification_status='pending' and b.num_passengers=1;
  assert (select array_agg(employee_id order by seq) from public.overtime_employees where booking_id=b.id)
    = array['GA2-2'];
  select * into strict b from public.bookings where request_type='overtime' and ot_verification_mode='manager_exception';
  assert b.status='approved' and b.ot_verification_status='not_required' and b.num_passengers=2;
  assert (select array_agg(employee_id order by seq) from public.overtime_employees where booking_id=b.id)
    = array['GA2-2','GA2-3'];
end $$;
update public.profiles set is_active=false where employee_id='GA2-1';
set local role authenticated;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-000000000001',true);
do $$ begin
  begin perform public.create_ga_assisted_booking('{}');
    raise exception 'Expected inactive admin rejection'; exception when insufficient_privilege then null; end;
end $$;
rollback;
