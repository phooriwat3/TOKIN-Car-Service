begin;

-- Keep the previous RPC signature for older clients. The legacy urgency arguments
-- are ignored. CREATE OR REPLACE preserves the existing execution grants.
create or replace function public.create_admin_transport_booking(
  p_employee_profile_id uuid,
  p_using_date date,
  p_start_time time,
  p_end_time time,
  p_pickup_location text,
  p_destination text,
  p_purpose text,
  p_meeting_point text default 'front_area',
  p_urgent boolean default false,
  p_urgent_reason text default null,
  p_verification_mode text default 'tiger_space'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  employee_profile record;
  admin_profile record;
  new_booking_id uuid;
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Admin role required.';
  end if;

  select p.id, p.employee_id, p.full_name, p.email, p.department_id,
         d.name as department_name
    into employee_profile
  from public.profiles p
  join public.departments d on d.id = p.department_id
  where p.id = p_employee_profile_id and p.is_active;

  if employee_profile.id is null then
    raise exception 'Active employee profile not found.';
  end if;
  if nullif(btrim(coalesce(employee_profile.email, '')), '') is null then
    raise exception 'The employee profile must have an email address.';
  end if;

  select p.id, p.full_name into admin_profile
  from public.profiles p
  where p.id = auth.uid() and p.is_active;

  if p_using_date is null then raise exception 'Using date is required.'; end if;
  if p_start_time is null or p_end_time is null or p_end_time <= p_start_time then
    raise exception 'End time must be later than start time.';
  end if;
  if nullif(btrim(coalesce(p_pickup_location, '')), '') is null
     or nullif(btrim(coalesce(p_destination, '')), '') is null
     or nullif(btrim(coalesce(p_purpose, '')), '') is null then
    raise exception 'Pickup, destination, and reason are required.';
  end if;
  if p_meeting_point not in ('front_area', 'loading_area') then
    raise exception 'Invalid meeting point.';
  end if;
  if p_verification_mode not in ('tiger_space', 'manager_exception') then
    raise exception 'Invalid OT verification mode.';
  end if;

  insert into public.bookings (
    requester_id, requester_name, requester_email, requester_employee_id,
    requester_department, department_id, status, request_type, category,
    using_date, start_time, end_time, pickup_location, destination, purpose,
    num_passengers, meeting_point, vehicle_type_pref, driver_required,
    after_hours, overtime_transport,
    approval_email_status, requester_notification_status,
    source_system, source_confirmed, ot_verification_status,
    ot_verification_mode, ot_verification_note,
    request_origin, created_by, created_by_name
  ) values (
    employee_profile.id, employee_profile.full_name, employee_profile.email,
    employee_profile.employee_id, employee_profile.department_name,
    employee_profile.department_id, 'approved', 'overtime', 'overtime_transport',
    p_using_date, p_start_time, p_end_time, btrim(p_pickup_location),
    btrim(p_destination), btrim(p_purpose), 1, p_meeting_point, 'any', true,
    true, true, 'not_configured', 'pending', 'transport_portal', false,
    case when p_verification_mode = 'manager_exception' then 'not_required' else 'pending' end,
    p_verification_mode,
    case when p_verification_mode = 'manager_exception'
      then 'Manager exception confirmed by HR; no Tiger Space record is expected.'
      else 'HR created the transport request before Tiger Space verification.' end,
    'hr_direct', admin_profile.id, admin_profile.full_name
  )
  returning id into new_booking_id;

  insert into public.overtime_employees (
    booking_id, employee_id, employee_name, employee_email,
    work_description, work_start, work_end, total_weekly_hours,
    transport_required, bus_stop, seq
  ) values (
    new_booking_id, employee_profile.employee_id, employee_profile.full_name,
    employee_profile.email, btrim(p_purpose), p_start_time, p_end_time, 0,
    true, btrim(p_destination), 0
  );

  return new_booking_id;
end;
$$;

-- Clients with existing row-level write permissions can also write directly.
-- New requests always use the normal workflow. Editing an older booking must
-- preserve its original metadata, including via the atomic change-request RPC.
create function public.retain_booking_urgency_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.urgent := false;
    new.urgent_reason := null;
  else
    new.urgent := old.urgent;
    new.urgent_reason := old.urgent_reason;
  end if;
  return new;
end;
$$;

revoke all on function public.retain_booking_urgency_history() from public;
create trigger retain_booking_urgency_history
before insert or update of urgent, urgent_reason on public.bookings
for each row execute function public.retain_booking_urgency_history();

commit;
