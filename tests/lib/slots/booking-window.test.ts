import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadBookingWindow } from '@/lib/slots/booking-window';

type Row = Record<string, any>;
const base = (): Record<string, Row[]> => ({
  salons: [{ id: 'salon', vacation_start: null, vacation_end: null }],
  staff_members: [{ id: 'a', salon_id: 'salon', is_active: true }, { id: 'b', salon_id: 'other', is_active: true }],
  staff_services: [{ staff_member_id: 'a', service_id: 'one' }, { staff_member_id: 'a', service_id: 'two' }],
  staff_schedules: [{ id: 's', salon_id: 'salon', staff_member_id: 'a', day_of_week: 1, start_time: '09:00', end_time: '18:00', is_active: true, is_working: true, is_alternate_week: false }],
  salon_closures: [], staff_time_off: [], staff_breaks: [], availability_slots: [],
});
function client(tables: Record<string, Row[]>, failed?: string): SupabaseClient {
  return { from(table: string) {
    let rows = [...(tables[table] ?? [])];
    const q: any = {
      select: () => q,
      eq: (key: string, value: any) => { rows = rows.filter(r => r[key] === value); return q; },
      in: (key: string, values: any[]) => { rows = rows.filter(r => values.includes(r[key])); return q; },
      lt: (key: string, value: any) => { rows = rows.filter(r => r[key] < value); return q; },
      gt: (key: string, value: any) => { rows = rows.filter(r => r[key] > value); return q; },
      lte: (key: string, value: any) => { rows = rows.filter(r => r[key] <= value); return q; },
      gte: (key: string, value: any) => { rows = rows.filter(r => r[key] >= value); return q; },
      order: () => q,
      range: async (a: number, b: number) => ({ data: failed === table ? null : rows.slice(a, b + 1), error: failed === table ? { message: 'failure' } : null }),
      maybeSingle: async () => ({ data: failed === table ? null : rows[0] ?? null, error: failed === table ? { message: 'failure' } : null }),
    }; return q;
  } } as unknown as SupabaseClient;
}
const input = { salonId: 'salon', serviceIds: ['one', 'two'], from: '2026-12-13T23:00:00Z', to: '2026-12-14T23:00:00Z' };
const load = (tables = base(), failed?: string) => loadBookingWindow(client(tables, failed), input);
const t = (hour: number, minute = 0) => `2026-12-14T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`;

describe('booking window', () => {
  it('accepts a full eligible interval and rejects absent, foreign and outside-hours staff', async () => {
    const can = await load();
    expect(can('a', t(8), 90)).toBe(true);
    expect(can(null, t(8), 90)).toBe(false);
    expect(can('b', t(8), 90)).toBe(false);
    expect(can('a', t(16, 30), 31)).toBe(false);
    expect(can('a', t(16, 30), 30)).toBe(true);
    expect(can('a', t(8), NaN)).toBe(false);
  });
  it('requires all mappings, and treats no mappings as unrestricted', async () => {
    const data = base(); data.staff_services.pop();
    expect((await load(data))('a', t(8), 60)).toBe(false);
    data.staff_services = [];
    expect((await load(data))('a', t(8), 60)).toBe(true);
  });
  it('honors closed, leave, vacation and alternate-week rules', async () => {
    const data = base();
    data.salon_closures.push({ id: 'c', salon_id: 'salon', start_date: '2026-12-14', end_date: '2026-12-14' });
    expect((await load(data))('a', t(8), 60)).toBe(false);
    data.salon_closures = []; data.staff_time_off.push({ id: 'l', salon_id: 'salon', staff_member_id: 'a', status: 'approved', start_date: '2026-12-14', end_date: '2026-12-14' });
    expect((await load(data))('a', t(8), 60)).toBe(false);
    data.staff_time_off[0].status = 'pending';
    expect((await load(data))('a', t(8), 60)).toBe(true);
    data.salons[0].vacation_start = data.salons[0].vacation_end = '2026-12-14';
    expect((await load(data))('a', t(8), 60)).toBe(false);
    data.salons[0].vacation_start = null; data.salons[0].vacation_end = null;
    data.staff_schedules[0].is_alternate_week = true; data.staff_schedules[0].alternate_week_parity = 0;
    expect((await load(data))('a', t(8), 60)).toBe(false);
    data.staff_schedules[0].alternate_week_parity = 1;
    expect((await load(data))('a', t(8), 60)).toBe(true);
  });
  it('rejects overlapping weekly and date-specific breaks, but permits touching boundaries', async () => {
    const data = base(); data.staff_breaks.push({ id:'b', salon_id:'salon', staff_member_id:'a', day_of_week:1, specific_date:null, start_time:'12:00', end_time:'13:00' });
    let can = await load(data);
    expect(can('a', t(10), 60)).toBe(true);
    expect(can('a', t(10, 30), 60)).toBe(false);
    data.staff_breaks[0].specific_date = '2026-12-15';
    can = await load(data); expect(can('a', t(10, 30), 60)).toBe(true);
    data.staff_breaks[0].specific_date = '2026-12-14';
    expect((await load(data))('a', t(10, 30), 60)).toBe(false);
  });
  it('includes conflicts beginning before the queried day, and honors half-open ends', async () => {
    const data = base(); data.availability_slots.push({ id:'x', salon_id:'salon', staff_member_id:'a', status:'booked', starts_at:'2026-12-13T22:30:00Z', ends_at:t(8, 30) });
    const can = await load(data);
    expect(can('a', t(8), 60)).toBe(false);
    expect(can('a', t(8, 30), 60)).toBe(true);
  });
  it('fails closed on reads and invalid windows', async () => {
    await expect(load(base(), 'staff_breaks')).rejects.toThrow('Booking window data unavailable');
    await expect(loadBookingWindow(client(base()), { ...input, from: 'bad' })).rejects.toThrow('Invalid booking window');
  });
  it('uses Zurich boundaries on the spring clock change and refuses nonexistent schedule times', async () => {
    const data = base();
    Object.assign(data.staff_schedules[0], { day_of_week: 0, start_time: '01:00', end_time: '04:00' });
    const spring = { ...input, from: '2026-03-28T23:00:00Z', to: '2026-03-29T22:00:00Z' };
    let can = await loadBookingWindow(client(data), spring);
    expect(can('a', '2026-03-29T00:30:00Z', 60)).toBe(true);
    data.staff_schedules[0].start_time = '02:30';
    can = await loadBookingWindow(client(data), spring);
    expect(can('a', '2026-03-29T01:30:00Z', 30)).toBe(false);
  });
  it('reads later pages before deciding on a conflict', async () => {
    const data = base(); data.availability_slots = Array.from({length: 1001}, (_, i) => ({ id: String(i).padStart(4, '0'), salon_id:'salon', staff_member_id:'a', status:'blocked', starts_at: i === 1000 ? t(8, 30) : t(12), ends_at: i === 1000 ? t(9) : t(13) }));
    expect((await load(data))('a', t(8), 60)).toBe(false);
  });
});
