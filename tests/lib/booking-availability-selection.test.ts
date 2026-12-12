import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialSwissStart } from '@/lib/booking-context';
import { isAvailableSelection, readAvailability, readCalendarData, pickerSlots } from '@/components-legacy/booking/DateTimeStep';

const base = { salon_id: 'salon', staff_id: 'staff', service_ids: 'service' };
const response = (data: unknown, ok = true) => ({ ok, json: async () => data });
const future = '2030-07-10';
const now = Date.parse('2030-07-10T08:00:00Z');
const start = '2030-07-10T09:00:00.000Z';
const available = { key: 'current', unavailableDates: new Set<string>(), slots: [{ time: '11:00', startsAt: start, available: true }, { time: '12:00', startsAt: '2030-07-10T10:00:00.000Z', available: false }] };

afterEach(() => vi.unstubAllGlobals());

describe('booking availability selection', () => {
  it('requires a matching successful, future available response and day', () => {
    expect(isAvailableSelection(available, 'current', future, '11:00', start, now)).toBe(true);
    expect(isAvailableSelection(available, 'other-staff', future, '11:00', start, now)).toBe(false);
    expect(isAvailableSelection(null, 'current', future, '11:00', start, now)).toBe(false);
    expect(isAvailableSelection(available, 'current', future, '12:00', start, now)).toBe(false);
    expect(isAvailableSelection(available, 'current', future, '11:00', start, Date.parse(start))).toBe(false);
    expect(isAvailableSelection({ ...available, unavailableDates: new Set([future]) }, 'current', future, '11:00', start, now)).toBe(false);
    expect(isAvailableSelection(available, 'current', future, '11:00', null, now)).toBe(false);
  });

  it('reads both endpoints, rejects failures, and permits a later retry', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({}, false)).mockResolvedValueOnce(response({ unavailableDates: [] }))
      .mockResolvedValueOnce(response({ slots: [{ time: '11:00', startsAt: start, isAvailable: true }] })).mockResolvedValueOnce(response({ unavailableDates: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;
    await expect(readAvailability('current', base, future, 60, signal)).rejects.toThrow('Failed to fetch availability');
    const result = await readAvailability('current', base, future, 60, signal);
    expect(isAvailableSelection(result, 'current', future, '11:00', start, now)).toBe(true);
    expect(String(fetchMock.mock.calls[2][0])).toContain('duration_minutes=60');
  });

  it('ignores a superseded response even when fetch resolves after cancellation', async () => {
    let release!: (value: unknown) => void;
    const delayed = new Promise((resolve) => { release = resolve; });
    const fetchMock = vi.fn().mockReturnValueOnce(delayed).mockResolvedValueOnce(response({ unavailableDates: [] }))
      .mockResolvedValueOnce(response({ slots: [{ time: '11:00', startsAt: start, isAvailable: true }] })).mockResolvedValueOnce(response({ unavailableDates: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const old = new AbortController();
    const first = readAvailability('old', base, future, 60, old.signal);
    old.abort();
    const second = await readAvailability('new', base, future, 60, new AbortController().signal);
    release(response({ slots: [{ time: '11:00', startsAt: start, isAvailable: true }] }));
    expect(await first).toBeNull();
    expect(isAvailableSelection(second, 'new', future, '11:00', start, now)).toBe(true);
    expect(isAvailableSelection(second, 'old', future, '11:00', start, now)).toBe(false);
  });

  it('sends option and bundle identity to both availability endpoints', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ slots: [] })).mockResolvedValueOnce(response({ unavailableDates: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await readAvailability('key', { ...base, option_ids: 'one,two', bundle_id: 'bundle' }, future, 60, new AbortController().signal);
    for (const [url] of fetchMock.mock.calls) {
      const params = new URL(String(url), 'http://localhost').searchParams;
      expect(params.get('option_ids')).toBe('one,two');
      expect(params.get('bundle_id')).toBe('bundle');
    }
  });

  it('uses the Swiss day and clock for a UTC start even across midnight', () => {
    const start = initialSwissStart('2030-07-09T22:30:00Z');
    expect(start?.selectedTime).toBe('00:30');
    expect(start && [start.selectedDate.getFullYear(), start.selectedDate.getMonth() + 1, start.selectedDate.getDate()]).toEqual([2030, 7, 10]);
    expect(initialSwissStart('not-a-date')).toBeNull();
    expect(initialSwissStart('2030-07-10T00:30:00')).toBeNull();
    expect(initialSwissStart('2030-01-10T08:00:00Z')?.selectedTime).toBe('09:00');
  });

  it('keeps both repeated Swiss times distinct and never substitutes a missing occurrence', () => {
    const early = '2026-10-25T00:30:00.000Z', late = '2026-10-25T01:30:00.000Z';
    const repeated = { key: 'k', unavailableDates: new Set<string>(), slots: [{ time: '02:30', startsAt: early, available: true }, { time: '02:30', startsAt: late, available: false }] };
    expect(pickerSlots(repeated.slots).map((s) => s.label)).toEqual(['02:30 GMT+2', '02:30 GMT+1']);
    expect(pickerSlots(repeated.slots.slice(0, 1))[0].label).toBe('02:30');
    expect(isAvailableSelection(repeated, 'k', '2026-10-25', '02:30', early, 0)).toBe(true);
    expect(isAvailableSelection(repeated, 'k', '2026-10-25', '02:30', late, 0)).toBe(false);
    expect(isAvailableSelection({ ...repeated, slots: repeated.slots.slice(0, 1) }, 'k', '2026-10-25', '02:30', late, 0)).toBe(false);
    expect(initialSwissStart(early)?.selectedStartAt).toBe(early);
    expect(initialSwissStart(late)?.selectedStartAt).toBe(late);
  });
});

describe('calendar read recovery', () => {
  const params = new URLSearchParams(base);
  it.each([502, 503, 504])('retries a %i once, preserving the exact query', async status => {
    const request = vi.fn().mockResolvedValueOnce({ ok: false, status }).mockResolvedValueOnce(response({ slots: [] }));
    vi.stubGlobal('fetch', request);
    await expect(readCalendarData('time-slots', params, new AbortController().signal)).resolves.toEqual({ slots: [] });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
  });

  it.each([[400, 1], [401, 1], [409, 1], [429, 1], [502, 2]])('bounds failed %i requests at %i', async (status, count) => {
    const request = vi.fn().mockResolvedValue({ ok: false, status });
    vi.stubGlobal('fetch', request);
    await expect(readCalendarData('time-slots', params, new AbortController().signal)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(count);
  });

  it.each([true, false])('retries a hung body only for an active picker (cancelled=%s)', async cancelled => {
    vi.useFakeTimers();
    try {
      const caller = new AbortController();
      const request = vi.fn().mockImplementationOnce((_url, { signal }) => ({
        ok: true, json: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
      })).mockResolvedValueOnce(response({ unavailableDates: [] }));
      vi.stubGlobal('fetch', request);
      const result = readCalendarData('unavailable-dates', params, caller.signal);
      await Promise.resolve();
      if (cancelled) {
        caller.abort();
        await expect(result).rejects.toThrow('aborted');
      } else {
        await vi.advanceTimersByTimeAsync(7000);
        await expect(result).resolves.toEqual({ unavailableDates: [] });
      }
      expect(request).toHaveBeenCalledTimes(cancelled ? 1 : 2);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});
