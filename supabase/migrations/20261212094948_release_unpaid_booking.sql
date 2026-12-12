-- Only for a checkout rejected before it could receive a payment intent.
-- The payment route authenticates the booking's owner or guest before this
-- call. Status, actor, slot and version predicates exclude changed holds.
create or replace function public.release_unpaid_booking(
  p_booking_id uuid, p_user_id uuid, p_slot_id uuid, p_updated_at timestamptz
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  held public.bookings%rowtype;
begin
  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'checkout_price_changed'
  where id = p_booking_id and user_id is not distinct from p_user_id
    and slot_id = p_slot_id and updated_at is not distinct from p_updated_at
    and status = 'pending' and payment_status = 'none' and payment_intent_id is null
    and coalesce(paid_amount, 0) = 0
  returning * into strict held;

  update public.availability_slots
  set status = 'available', booking_id = null, booked_by = null
  where id = p_slot_id and booking_id = held.id and status = 'booked'
    and salon_id = held.salon_id and service_id = held.service_id
    and staff_member_id is not distinct from held.staff_member_id
    and starts_at = held.starts_at and ends_at = held.ends_at;
  if not found then raise no_data_found; end if;

  return held.id;
end;
$$;

revoke execute on function public.release_unpaid_booking(uuid,uuid,uuid,timestamptz)
  from public, anon, authenticated;
grant execute on function public.release_unpaid_booking(uuid,uuid,uuid,timestamptz)
  to service_role;
