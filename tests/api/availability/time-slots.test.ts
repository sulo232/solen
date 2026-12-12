// Both public routes use the real selection and booking-window helpers. Only the
// Supabase boundary, anonymous auth and rate limiter are stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Row = Record<string, any>;
const SALON = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PRIMARY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const EXTRA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const STAFF = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OPTION = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
let tables: Record<string, Row[]>;
let failure: string | null;
let currentUser: string | null;
let calls: { table: string; method: string; args: any[] }[];

function database() {
  return { from(table: string) {
    let rows = [...(tables[table] ?? [])];
    const orders: string[] = [];
    const compare = (a: any, b: any) => {
      if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d\d-\d\dT/.test(a) && /^\d{4}-\d\d-\d\dT/.test(b)) return Date.parse(a) - Date.parse(b);
      return a < b ? -1 : a > b ? 1 : 0;
    };
    const result = () => ({ data: failure === table ? null : rows, error: failure === table ? { message: 'fixture read failed' } : null });
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { rows = rows.filter(r => r[k] === v); return q; },
      in: (k: string, v: any[]) => { rows = rows.filter(r => v.includes(r[k])); return q; },
      gte: (k: string, v: any) => { calls.push({table,method:'gte',args:[k,v]}); rows = rows.filter(r => compare(r[k],v) >= 0); return q; },
      gt: (k: string, v: any) => { rows = rows.filter(r => compare(r[k],v) > 0); return q; },
      lte: (k: string, v: any) => { rows = rows.filter(r => compare(r[k],v) <= 0); return q; },
      lt: (k: string, v: any) => { calls.push({table,method:'lt',args:[k,v]}); rows = rows.filter(r => compare(r[k],v) < 0); return q; },
      order: (k: string) => { orders.push(k); return q; },
      range: async (a: number, b: number) => {
        calls.push({table,method:'range',args:[a,b]});
        rows.sort((x,y) => { for (const k of orders) { const n = compare(x[k],y[k]); if (n) return n; } return 0; });
        const r = result(); return { ...r, data: r.data?.slice(a,b+1) ?? null };
      },
      maybeSingle: async () => { const r = result(); return { ...r, data: r.data?.[0] ?? null }; },
      then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve,reject),
    };
    return q;
  } };
}
vi.mock('@/lib/supabase', () => ({
  createAdminSupabaseClient: () => database(),
  createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: currentUser ? { id: currentUser } : null } }) } }),
}));
vi.mock('@/lib/ratelimit', () => ({ applyRateLimit: async () => null, generalLimiter: {}, getClientIp: () => 'fixture' }));

const service = (id: string, duration = 30) => ({id, salon_id:SALON, is_active:true, name_de:'Fixture', name_en:'Fixture', price:50, duration_minutes:duration, buffer_minutes:0});
const slot = (starts: string, minutes: number, serviceId = PRIMARY, staffId: string | null = null, id = starts): Row => ({
  id, salon_id:SALON, service_id:serviceId, staff_member_id:staffId, status:'available', starts_at:starts,
  ends_at:new Date(Date.parse(starts) + minutes * 60_000).toISOString(), price_override:null,
});
function staffed(day: number) {
  tables.staff_members = [{id:STAFF, salon_id:SALON, is_active:true}];
  tables.staff_services = [{staff_member_id:STAFF, service_id:PRIMARY}, {staff_member_id:STAFF, service_id:EXTRA}];
  tables.staff_schedules = [{id:'schedule', salon_id:SALON, staff_member_id:STAFF, day_of_week:day, start_time:'08:00', end_time:'18:00', is_active:true, is_working:true, is_alternate_week:false}];
}
async function get(params: Record<string,string>, route: 'time-slots' | 'unavailable-dates' = 'time-slots') {
  const { GET } = route === 'time-slots'
    ? await import('@/app/api/availability/time-slots/route')
    : await import('@/app/api/availability/unavailable-dates/route');
  const qs = new URLSearchParams({ salon_id:SALON, service_ids:PRIMARY, ...params });
  const response = await GET(new NextRequest(`http://localhost/api/availability/${route}?${qs}`));
  return {status:response.status, json:await response.json()};
}
function bounds() {
  const relevant = calls.filter(c => c.table === 'availability_slots' && c.args[0] === 'starts_at');
  return {from:relevant.find(c => c.method === 'gte')?.args[1], to:relevant.find(c => c.method === 'lt')?.args[1]};
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2025-12-01T00:00:00Z'));
  vi.spyOn(console,'error').mockImplementation(() => {});
  failure = null; currentUser = null; calls = [];
  tables = {
    salons:[{id:SALON,is_active:true,listed_on_marketplace:true,is_test:false,online_booking_enabled:true,vacation_start:null,vacation_end:null}],
    services:[service(PRIMARY),service(EXTRA,45)], service_options:[], staff_members:[], staff_services:[], staff_schedules:[],
    salon_closures:[], staff_time_off:[], staff_breaks:[], availability_slots:[], bookings:[],
  };
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('request validation', () => {
  it('rejects absent, malformed and non-UUID inputs before slot reads', async () => {
    for (const p of [{salon_id:'', date:'2026-07-15'}, {date:''}, {date:'2026-07-15',service_ids:''}, {date:'2026-07-15',salon_id:'s1'}, {date:'2026-02-30'}, {date:'15.07.2026'}]) {
      expect((await get(p)).status).toBe(400);
    }
    expect(calls.some(c => c.table === 'availability_slots')).toBe(false);
  });
  it.each(['0','-30','abc','1.5'])('rejects duration_minutes=%s', async d => {
    expect((await get({date:'2026-07-15',duration_minutes:d})).status).toBe(400);
  });
});

describe('Zurich day bounds', () => {
  it.each([
    ['2026-01-15','2026-01-14T23:00:00.000Z','2026-01-15T23:00:00.000Z'],
    ['2026-07-15','2026-07-14T22:00:00.000Z','2026-07-15T22:00:00.000Z'],
    ['2026-03-29','2026-03-28T23:00:00.000Z','2026-03-29T22:00:00.000Z'],
    ['2026-10-25','2026-10-24T22:00:00.000Z','2026-10-25T23:00:00.000Z'],
  ])('%s uses true inclusive start and exclusive next midnight', async (date, from, to) => {
    expect((await get({date})).status).toBe(200);
    expect(bounds()).toEqual({from,to});
  });
  it('includes the last fractional second and excludes the next day', async () => {
    tables.availability_slots = [slot('2026-07-15T21:59:59.500Z',30),slot('2026-07-15T22:00:00.000Z',30)];
    expect((await get({date:'2026-07-15'})).json.slots).toEqual([{time:'23:59',startsAt:'2026-07-15T21:59:59.500Z',isAvailable:true}]);
  });
});

describe('times and shared calendar behavior', () => {
  it('returns both repeated-hour instants in chronological order and marks only the exact user conflict', async () => {
    const early = '2026-10-25T00:30:00.000Z', late = '2026-10-25T01:30:00.000Z';
    tables.availability_slots = [slot(late, 30), slot(early, 30)];
    currentUser = 'fixture-user';
    tables.bookings = [{ salon_id: SALON, user_id: currentUser, status: 'confirmed', starts_at: late }];
    expect((await get({date:'2026-10-25'})).json.slots).toEqual([
      { time:'02:30', startsAt: early, isAvailable:true },
      { time:'02:30', startsAt: late, isAvailable:false },
    ]);
    tables.availability_slots = [slot(early, 30)];
    expect((await get({date:'2026-10-25'})).json.slots).toEqual([{time:'02:30',startsAt:early,isAvailable:true}]);
  });
  it('uses the authoritative duration and a requested longer floor, keeping equality', async () => {
    tables.availability_slots = [slot('2026-07-15T07:00:00Z',30),slot('2026-07-15T08:00:00Z',45),slot('2026-07-15T09:00:00Z',60)];
    expect((await get({date:'2026-07-15',duration_minutes:'45'})).json.slots).toEqual([{time:'10:00',startsAt:'2026-07-15T08:00:00.000Z',isAvailable:true},{time:'11:00',startsAt:'2026-07-15T09:00:00.000Z',isAvailable:true}]);
  });
  it('defaults to at least 30 minutes for the time route', async () => {
    tables.services[0].duration_minutes = 15;
    tables.availability_slots = [slot('2026-07-15T07:00:00Z',15),slot('2026-07-15T08:00:00Z',30)];
    expect((await get({date:'2026-07-15'})).json.slots).toEqual([{time:'10:00',startsAt:'2026-07-15T08:00:00.000Z',isAvailable:true}]);
  });
  it('date availability uses authoritative duration rather than the time-route default', async () => {
    vi.setSystemTime(new Date('2026-07-15T06:00:00Z'));
    tables.services[0].duration_minutes = 15;
    tables.availability_slots = [slot('2026-07-15T07:00:00Z',15)];
    expect((await get({},'unavailable-dates')).json.unavailableDates).not.toContain('2026-07-15');
  });
  it('deduplicates and sorts Zurich labels in summer and winter', async () => {
    tables.availability_slots = [slot('2026-07-15T10:00:00Z',60),slot('2026-07-15T07:00:00Z',60),slot('2026-07-15T07:00:00Z',60,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,'second')];
    expect((await get({date:'2026-07-15'})).json.slots.map((s:Row) => s.time)).toEqual(['09:00','12:00']);
    tables.availability_slots = [slot('2026-01-15T08:00:00Z',60)];
    expect((await get({date:'2026-01-15'})).json.slots.map((s:Row) => s.time)).toEqual(['09:00']);
  });
  it('multi-service requires the primary row and one stylist free for the full 75 minutes', async () => {
    staffed(1); tables.services[0].duration_minutes = 30;
    tables.availability_slots = [slot('2026-12-14T09:00:00Z',30,PRIMARY,STAFF),slot('2026-12-14T10:00:00Z',45,EXTRA,STAFF)];
    const selection = {date:'2026-12-14',service_ids:`${PRIMARY},${EXTRA}`};
    expect((await get(selection)).json.slots).toEqual([{time:'10:00',startsAt:'2026-12-14T09:00:00.000Z',isAvailable:true}]);
    vi.setSystemTime(new Date('2026-12-14T07:00:00Z'));
    expect((await get({service_ids:selection.service_ids},'unavailable-dates')).json.unavailableDates).not.toContain('2026-12-14');
    tables.availability_slots.push({...slot('2026-12-14T10:00:00Z',30,PRIMARY,STAFF,'conflict'),status:'booked'});
    expect((await get(selection)).json.slots).toEqual([]);
    expect((await get({service_ids:selection.service_ids},'unavailable-dates')).json.unavailableDates).toContain('2026-12-14');
  });
  it('rejects staff without every service mapping and ignores past starts', async () => {
    vi.setSystemTime(new Date('2026-12-14T09:30:00Z')); staffed(1);
    tables.availability_slots = [slot('2026-12-14T09:00:00Z',30,PRIMARY,STAFF),slot('2026-12-14T10:00:00Z',30,PRIMARY,STAFF)];
    const p = {date:'2026-12-14',service_ids:`${PRIMARY},${EXTRA}`};
    expect((await get(p)).json.slots).toEqual([{time:'11:00',startsAt:'2026-12-14T10:00:00.000Z',isAvailable:true}]);
    tables.staff_services.pop(); expect((await get(p)).json.slots).toEqual([]);
  });
  it('returns no availability for hidden salons and rejects missing required options', async () => {
    tables.availability_slots = [slot('2026-07-15T07:00:00Z',30)];
    tables.salons[0].listed_on_marketplace = false;
    expect((await get({date:'2026-07-15'})).json.slots).toEqual([]);
    tables.salons[0].listed_on_marketplace = true;
    tables.service_options = [{id:OPTION,service_id:PRIMARY,name_de:'Option',name_en:'Option',price:50,duration_minutes:30}];
    expect((await get({date:'2026-07-15'})).status).toBe(400);
    expect((await get({},'unavailable-dates')).status).toBe(400);
    expect((await get({date:'2026-07-15',option_ids:OPTION})).status).toBe(200);
  });
  it.each(['services','service_options','staff_breaks','availability_slots'])('fails closed when %s reads fail', async table => {
    staffed(3); failure = table;
    expect((await get({date:'2026-07-15'})).status).toBe(500);
    expect((await get({},'unavailable-dates')).status).toBe(500);
  });
  it('reads a second page of primary available rows', async () => {
    tables.availability_slots = Array.from({length:1000},(_,i) => slot('2026-07-15T07:00:00Z',30,PRIMARY,null,String(i).padStart(4,'0')));
    tables.availability_slots.push(slot('2026-07-15T08:00:00Z',30,PRIMARY,null,'last'));
    expect((await get({date:'2026-07-15'})).json.slots.map((s:Row) => s.time)).toEqual(['09:00','10:00']);
    expect(calls.some(c => c.table === 'availability_slots' && c.method === 'range' && c.args[0] === 1000)).toBe(true);
  });
});
