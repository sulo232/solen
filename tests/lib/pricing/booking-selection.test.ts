import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadBookingSelection } from '@/lib/pricing/booking-selection';

const a = { id: 'a', salon_id: 'salon', is_active: true, name_de: 'Cut', name_en: 'Cut', price: 50, duration_minutes: 30, buffer_minutes: 5 };
const b = { id: 'b', salon_id: 'salon', is_active: true, name_de: 'Dry', name_en: 'Dry', price: 30, duration_minutes: 20, buffer_minutes: null };
const optionA = { id: 'oa', service_id: 'a', name_de: 'Short', name_en: 'Short', price: 40, duration_minutes: 25 };
const optionB = { id: 'ob', service_id: 'b', name_de: 'Long', name_en: 'Long', price: 45, duration_minutes: 35 };

function database(services = [a, b], options = [optionA, optionB], fail?: 'services' | 'service_options'): SupabaseClient {
  return {
    from(table: string) {
      let rows: any[] = table === 'services' ? services : options;
      const query = {
        select() { return this; },
        in(column: string, values: string[]) { rows = rows.filter((row) => values.includes(row[column])); return this; },
        eq(column: string, value: string) { rows = rows.filter((row) => row[column] === value); return this; },
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          return Promise.resolve(fail === table ? { data: null, error: new Error(`${table} failed`) } : { data: rows, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;
}

describe('loadBookingSelection', () => {
  it('uses live selected options, base primary price, buffers and primary adjustment', async () => {
    const result = await loadBookingSelection(database(), { salonId: 'salon', serviceIds: ['a', 'b'], optionIds: ['ob', 'oa'] });
    expect(result).toEqual({ totalMinutes: 65, primaryPrice: 50, extras: [
      { id: 'a', name: 'Short', price: -10, option_id: 'oa' },
      { id: 'b', name: 'Dry', price: 45, option_id: 'ob' },
    ] });
    expect(result!.primaryPrice + result!.extras.reduce((sum, item) => sum + item.price, 0)).toBe(85);
  });

  it('uses base services without options and accepts bundle selections without choosing options', async () => {
    expect(await loadBookingSelection(database([a, b], []), { salonId: 'salon', serviceIds: ['b', 'a'] })).toEqual({ totalMinutes: 55, primaryPrice: 30, extras: [{ id: 'a', name: 'Cut', price: 50 }] });
    expect(await loadBookingSelection(database(), { salonId: 'salon', serviceIds: ['a', 'b'], bundle: true })).toEqual({ totalMinutes: 55, primaryPrice: 50, extras: [{ id: 'b', name: 'Dry', price: 30 }] });
    expect(await loadBookingSelection(database(), { salonId: 'salon', serviceIds: ['a'], optionIds: ['oa'], bundle: true })).toBeNull();
  });

  it('rejects missing, duplicate, foreign and multiple choices for one service', async () => {
    const db = database([a, b], [optionA, { ...optionA, id: 'oa2' }, optionB]);
    for (const optionIds of [[], ['oa'], ['oa', 'oa'], ['oa', 'oa2'], ['oa', 'foreign'], ['oa', 'ob', 'foreign']]) {
      expect(await loadBookingSelection(db, { salonId: 'salon', serviceIds: ['a', 'b'], optionIds })).toBeNull();
    }
    expect(await loadBookingSelection(db, { salonId: 'salon', serviceIds: ['a'], optionIds: ['ob'] })).toBeNull();
    expect(await loadBookingSelection(db, { salonId: 'salon', serviceIds: ['a', 'a'], optionIds: ['oa'] })).toBeNull();
    expect(await loadBookingSelection(db, { salonId: 'salon', serviceIds: [] })).toBeNull();
    expect(await loadBookingSelection(db, { salonId: 'salon', serviceIds: Array.from({ length: 12 }, (_, n) => String(n)) })).toBeNull();
  });

  it('rejects missing, foreign-salon, inactive, malformed and unsafe service data', async () => {
    for (const service of [{ ...a, salon_id: 'other' }, { ...a, is_active: false }, { ...a, is_active: null }, { ...a, duration_minutes: 0 }, { ...a, buffer_minutes: -1 }, { ...a, price: -1 }, { ...a, duration_minutes: Number.MAX_SAFE_INTEGER }]) {
      expect(await loadBookingSelection(database([service], []), { salonId: 'salon', serviceIds: ['a'] })).toBeNull();
    }
    expect(await loadBookingSelection(database([], []), { salonId: 'salon', serviceIds: ['a'] })).toBeNull();
    expect(await loadBookingSelection(database([a], [{ ...optionA, duration_minutes: 0 }]), { salonId: 'salon', serviceIds: ['a'], optionIds: ['oa'] })).toBeNull();
  });

  it('propagates database errors rather than treating failure as an empty selection', async () => {
    for (const table of ['services', 'service_options'] as const) {
      await expect(loadBookingSelection(database([a], [optionA], table), { salonId: 'salon', serviceIds: ['a'], optionIds: ['oa'] })).rejects.toThrow(`${table} failed`);
    }
  });
});
