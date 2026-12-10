begin;

alter table public.bookings
  add column ga_queue_priority integer generated always as (
    case
      when status in ('pending_ot_verification', 'approved') then 0
      when status in ('assigned', 'scheduled', 'in_progress') then 1
      when status in ('pending_approval', 'pending_requester_confirmation', 'changes_requested') then 2
      else 3
    end
  ) stored;

create index bookings_ga_queue_order on public.bookings
  (ga_queue_priority, using_date, start_time, id);

commit;
