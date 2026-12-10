begin;

create function public.tracking_recovery_permit(p_view boolean)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_allowed boolean;
begin
  if not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = v_actor and p.is_active and u.email_confirmed_at is not null and nullif(u.email, '') is not null) then
    return false;
  end if;

  select allowed into v_allowed from public.consume_rate_limit(
    'tracking-recovery:' || case when p_view then 'view:' else 'issue:' end || v_actor::text,
    case when p_view then 30 else 5 end, 900);
  return coalesce(v_allowed, false);
end;
$$;

create function public.recover_own_tracking_summary(p_booking_no text, p_view boolean)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.tracking_recovery_permit(p_view) then
    return jsonb_build_object('limited', true);
  end if;

  select jsonb_build_object(
    'requestNo', b.booking_no, 'status', b.status, 'requestType', b.request_type, 'usingDate', b.using_date,
    'pickupLocation', case when b.request_type = 'overtime' then '' else b.pickup_location end,
    'destination', case when b.request_type = 'overtime' then '' else b.destination end
  ) into v_result
  from public.bookings b
  join auth.users u on u.id = auth.uid()
  where b.booking_no = p_booking_no and b.status <> 'draft'
    and lower(btrim(b.requester_email)) = lower(btrim(u.email))
    and (b.requester_id is null or b.requester_id = u.id)
    and u.email_confirmed_at is not null;

  return v_result;
end;
$$;

revoke all on function public.tracking_recovery_permit(boolean) from public, anon;
revoke all on function public.recover_own_tracking_summary(text, boolean) from public, anon;
grant execute on function public.tracking_recovery_permit(boolean) to authenticated;
grant execute on function public.recover_own_tracking_summary(text, boolean) to authenticated;

commit;
