-- Only the server calls this after authorizing the customer or guest and
-- validating services, staff, absences and operating hours. The three writes
-- share one transaction so a failed release cannot leave a second hold.
create or replace function public.reschedule_booking(
  p_booking_id uuid, p_user_id uuid, p_updated_at timestamptz,
  p_old_slot_id uuid, p_new_slot_id uuid, p_starts_at timestamptz,
  p_ends_at timestamptz, p_offered_end timestamptz, p_price_override numeric
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  original public.bookings%rowtype;
begin
  select * into strict original from public.bookings
  where id = p_booking_id and user_id is not distinct from p_user_id
    and updated_at is not distinct from p_updated_at
    and slot_id = p_old_slot_id and status in ('pending','confirmed')
    and staff_member_id is not null
    and starts_at >= now() + interval '24 hours'
    and p_starts_at > now() and p_ends_at > p_starts_at
    and ends_at - starts_at = p_ends_at - p_starts_at
  for update;

  update public.availability_slots
  set status = 'booked', booking_id = original.id,
      booked_by = original.user_id, ends_at = p_ends_at
  where id = p_new_slot_id and status = 'available' and booking_id is null
    and starts_at = p_starts_at and ends_at = p_offered_end
    and price_override is not distinct from p_price_override
    and staff_member_id = original.staff_member_id
    and service_id = original.service_id and salon_id = original.salon_id;
  if not found then raise no_data_found; end if;

  update public.bookings
  set slot_id = p_new_slot_id, starts_at = p_starts_at,
      ends_at = p_ends_at, updated_at = now()
  where id = original.id;
  if not found then raise no_data_found; end if;

  update public.availability_slots
  set status = 'available', booking_id = null, booked_by = null
  where id = p_old_slot_id and booking_id = original.id and status = 'booked'
    and salon_id = original.salon_id and service_id = original.service_id
    and staff_member_id = original.staff_member_id
    and starts_at = original.starts_at and ends_at = original.ends_at;
  if not found then raise no_data_found; end if;

  return original.id;
end;
$$;

revoke execute on function public.reschedule_booking(uuid,uuid,timestamptz,uuid,uuid,timestamptz,timestamptz,timestamptz,numeric)
  from public, anon, authenticated;
grant execute on function public.reschedule_booking(uuid,uuid,timestamptz,uuid,uuid,timestamptz,timestamptz,timestamptz,numeric)
  to service_role;
