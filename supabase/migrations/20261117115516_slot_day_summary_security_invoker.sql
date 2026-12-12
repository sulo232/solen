-- Both day-count functions ran as owner (SECURITY DEFINER) and were executable by anon, so anyone
-- could read per-day booked/blocked counts for any salon. As invoker, availability_slots RLS applies:
-- the public sees available rows only, owners see their own salon, service_role bypasses RLS.
alter function public.slot_day_status_summary(uuid, date, date) security invoker;
alter function public.slot_day_summary(uuid, date, date) security invoker;
