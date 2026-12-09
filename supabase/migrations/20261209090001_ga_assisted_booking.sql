begin;

alter table public.booking_passengers
  add column employee_profile_id uuid references public.profiles(id) on delete set null;

-- Names remain historical snapshots. Older free-text passengers have no profile.
create unique index booking_passengers_one_profile_idx
  on public.booking_passengers (booking_id, employee_profile_id)
  where employee_profile_id is not null;

create table public.ga_assisted_booking_commands (
  creator_id uuid not null references public.profiles(id),
  command_key uuid not null,
  command_hash bytea not null,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  result jsonb not null,
  primary key (creator_id, command_key)
);
alter table public.ga_assisted_booking_commands enable row level security;
revoke all on public.ga_assisted_booking_commands from public, anon, authenticated;

create function public.create_ga_assisted_booking(p_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  creator public.profiles;
  lead_profile public.profiles;
  approver public.profiles;
  booking public.bookings;
  receipt public.ga_assisted_booking_commands;
  request_key uuid;
  fingerprint bytea;
  employee_ids uuid[];
  department_name text;
  request_type text := p_command->>'requestType';
  verification text := coalesce(p_command->>'verificationMode','tiger_space');
  meeting text := coalesce(p_command->>'meetingPoint','front_area');
  pickup text := btrim(p_command->>'pickupLocation');
  destination text := btrim(p_command->>'destination');
  purpose text := btrim(p_command->>'purpose');
  service_date date;
  starts time;
  ends time;
  booking_id uuid;
  action_id text;
  expires timestamptz;
  card_input jsonb;
  response jsonb;
begin
  select * into creator from public.profiles where id = auth.uid() and role = 'admin' and is_active for share;
  if not found or (auth.jwt()->>'exp')::numeric <= extract(epoch from clock_timestamp()) then
    raise exception 'Active administrator session required.' using errcode='42501';
  end if;

  request_key := (p_command->>'key')::uuid;
  if request_key is null or request_key = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'A command key is required.' using errcode='22023';
  end if;
  fingerprint := sha256(convert_to((p_command - 'key')::text, 'UTF8'));
  -- Serialize retries before creating any booking or notification.
  perform pg_advisory_xact_lock(hashtextextended(creator.id::text || ':' || request_key::text, 0));
  select * into receipt from public.ga_assisted_booking_commands c
    where c.creator_id = creator.id and c.command_key = request_key;
  if found then
    if receipt.command_hash <> fingerprint then
      raise exception 'Command key already used for another request.' using errcode='23505';
    end if;
    return receipt.result;
  end if;

  if jsonb_typeof(p_command->'employeeIds') is distinct from 'array'
     or jsonb_array_length(p_command->'employeeIds') not between 1 and 20 then
    raise exception 'Select one to twenty employees.' using errcode='22023';
  end if;
  select array_agg(value::uuid order by seq) into employee_ids
    from jsonb_array_elements_text(p_command->'employeeIds') with ordinality ids(value,seq);
  if cardinality(employee_ids) <> (select count(distinct id) from unnest(employee_ids) id) then
    raise exception 'Select each employee exactly once.' using errcode='22023';
  end if;
  perform p.id from public.profiles p where p.id = any(employee_ids) order by p.id for share;
  select * into lead_profile from public.profiles where id = employee_ids[1];
  select name into department_name from public.departments where id = lead_profile.department_id and is_active for share;
  if department_name is null or cardinality(employee_ids) <> (
    select count(*) from public.profiles p where p.id = any(employee_ids) and p.is_active
      and p.department_id = lead_profile.department_id and btrim(p.employee_id) <> ''
      and btrim(p.email) <> '' and btrim(p.full_name) <> ''
  ) then raise exception 'Select active employees from the same department.' using errcode='22023'; end if;

  service_date := (p_command->>'usingDate')::date;
  starts := (p_command->>'startTime')::time;
  ends := (p_command->>'endTime')::time;
  if service_date is null or not isfinite(service_date) or service_date < (now() at time zone 'Asia/Bangkok')::date
     or coalesce(p_command->>'startTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or coalesce(p_command->>'endTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or starts is null or ends is null or ends <= starts
     or coalesce(pickup,'') = '' or coalesce(destination,'') = '' or coalesce(purpose,'') = ''
     or length(pickup) > 500 or length(purpose) > 1000
     or length(destination) > (case when request_type = 'overtime' then 300 else 500 end)
     or meeting not in ('front_area','loading_area') or verification not in ('manager_exception','tiger_space')
     or coalesce(request_type,'') not in ('outside_company','overtime')
     or (request_type = 'outside_company' and verification <> 'tiger_space') then
    raise exception 'Invalid trip details.' using errcode='22023';
  end if;

  if request_type = 'overtime' then
    if verification = 'tiger_space' and cardinality(employee_ids) <> 1 then
      raise exception 'Create a separate Tiger Space booking for each employee.' using errcode='22023';
    end if;
    booking_id := public.create_admin_transport_booking(lead_profile.id, service_date, starts, ends,
      pickup, destination, purpose, meeting, false, null, verification);
    insert into public.overtime_employees (booking_id, employee_id, employee_name, employee_email,
      work_description, work_start, work_end, total_weekly_hours, transport_required, bus_stop, seq)
    select booking_id, p.employee_id, p.full_name, p.email, purpose, starts, ends, 0, true, destination, ids.seq - 1
    from unnest(employee_ids) with ordinality ids(id,seq) join public.profiles p on p.id = ids.id where ids.seq > 1;
    update public.bookings b set num_passengers = cardinality(employee_ids) where b.id = booking_id returning b.* into booking;
    insert into public.workflow_outbox(booking_id,event_type,deduplication_key,payload,correlation_id)
    values (booking.id,'admin.request_ready','ga-assisted:ot:' || booking.id,
      jsonb_build_object('schemaVersion',1,'event','admin.request_ready','audience','admin','assistedOt',true,
        'verificationMode',verification,'requestId',booking.id,'requestNo',booking.booking_no,'requestType',request_type,
        'requesterName',lead_profile.full_name,'requesterDepartment',department_name,'usingDate',service_date,
        'startTime',starts,'endTime',ends,'pickupLocation',pickup,'destination',destination),gen_random_uuid());
  else
    select p.* into approver from public.department_approvers da join public.profiles p on p.id = da.approver_id
      where da.department_id = lead_profile.department_id and da.is_active and p.is_active and p.role = 'approver'
        and btrim(p.email) <> ''
      order by (p.department_id = lead_profile.department_id) desc nulls last, p.id limit 1 for share of da,p;
    if not found then raise exception 'Department has no active approver.' using errcode='22023'; end if;

    insert into public.bookings (requester_id, requester_name, requester_email, requester_employee_id,
      requester_department, department_id, created_by, created_by_name, request_origin, request_type,
      status, category, using_date, start_time, end_time, pickup_location, destination, purpose, meeting_point,
      num_passengers, approver_id, approver_name, approver_email, approval_email_status, confirmation_delivery_status)
    values (lead_profile.id, lead_profile.full_name, lead_profile.email, lead_profile.employee_id,
      department_name, lead_profile.department_id, creator.id, creator.full_name, 'hr_direct', request_type,
      'pending_approval', 'business_trip', service_date, starts, ends, pickup, destination, purpose, meeting,
      cardinality(employee_ids), approver.id, approver.full_name, lower(trim(approver.email)), 'queued','not_configured')
    returning * into booking;

    insert into public.booking_passengers(booking_id,employee_profile_id,name,seq)
    select booking.id, p.id, p.full_name, ids.seq-1 from unnest(employee_ids) with ordinality ids(id,seq)
      join public.profiles p on p.id = ids.id;

    action_id := gen_random_uuid()::text;
    expires := date_trunc('milliseconds', clock_timestamp()) + interval '48 hours';
    perform public.register_approval_action(action_id, booking.id, booking.workflow_version, booking.approver_email, expires);
    card_input := jsonb_build_object('actionId',action_id,'requestId',booking.id,'expectedVersion',booking.workflow_version,
      'expiresAt',expires,'requestNo',booking.booking_no,'requestType',request_type,'requesterName',lead_profile.full_name,
      'requesterDepartment',department_name,'usingDate',service_date,'startTime',starts,'endTime',ends,
      'pickupLocation',pickup,'destination',destination,'purpose',purpose,'numPassengers',cardinality(employee_ids));
    insert into public.workflow_outbox(booking_id,event_type,deduplication_key,payload,correlation_id)
    values (booking.id,'request.approval_requested','ga-assisted:approval:' || booking.id,
      jsonb_build_object('schemaVersion',1,'event','request.approval_requested','audience','approver',
        'actionId',action_id,'requestId',booking.id,'expectedVersion',booking.workflow_version,'expiresAt',expires,
        'requestNo',booking.booking_no,'recipient',jsonb_build_object('email',booking.approver_email),
        'cardInput',card_input),gen_random_uuid());
  end if;

  response := jsonb_build_object('id',booking.id,'bookingNo',booking.booking_no,'status',booking.status);
  insert into public.ga_assisted_booking_commands values (creator.id,request_key,fingerprint,booking.id,response);
  return response;
end;
$$;
revoke all on function public.create_ga_assisted_booking(jsonb) from public,anon;
grant execute on function public.create_ga_assisted_booking(jsonb) to authenticated;

-- The worker derives a stable token for each action. Only its hash reaches PostgreSQL.
create function public.issue_ga_assisted_review_link(p_action_key text,p_token_hash text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  issuance public.workflow_action_issuances;
  booking public.bookings;
begin
  select b.* into booking from public.bookings b join public.workflow_action_issuances a on a.booking_id = b.id
    where a.action_key = p_action_key and b.request_origin = 'hr_direct' and b.request_type = 'outside_company'
      and b.status = 'pending_approval' for update of b;
  select * into issuance from public.workflow_action_issuances where action_key = p_action_key for share;
  if booking.id is null or issuance.used_at is not null or issuance.revoked_at is not null
     or issuance.expires_at <= clock_timestamp() or issuance.expected_version <> booking.workflow_version then
    raise exception 'Approval action is no longer active.' using errcode='22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid token hash.' using errcode='22023';
  end if;
  if exists (select 1 from public.request_access_tokens where booking_id=booking.id and token_type='approval'
      and used_at is null and revoked_at is null and token_hash=p_token_hash) then return; end if;
  update public.request_access_tokens set revoked_at=clock_timestamp()
    where booking_id=booking.id and token_type='approval' and used_at is null and revoked_at is null;
  insert into public.request_access_tokens(booking_id,token_type,token_hash,revision_no,subject_email,expires_at)
    values (booking.id,'approval',p_token_hash,booking.revision_no,issuance.subject_email,issuance.expires_at);
end;
$$;
revoke all on function public.issue_ga_assisted_review_link(text,text) from public,anon,authenticated;
grant execute on function public.issue_ga_assisted_review_link(text,text) to service_role;

notify pgrst,'reload schema';
commit;
