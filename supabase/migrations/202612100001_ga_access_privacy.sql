begin;

-- A missing active profile must compare unequal to every application role,
-- including in legacy PL/pgSQL guards using <>.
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
    when public.app_role()='driver' then exists (
      select 1 from public.vehicle_assignments a join public.drivers d on d.id=a.driver_id
      where a.booking_id=p_booking_id and d.user_id=auth.uid() and d.is_active
    )
    else false
  end
$$;

create or replace view public.active_approver_directory as
select p.id,p.full_name,p.email,d.name as department_name
from public.profiles p left join public.departments d on d.id=p.department_id
where p.role='approver' and p.is_active and (select public.app_role())<>'';

-- Base booking RLS already restricts this subquery to bookings visible to the caller.
-- A requester may edit their submitted roster while the request is still editable.
-- Operational OT group assignments are reserved for GA, the assigned driver and
-- a department approver acting in their authorized department.
create function public.can_read_booking_roster(p_booking_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.bookings b where b.id=p_booking_id and (
      b.request_type <> 'overtime' or b.status in ('draft','pending_approval','pending_ot_verification','changes_requested')
      or public.can_view_booking(b.id,null,b.department_id)
    )
  )
$$;
revoke all on function public.can_read_booking_roster(uuid) from public,anon,authenticated;
grant execute on function public.can_read_booking_roster(uuid) to authenticated;
alter policy passengers_read on public.booking_passengers using (public.can_read_booking_roster(booking_id));
alter policy overtime_employees_read on public.overtime_employees using (public.can_read_booking_roster(booking_id));
alter policy assignments_read on public.vehicle_assignments using (public.can_read_booking_roster(booking_id));

alter policy vehicles_read on public.vehicles using ((select public.app_role()) = 'admin');
alter policy drivers_read on public.drivers using ((select public.app_role()) = 'admin');
alter policy department_approvers_read on public.department_approvers using (
  (select public.app_role()) = 'admin' or
  ((select public.app_role()) = 'approver' and approver_id = (select auth.uid()))
);

-- Booking details need display labels even when a resource is archived.
-- Driver documents, private notes and the master directory stay GA-only.
create function public.booking_fleet_display() returns jsonb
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
      select d.id,d.full_name,d.is_active,
        case when c.role='driver' and d.user_id=c.id then c.id end as user_id
      from public.drivers d, caller c
      where d.id in (select driver_id from assigned) or (c.role='driver' and d.user_id=c.id)
    ) d
  ),'[]'::jsonb))
$$;
revoke all on function public.booking_fleet_display() from public,anon,authenticated;
grant execute on function public.booking_fleet_display() to authenticated;

commit;
