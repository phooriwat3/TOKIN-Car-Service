begin;

-- Retain profile IDs, driver records and historical assignment references.
update public.profiles set role = 'requester', is_active = false where role = 'driver';
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('requester', 'approver', 'admin', 'finance', 'executive', 'auditor'));

create or replace function public.app_role()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select role from public.profiles where id = (select auth.uid()) and is_active), '')
$$;

create or replace function public.can_view_booking(p_booking_id uuid, p_requester_id uuid, p_department_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when public.app_role() = '' then false
    when p_requester_id = auth.uid() or public.app_role()='admin' then true
    when public.app_role()='approver' then exists (
      select 1 from public.department_approvers
      where department_id=p_department_id and approver_id=auth.uid() and is_active
    )
    else false
  end
$$;

create or replace function public.booking_fleet_display() returns jsonb
language sql stable security definer set search_path = '' as $$
  with caller as materialized (select public.app_role() as role, auth.uid() as id),
  visible as materialized (
    select b.id from public.bookings b, caller c
    where c.role not in ('','admin') and public.can_view_booking(b.id,b.requester_id,b.department_id)
      and public.can_read_booking_roster(b.id)
  ), assigned as (
    select a.vehicle_id,a.driver_id from public.vehicle_assignments a join visible v on v.id=a.booking_id
    union
    select e.assigned_vehicle_id,e.assigned_driver_id from public.overtime_employees e join visible v on v.id=e.booking_id
  )
  select jsonb_build_object('vehicles',coalesce((
    select jsonb_agg(to_jsonb(v) order by v.license_plate) from (
      select id,license_plate,brand,model,vehicle_type,capacity,color,is_active from public.vehicles
      where id in (select vehicle_id from assigned)
    ) v
  ),'[]'::jsonb),'drivers',coalesce((
    select jsonb_agg(to_jsonb(d) order by d.full_name) from (
      select d.id,d.full_name,d.is_active from public.drivers d
      where d.id in (select driver_id from assigned)
    ) d
  ),'[]'::jsonb))
$$;
revoke all on function public.booking_fleet_display() from public,anon,authenticated;
grant execute on function public.booking_fleet_display() to authenticated;

revoke execute on function public.accept_assignment(uuid), public.start_trip(uuid, timestamptz, numeric),
  public.complete_trip(uuid, timestamptz, numeric, numeric, numeric, numeric, text), public.create_line_link_code()
  from public, anon, authenticated;

commit;
