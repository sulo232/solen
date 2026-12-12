-- A claim may shorten a slot for an option or extend it for a longer visit.
-- Preserve the offered interval in the same row lock as the availability CAS.
-- Existing rows and legacy claims have no saved duration and are left alone.
set local lock_timeout = '3s';

alter table public.availability_slots
  add column if not exists offered_duration interval;

create or replace function public.preserve_slot_end_on_release()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if old.status = 'available' and new.status = 'booked' and new.ends_at is distinct from old.ends_at then
    new.offered_duration := old.ends_at - old.starts_at;
  elsif new.status = 'available' then
    if old.offered_duration is not null then
      new.ends_at := new.starts_at + old.offered_duration;
    end if;
    new.offered_duration := null;
  else
    new.offered_duration := old.offered_duration;
  end if;
  return new;
end;
$$;

revoke execute on function public.preserve_slot_end_on_release() from public, anon, authenticated;

create or replace trigger preserve_slot_end_on_release
  before update on public.availability_slots
  for each row execute function public.preserve_slot_end_on_release();
