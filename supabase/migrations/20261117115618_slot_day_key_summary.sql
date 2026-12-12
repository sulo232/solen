-- Per-day row count plus a fingerprint of the row keys, for the nightly slot generator
-- (app/api/cron/generate-slots): a day is skipped only when both match its candidate set,
-- so a schedule shift or service swap that keeps the count equal is still filled.
-- key_sum = sum of the first 32 bits of md5(staff|service|epoch seconds); the generator
-- computes the same value in JS. Invoker, so availability_slots RLS applies to callers.
create or replace function public.slot_day_key_summary(p_salon_id uuid, p_from date, p_to date)
returns table(day date, total integer, key_sum bigint)
language sql stable security invoker set search_path = public as $$
  select (starts_at at time zone 'Europe/Zurich')::date as day,
    count(*)::int as total,
    coalesce(sum(('x' || substr(md5(staff_member_id::text || '|' || service_id::text || '|' || extract(epoch from starts_at)::bigint::text), 1, 8))::bit(32)::bigint), 0)::bigint as key_sum
  from public.availability_slots
  where salon_id = p_salon_id
    and starts_at >= (p_from::timestamp at time zone 'Europe/Zurich')
    and starts_at < ((p_to + 1)::timestamp at time zone 'Europe/Zurich')
  group by 1
$$;
