begin;

create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
values
  ('70000000-0000-4000-8000-000000000001', 'queue-owner@example.invalid', now(), '{"full_name":"Queue Owner","employee_id":"UAT-RECOVERY-OWNER"}'),
  ('70000000-0000-4000-8000-000000000002', 'queue-other@example.invalid', now(), '{"full_name":"Queue Reviewer","employee_id":"UAT-RECOVERY-OTHER"}');

update public.profiles set is_active = true where id in
  ('70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002');

insert into public.bookings(booking_no, requester_id, department_id, status, category, using_date, start_time, end_time,
    pickup_location, destination, purpose, num_passengers, meeting_point, request_type, requester_name, requester_email, requester_department)
select 'UAT-RECOVERY-' || lpad(n::text, 4, '0'), p.id, p.department_id,
  case when n = 1 then 'pending_ot_verification' else 'completed' end,
  case when n = 1 then 'overtime_transport' else 'business_trip' end,
  '2035-05-01', '08:00', '09:00', 'UAT office', 'Private UAT stop', 'Synthetic migration test',
  1, 'front_area', case when n = 1 then 'overtime' else 'outside_company' end,
  p.full_name, p.email, 'GA'
from public.profiles p cross join generate_series(1, 1200) n
where p.id = '70000000-0000-4000-8000-000000000001';

select is((select count(*) from public.bookings where booking_no like 'UAT-RECOVERY-%'), 1200::bigint, 'volume loaded');
select is((select booking_no from public.bookings where booking_no like 'UAT-RECOVERY-%'
  order by ga_queue_priority, using_date, start_time, id limit 1), 'UAT-RECOVERY-0001', 'actionable OT request comes first');
select ok(not has_function_privilege('anon', 'public.recover_own_tracking_summary(text,boolean)', 'EXECUTE'), 'anonymous recovery denied');

set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-4000-8000-000000000002', true);
select ok(public.recover_own_tracking_summary('UAT-RECOVERY-0001', false) is null, 'another verified identity has no access');
select ok(public.recover_own_tracking_summary('UAT-RECOVERY-9999', false) is null, 'missing booking has the same result');

select set_config('request.jwt.claim.sub', '70000000-0000-4000-8000-000000000001', true);
select is(public.recover_own_tracking_summary('UAT-RECOVERY-0002', false)->>'requestNo', 'UAT-RECOVERY-0002', 'owner can recover the summary');
select is(public.recover_own_tracking_summary('UAT-RECOVERY-0001', false)->>'destination', '', 'OT recovery withholds the itinerary');
select ok(not (public.recover_own_tracking_summary('UAT-RECOVERY-0002', false) ? 'passengers'), 'recovery does not expose a roster');
select public.recover_own_tracking_summary('UAT-RECOVERY-0002', false);
select public.recover_own_tracking_summary('UAT-RECOVERY-0002', false);
select is(public.recover_own_tracking_summary('UAT-RECOVERY-0002', false)->>'limited', 'true', 'sixth issuance in the window is limited');

reset role;
select * from finish();
rollback;
