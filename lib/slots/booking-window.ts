import type { SupabaseClient } from '@supabase/supabase-js';
import { zurichHhmm, zurichWallClockToUtc, zurichYmd } from '@/lib/time/zurich';

const PAGE_SIZE = 1000;
const MAX_PAGES = 100;
const DAY_MS = 86_400_000;

type Row = Record<string, any>;

// All queries are scoped before this helper is called. A cap must fail closed,
// because silently dropping a later conflict would offer an unsafe appointment.
export async function readPages(makeQuery: () => any, order: string[]): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let query = makeQuery();
    for (const column of order) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error || !data) throw new Error('Booking window data unavailable');
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
  throw new Error('Booking window data exceeds limit');
}

function clock(day: string, time: unknown): number | null {
  if (typeof time !== 'string') return null;
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(time);
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]), s = Number(match[3] ?? 0);
  if (h > 24 || m > 59 || s > 59 || (h === 24 && (m || s))) return null;
  const date = h === 24 ? addDays(day, 1) : day;
  const instant = zurichWallClockToUtc(date, h === 24 ? 0 : h, m).getTime() + s * 1000;
  const expected = `${String(h === 24 ? 0 : h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return Number.isFinite(instant) && zurichYmd(new Date(instant)) === date && zurichHhmm(new Date(instant)) === expected ? instant : null;
}
function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
function overlap(a: number, b: number, c: number, d: number): boolean {
  return a < d && c < b;
}

/** Load a bounded snapshot; callers must separately resolve a real available primary slot. */
export async function loadBookingWindow(
  admin: SupabaseClient,
  input: { salonId: string; serviceIds: string[]; from: string; to: string; staffId?: string | null },
): Promise<(staffId: string | null, startsAt: string, minutes: number) => boolean> {
  const from = Date.parse(input.from), to = Date.parse(input.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new Error('Invalid booking window');
  const first = zurichYmd(new Date(from)), endDay = zurichYmd(new Date(to));
  const days = (Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS;
  if (!Number.isInteger(days) || days < 1 || days > 60 ||
      zurichWallClockToUtc(first, 0, 0).getTime() !== from ||
      zurichWallClockToUtc(endDay, 0, 0).getTime() !== to) throw new Error('Invalid booking window');
  if (!input.salonId || !input.serviceIds.length || input.serviceIds.some((id) => !id)) return () => false;
  const last = addDays(endDay, -1);
  const { data: salon, error: salonError } = await admin.from('salons')
    .select('vacation_start, vacation_end').eq('id', input.salonId).maybeSingle();
  if (salonError) throw new Error('Booking window data unavailable');
  if (!salon) return () => false;
  const staff = await readPages(() => {
    let q = admin.from('staff_members').select('id').eq('salon_id', input.salonId).eq('is_active', true);
    if (input.staffId) q = q.eq('id', input.staffId);
    return q;
  }, ['id']);
  const staffIds = staff.map((s) => s.id as string);
  if (!staffIds.length) return () => false;
  const [mappings, schedules, closures, leave, breaks, conflicts] = await Promise.all([
    readPages(() => admin.from('staff_services').select('staff_member_id,service_id').in('staff_member_id', staffIds), ['staff_member_id', 'service_id']),
    readPages(() => admin.from('staff_schedules').select('id,staff_member_id,day_of_week,start_time,end_time,is_working,is_active,is_alternate_week,alternate_week_parity').eq('salon_id', input.salonId).in('staff_member_id', staffIds), ['id']),
    readPages(() => admin.from('salon_closures').select('id,start_date,end_date').eq('salon_id', input.salonId).lte('start_date', last).gte('end_date', first), ['id']),
    readPages(() => admin.from('staff_time_off').select('id,staff_member_id,start_date,end_date').eq('salon_id', input.salonId).in('staff_member_id', staffIds).eq('status', 'approved').lte('start_date', last).gte('end_date', first), ['id']),
    readPages(() => admin.from('staff_breaks').select('id,staff_member_id,day_of_week,specific_date,start_time,end_time').eq('salon_id', input.salonId).in('staff_member_id', staffIds), ['id']),
    readPages(() => admin.from('availability_slots').select('id,staff_member_id,starts_at,ends_at').eq('salon_id', input.salonId).in('staff_member_id', staffIds).in('status', ['booked', 'blocked']).lt('starts_at', input.to).gt('ends_at', input.from), ['id']),
  ]);
  const eligible = new Set(staffIds.filter((id) => {
    const assigned = mappings.filter((m) => m.staff_member_id === id);
    return assigned.length === 0 || input.serviceIds.every((service) => assigned.some((m) => m.service_id === service));
  }));
  return (staffId, startsAt, minutes) => {
    if (!staffId || !eligible.has(staffId) || !Number.isFinite(minutes) || minutes <= 0) return false;
    const start = Date.parse(startsAt), end = start + minutes * 60_000;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < from || end > to) return false;
    const day = zurichYmd(new Date(start));
    // A single working schedule owns the entire interval, including its ending boundary.
    if (end > zurichWallClockToUtc(addDays(day, 1), 0, 0).getTime()) return false;
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    const parity = ((Math.floor((Date.parse(`${day}T00:00:00Z`) - Date.parse('2026-01-05T00:00:00Z')) / (7 * DAY_MS)) % 2) + 2) % 2;
    const working = schedules.some((s) => {
      if (s.staff_member_id !== staffId || s.day_of_week !== weekday || s.is_working === false || s.is_active === false || (s.is_alternate_week && (s.alternate_week_parity ?? 0) !== parity)) return false;
      const a = clock(day, s.start_time), b = clock(day, s.end_time);
      return a !== null && b !== null && a < b && start >= a && end <= b;
    });
    if (!working || (salon.vacation_start && salon.vacation_end && day >= salon.vacation_start && day <= salon.vacation_end)) return false;
    if (closures.some((c) => day >= c.start_date && day <= c.end_date) || leave.some((l) => l.staff_member_id === staffId && day >= l.start_date && day <= l.end_date)) return false;
    if (breaks.some((b) => {
      if (b.staff_member_id !== staffId || (b.specific_date ? b.specific_date !== day : b.day_of_week !== weekday)) return false;
      const a = clock(day, b.start_time), z = clock(day, b.end_time);
      return a === null || z === null || a >= z || overlap(start, end, a, z);
    })) return false;
    return !conflicts.some((c) => {
      if (c.staff_member_id !== staffId) return false;
      const a = Date.parse(c.starts_at), b = Date.parse(c.ends_at);
      return !Number.isFinite(a) || !Number.isFinite(b) || a >= b || overlap(start, end, a, b);
    });
  };
}
