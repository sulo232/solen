import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  actor: 'customer' as string | null, booking: {} as any, slot: {} as any,
  lookupFilters: [] as any[], windowArgs: null as any, windowCheck: [] as any[],
  fits: true, windowError: false, rpc: vi.fn(), send: vi.fn(),
}));

function client() {
  return { from(table: string) {
    const filters: [string, unknown][] = [];
    const result = () => {
      if (table === 'availability_slots') { h.lookupFilters = filters; return { data: h.slot, error: null }; }
      return { data: null, error: null };
    };
    const q: any = {
      select: () => q, limit: () => q,
      eq: (key: string, value: unknown) => { filters.push([key, value]); return q; },
      maybeSingle: async () => result(),
      then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject),
    };
    return q;
  }, rpc: h.rpc };
}
vi.mock('@/lib/supabase', () => ({ getSessionUser: async () => ({ supabase: client() }), createAdminSupabaseClient: () => client() }));
vi.mock('@/lib/bookings/authorize', () => ({ resolveBookingActor: async () => ({ actor: h.actor, booking: h.booking, userId: h.actor === 'customer' ? 'user' : null }) }));
vi.mock('@/lib/ratelimit', () => ({ applyRateLimit: async () => null, bookingLimiter: {}, getClientIp: () => 'ip' }));
vi.mock('@/lib/slots/booking-window', () => ({ loadBookingWindow: async (_client: unknown, input: any) => {
  h.windowArgs = input;
  if (h.windowError) throw new Error('schedule unavailable');
  return (...args: any[]) => { h.windowCheck = args; return h.fits; };
} }));
vi.mock('@/lib/email', () => ({ sendEmail: h.send, bookingReschedule: () => ({}) }));
import { POST } from '@/app/api/bookings/[id]/reschedule/route';

const oldStart = '2030-01-10T09:00:00.000Z';
const oldEnd = '2030-01-10T10:05:00.000Z';
const start = '2030-01-11T09:00:00.000Z';
const end = '2030-01-11T10:05:00.000Z';
const post = (patch: Record<string, unknown> = {}) => POST(new NextRequest('http://localhost/api/bookings/booking/reschedule', {
  method: 'POST', body: JSON.stringify({ new_starts_at: start, new_ends_at: end, ...patch }),
}), { params: Promise.resolve({ id: 'booking' }) });

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
  h.actor = 'customer'; h.booking = { id: 'booking', user_id: 'user', guest_email: null, salon_id: 'salon', service_id: 'primary', staff_member_id: 'stylist', slot_id: 'old-slot', updated_at: '2029-12-01T00:00:00Z', starts_at: oldStart, ends_at: oldEnd, status: 'confirmed', extras_addons: JSON.stringify([{ id: 'primary', option_id: 'option' }, { id: 'extra' }]) };
  h.slot = { id: 'new-slot', salon_id: 'salon', service_id: 'primary', staff_member_id: 'stylist', starts_at: start, ends_at: '2030-01-11T09:30:00.000Z', price_override: null, status: 'available' };
  h.lookupFilters = []; h.windowArgs = null; h.windowCheck = []; h.fits = true; h.windowError = false;
  h.rpc.mockReset().mockResolvedValue({ data: 'booking', error: null }); h.send.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('reschedule full booked interval', () => {
  it.each(['customer', 'guest'])('%s claims the exact new interval and checks the real full service set', async (actor) => {
    h.actor = actor;
    if (actor === 'guest') h.booking.user_id = null;
    const res = await post();
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect(h.lookupFilters).toEqual(expect.arrayContaining([['salon_id', 'salon'], ['service_id', 'primary'], ['staff_member_id', 'stylist'], ['starts_at', start], ['status', 'available']]));
    expect(h.windowArgs).toMatchObject({ salonId: 'salon', staffId: 'stylist', serviceIds: ['primary', 'extra'] });
    expect(h.windowCheck).toEqual(['stylist', start, 65]);
    expect(h.rpc).toHaveBeenCalledWith('reschedule_booking', { p_booking_id: 'booking', p_user_id: actor === 'guest' ? null : 'user', p_updated_at: '2029-12-01T00:00:00Z', p_old_slot_id: 'old-slot', p_new_slot_id: 'new-slot', p_starts_at: start, p_ends_at: end, p_offered_end: '2030-01-11T09:30:00.000Z', p_price_override: null });
    expect(await res.json()).toEqual({ success: true, booking: { id: 'booking', slot_id: 'new-slot', starts_at: start, ends_at: end } });
  });

  it('refuses a different end, past time, mismatched slot start or identity and unauthenticated access before mutation', async () => {
    for (const overrides of [{ new_ends_at: '2030-01-11T10:04:00.000Z' }, { new_starts_at: '2029-12-01T09:00:00.000Z', new_ends_at: '2029-12-01T10:05:00.000Z' }]) {
      expect((await post(overrides)).status).toBe(400);
    }
    h.slot.starts_at = '2030-01-11T09:01:00.000Z'; expect((await post()).status).toBe(409);
    h.slot.starts_at = start; h.slot.staff_member_id = 'other'; expect((await post()).status).toBe(409);
    h.slot.staff_member_id = 'stylist'; h.slot.salon_id = 'other'; expect((await post()).status).toBe(409);
    h.slot.salon_id = 'salon'; h.slot.service_id = 'other'; expect((await post()).status).toBe(409);
    h.actor = null; expect((await post()).status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalled(); expect(h.send).not.toHaveBeenCalled();
  });

  it('refuses unavailable windows and failed reads without claiming', async () => {
    h.fits = false; expect((await post()).status).toBe(409);
    h.windowError = true; expect((await post()).status).toBe(503);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['P0002', 409, 'SLOT_TAKEN'],
    ['23P01', 409, 'SLOT_TAKEN'],
    ['XX000', 503, 'DB_ERROR'],
  ])('atomic move error %s fails without email', async (errorCode, status, code) => {
    h.rpc.mockResolvedValue({ data: null, error: { code: errorCode } });
    const res = await post();
    expect(res.status).toBe(status); expect(await res.json()).toMatchObject({ code });
    expect(h.send).not.toHaveBeenCalled();
  });

  it.each([null, 'wrong-id'])('unexpected atomic result %s fails closed without email', async (data) => {
    h.rpc.mockResolvedValue({ data, error: null });
    const res = await post(); expect(res.status).toBe(503); expect(await res.json()).toMatchObject({ code: 'DB_ERROR' });
    expect(h.send).not.toHaveBeenCalled();
  });

  it('returns 503 without email when the atomic RPC throws', async () => {
    h.rpc.mockRejectedValue(new Error('network failed'));
    const res = await post(); expect(res.status).toBe(503); expect(await res.json()).toMatchObject({ code: 'DB_ERROR' });
    expect(h.send).not.toHaveBeenCalled();
  });
});
