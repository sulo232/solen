import React from "react";
import { act, create } from "react-test-renderer";
import { parseDate } from "@internationalized/date";
import { afterEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fetch: vi.fn(), picker: null as any }));
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t, useLocale: () => "en" };
});
vi.mock("@/app/[locale]/_components/primitives/Sheet", () => ({
  Sheet: ({ children }: any) => React.createElement("div", null, children),
  SheetHeader: () => null, SheetBody: ({ children }: any) => React.createElement("div", null, children),
  SheetCTARow: ({ children }: any) => React.createElement("div", null, children),
}));
vi.mock("@/app/[locale]/_components/primitives/DateTimePicker", () => ({
  DateTimePicker: (props: any) => { h.picker = props; return null; },
}));
vi.mock("@/app/[locale]/_components/primitives", () => ({ DateTimePicker: () => null, useEnterMotion: () => ({}) }));
vi.mock("motion/react", () => ({ motion: { div: "div" } }));
import RescheduleSheet from "@/components-legacy/booking/RescheduleSheet";

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("selects and submits only the offered exact instant, preserving the original duration", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", globalThis);
  const early = "2099-10-25T00:30:00.000Z", late = "2099-10-25T01:30:00.000Z";
  h.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (options?.method === "POST") return { ok: true, json: async () => ({}) };
    return { ok: true, json: async () => url.includes("unavailable-dates") ? { unavailableDates: [] } : { slots: [{ time: "02:30", startsAt: early, isAvailable: true }, { time: "02:30", startsAt: late, isAvailable: false }] } };
  });
  vi.stubGlobal("fetch", h.fetch);
  const booking: any = { id: "booking", salon_id: "salon", service_id: "s", staff_member_id: "staff", bundle_id: null, extras_addons: null, starts_at: "2099-09-01T10:00:00Z", ends_at: "2099-09-01T11:15:00Z", price_paid: 0 };
  let tree: any;
  await act(async () => { tree = create(React.createElement(RescheduleSheet, { booking, isOpen: true, onOpenChange: vi.fn(), onRescheduled: vi.fn() })); });
  await act(async () => { h.picker.onChange({ date: parseDate("2099-10-25"), time: null }); });
  const button = () => tree.root.findByType("button");
  expect(button().props.disabled).toBe(true);
  await act(async () => { h.picker.onChange({ date: parseDate("2099-10-25"), time: late }); });
  expect(button().props.disabled).toBe(true);
  await act(async () => { h.picker.onChange({ date: parseDate("2099-10-26"), time: null }); });
  expect(button().props.disabled).toBe(true);
  expect(h.fetch.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
  await act(async () => { h.picker.onChange({ date: parseDate("2099-10-25"), time: null }); });
  await act(async () => { h.picker.onChange({ date: parseDate("2099-10-25"), time: early }); });
  expect(button().props.disabled).toBe(false);
  await act(async () => { await button().props.onClick(); });
  const post = h.fetch.mock.calls.find(([, options]) => options?.method === "POST");
  expect(JSON.parse(post![1].body as string)).toEqual({ new_starts_at: early, new_ends_at: "2099-10-25T01:45:00.000Z" });
  await act(async () => tree.unmount());
});

it("keeps confirmation disabled when an availability read fails", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", globalThis);
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.fetch.mockImplementation(async (url: string) => url.includes("time-slots")
    ? { ok: false } : { ok: true, json: async () => ({ unavailableDates: [] }) });
  vi.stubGlobal("fetch", h.fetch);
  const booking: any = { id: "booking", salon_id: "salon", service_id: "s", staff_member_id: "staff", bundle_id: null, extras_addons: null, starts_at: "2099-09-01T10:00:00Z", ends_at: "2099-09-01T11:15:00Z", price_paid: 0 };
  let tree: any;
  await act(async () => { tree = create(React.createElement(RescheduleSheet, { booking, isOpen: true, onOpenChange: vi.fn(), onRescheduled: vi.fn() })); });
  await act(async () => { h.picker.onChange({ date: parseDate("2099-10-25"), time: null }); });
  expect(tree.root.findByType("button").props.disabled).toBe(true);
  expect(h.picker.slots).toEqual([]);
  expect(h.fetch.mock.calls.every(([, options]) => options?.method !== "POST")).toBe(true);
  await act(async () => tree.unmount());
  vi.restoreAllMocks();
});
