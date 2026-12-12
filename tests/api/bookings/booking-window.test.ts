import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const ids = {
  salon: '11111111-1111-4111-8111-111111111111',
  primary: '22222222-2222-4222-8222-222222222222',
  extra: '33333333-3333-4333-8333-333333333333',
  option: '44444444-4444-4444-8444-444444444444',
  staffA: '55555555-5555-4555-8555-555555555555',
  staffB: '66666666-6666-4666-8666-666666666666',
  slotA: '77777777-7777-4777-8777-777777777777',
  slotB: '88888888-8888-4888-8888-888888888888',
  booking: '99999999-9999-4999-8999-999999999999',
};
const state = vi.hoisted(() => ({
  rows: {} as Record<string, any[]>, inserts: [] as any[], deletes: [] as any[],
  eligible: new Set<string>(), scheduleError: false, rollback: 'ok',
}));
const claim = vi.hoisted(() => vi.fn());
const assign = vi.hoisted(() => vi.fn());
const email = vi.hoisted(() => vi.fn());

function client() {
  return {
    from(table: string) {
      let operation = 'select';
      let payload: any;
      const filters: ((row: any) => boolean)[] = [];
      const equalities: [string, unknown][] = [];
      const result = () => {
        if (operation === 'insert') { state.inserts.push(payload); return { data: { ...payload, id: ids.booking }, error: null }; }
        if (operation === 'delete') {
          state.deletes.push({ table, equalities });
          if (state.rollback === 'error') return { data: null, error: { code: 'DELETE_ERROR' } };
          return { data: state.rollback === 'empty' ? [] : [{ id: state.rollback === 'wrong' ? 'wrong' : ids.booking }], error: null };
        }
        return { data: (state.rows[table] ?? []).filter((row) => filters.every((f) => f(row))), error: null };
      };
      const q: any = {
        select: () => q, order: () => q, limit: () => q,
        eq: (column: string, value: unknown) => { equalities.push([column, value]); filters.push((row) => row[column] === value); return q; },
        in: (column: string, values: unknown[]) => { filters.push((row) => values.includes(row[column])); return q; },
        insert: (row: any) => { operation = 'insert'; payload = row; return q; },
        delete: () => { operation = 'delete'; return q; },
        single: async () => { const value = result(); return { ...value, data: Array.isArray(value.data) ? value.data[0] ?? null : value.data }; },
        maybeSingle: async () => { const value = result(); return { ...value, data: Array.isArray(value.data) ? value.data[0] ?? null : value.data }; },
        then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject),
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase', () => ({ createAdminSupabaseClient: () => client() }));
vi.mock('@/lib/auth/request-user', () => ({ resolveRequestUser: async () => ({ user: null, supabase: null }) }));
vi.mock('@/lib/feature-flags', () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock('@/lib/ratelimit', () => ({ applyRateLimit: async () => null, bookingLimiter: {}, bearerVerifyLimiter: {}, getClientIp: () => 'ip' }));
vi.mock('@/lib/bookings/claim-slot', () => ({ claimSlot: claim }));
vi.mock('@/lib/bookings/reference', () => ({ assignReferenceCode: async () => 'REF' }));
vi.mock('@/lib/bookings/auto-assign', () => ({ pickSlotForAnyStaff: assign, countStaffBookingsOnDay: async () => 0 }));
vi.mock('@/lib/slots/booking-window', () => ({ loadBookingWindow: async () => {
  if (state.scheduleError) throw new Error('schedule failed');
  return (staff: string) => state.eligible.has(staff);
} }));
vi.mock('@/lib/email', () => ({ sendEmail: email, bookingConfirmation: () => ({}), salonNewBooking: () => ({}) }));
vi.mock('@/lib/error-report', () => ({ reportError: async () => undefined }));
vi.mock('@/lib/referral/complete-referral', () => ({ completeReferralForFirstBooking: async () => undefined }));
vi.mock('@/lib/points/attribution', () => ({ attributeBookingToSearch: async () => undefined }));

import { POST } from '@/app/api/bookings/route';

const start = '2030-01-10T09:00:00.000Z';
const body = {
  salon_id: ids.salon, service_id: ids.primary, extra_service_ids: [ids.extra], option_ids: [ids.option],
  starts_at: start, payment_method: 'in_person', quoted_total_chf: 85,
  guest_name: 'Guest', guest_phone: '+41791234567', guest_email: 'guest@example.com',
};
const post = (overrides: Record<string, unknown> = {}) => POST(new NextRequest('http://localhost/api/bookings', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ...overrides }),
}));

beforeEach(() => {
  const salon = { id: ids.salon, owner_id: null, name: 'Salon', is_active: true, listed_on_marketplace: true, is_test: false, online_booking_enabled: true, auto_assign_method: 'least_busy', booking_confirmation_mode: 'instant' };
  const service = { id: ids.primary, salon_id: ids.salon, is_active: true, name_de: 'Cut', name_en: 'Cut', price: 50, duration_minutes: 30, buffer_minutes: 5 };
  const slot = { salon_id: ids.salon, service_id: ids.primary, starts_at: start, ends_at: '2030-01-10T09:30:00.000Z', status: 'available', price_override: null, salons: salon, services: service };
  state.rows = {
    availability_slots: [{ ...slot, id: ids.slotA, staff_member_id: ids.staffA }, { ...slot, id: ids.slotB, staff_member_id: ids.staffB }],
    services: [service, { ...service, id: ids.extra, name_de: 'Dry', name_en: 'Dry', price: 45, duration_minutes: 35, buffer_minutes: 0 }],
    service_options: [{ id: ids.option, service_id: ids.primary, name_de: 'Short', name_en: 'Short', price: 40, duration_minutes: 25 }],
    bookings: [], salons: [{ id: ids.salon, cancellation_window_hours: 24 }],
  };
  state.inserts = []; state.deletes = []; state.eligible = new Set([ids.staffB]); state.scheduleError = false; state.rollback = 'ok';
  claim.mockReset().mockResolvedValue({ claimed: true, error: null });
  assign.mockReset().mockImplementation(async (_db, slots) => slots[0]);
  email.mockReset().mockResolvedValue(undefined);
});

describe('booking POST selection and interval', () => {
  it('refuses an unpayable online total before inserting or claiming', async () => {
    state.rows.availability_slots[0].salons.accepts_online_payment = true;
    state.rows.service_options[0].price = 0.25;
    const res = await post({ payment_method: 'online', extra_service_ids: [], quoted_total_chf: 0.25 });
    expect((await res.json()).code).toBe('INVALID_PRICE');
    expect(state.inserts).toEqual([]);
    expect(claim).not.toHaveBeenCalled();
  });

  it('resolves option and extras on the server, filters candidates before assignment and claims the full interval', async () => {
    const res = await post();
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    expect(assign).toHaveBeenCalledOnce();
    expect(assign.mock.calls[0][1].map((s: any) => s.id)).toEqual([ids.slotB]);
    expect(state.inserts).toHaveLength(1);
    expect(state.inserts[0]).toMatchObject({ service_id: ids.primary, staff_member_id: ids.staffB, price_paid: 85, starts_at: start, ends_at: '2030-01-10T10:05:00.000Z' });
    expect(JSON.parse(state.inserts[0].extras_addons)).toEqual([{ id: ids.primary, name: 'Short', price: -10, option_id: ids.option }, { id: ids.extra, name: 'Dry', price: 45 }]);
    expect(claim).toHaveBeenCalledWith(expect.anything(), ids.slotB,
      expect.objectContaining({ booking_id: ids.booking, ends_at: '2030-01-10T10:05:00.000Z' }),
      { salon_id: ids.salon, service_id: ids.primary, staff_member_id: ids.staffB, starts_at: start, ends_at: '2030-01-10T09:30:00.000Z', price_override: null });
    expect(email).toHaveBeenCalledOnce();
  });

  it.each([
    ['bad quote', { quoted_total_chf: 86 }, 409, 'PRICE_CHANGED'],
    ['unknown service', { extra_service_ids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'] }, 400, 'INVALID_SERVICE'],
  ])('%s refuses before a write or email', async (_name, overrides, status, code) => {
    const res = await post(overrides);
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ code });
    expect(state.inserts).toEqual([]); expect(claim).not.toHaveBeenCalled(); expect(email).not.toHaveBeenCalled();
  });

  it('refuses an actual matched slot whose start is in the past', async () => {
    state.rows.availability_slots[0].starts_at = '2020-01-10T09:00:00.000Z';
    const res = await post({ slot_id: ids.slotA, starts_at: undefined });
    expect(res.status).toBe(409); expect(await res.json()).toMatchObject({ code: 'SLOT_TAKEN' });
    expect(state.inserts).toEqual([]); expect(claim).not.toHaveBeenCalled(); expect(email).not.toHaveBeenCalled();
  });

  it('refuses when no candidate can serve the full interval', async () => {
    state.eligible.clear();
    const res = await post();
    expect(res.status).toBe(409); expect(await res.json()).toMatchObject({ code: 'SLOT_TAKEN' });
    expect(assign).not.toHaveBeenCalled(); expect(state.inserts).toEqual([]); expect(email).not.toHaveBeenCalled();
  });

  it('refuses a failed schedule read before any write', async () => {
    state.scheduleError = true;
    const res = await post();
    expect(res.status).toBe(503); expect(await res.json()).toMatchObject({ code: 'DB_ERROR' });
    expect(state.inserts).toEqual([]); expect(email).not.toHaveBeenCalled();
  });

  it.each([
    ['successful rollback', 'ok', 409, 'SLOT_TAKEN'],
    ['wrong id', 'wrong', 500, 'ROLLBACK_FAILED'],
    ['zero rows', 'empty', 500, 'ROLLBACK_FAILED'],
    ['delete failure', 'error', 500, 'ROLLBACK_FAILED'],
  ])('claim conflict with %s does not send mail', async (_name, rollback, status, code) => {
    state.rollback = rollback;
    claim.mockResolvedValue({ claimed: false, error: { code: '23P01' } });
    const res = await post();
    expect(res.status).toBe(status); expect(await res.json()).toMatchObject({ code });
    expect(state.inserts).toHaveLength(1); expect(state.deletes).toEqual([{ table: 'bookings', equalities: [['id', ids.booking]] }]); expect(email).not.toHaveBeenCalled();
  });
});
