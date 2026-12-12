// sms-reminders: a due booking missed by the read is dropped for good (1h window, 30 min runs),
// so more than 100 due must be paged, and a failed read / hit page bound must reach `errors`
// (withCronRun turns that red) instead of a green run that quietly sent nothing.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret", SEVEN_IO_API_KEY: "k" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(() => Promise.resolve()),
  bookingReminder: vi.fn(() => ({})),
}));

type Row = { id: string; starts_at: string; profiles: unknown; salons: unknown; services: unknown };
let rows24h: Row[] = [];
let readError: { message: string } | null = null;
let claimResult: { data: unknown; error: { message: string } | null } = { data: [{ id: "x" }], error: null };

const mkRows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `b${i}`,
    starts_at: "2026-11-18T10:00:00Z",
    profiles: { email: `c${i}@x.ch`, notification_email: true, notification_sms: false, locale: "de" },
    salons: { name: "S", sms_reminder_24h: false },
    services: null,
  }));

// Read chain: honors .limit(n) (old code) and .range(a,b) (new code). Only the 24h query
// (told apart by its .or text) has rows.
function readChain() {
  let is24h = false;
  let limit = Infinity;
  const chain: any = {};
  for (const m of ["select", "eq", "gte", "lte", "order"]) chain[m] = () => chain;
  chain.or = (s: string) => { is24h = s.includes("24h"); return chain; };
  chain.limit = (n: number) => { limit = n; return chain; };
  const result = (a: number, b: number) =>
    Promise.resolve(readError ? { data: null, error: readError } : { data: (is24h ? rows24h : []).slice(a, b + 1), error: null });
  chain.range = (a: number, b: number) => result(a, b);
  chain.then = (ok: any, bad: any) => result(0, limit - 1).then(ok, bad);
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => ({ select: () => readChain(), update: () => makeQueryBuilder(claimResult) }),
  }),
}));

import { GET } from "@/app/api/cron/sms-reminders/route";

async function run() {
  const res = await GET(new NextRequest("http://localhost/api/cron/sms-reminders", { headers: { authorization: "Bearer secret" } }));
  return (await res.json()) as { sentEmail24h: number; errors: string[] };
}

beforeEach(() => {
  rows24h = [];
  readError = null;
  claimResult = { data: [{ id: "x" }], error: null };
});

describe("sms-reminders paging and error reporting", () => {
  it("control: 30 due bookings, all emailed, no errors", async () => {
    rows24h = mkRows(30);
    const body = await run();
    expect(body.sentEmail24h).toBe(30);
    expect(body.errors).toEqual([]);
  });

  it("230 due bookings (over the old 100 cap): every one is processed", async () => {
    rows24h = mkRows(230);
    const body = await run();
    expect(body.sentEmail24h).toBe(230);
    expect(body.errors).toEqual([]);
  });

  it("more than the page bound: processes the bound and reports the overflow", async () => {
    rows24h = mkRows(520);
    const body = await run();
    expect(body.sentEmail24h).toBe(500);
    expect(body.errors.join(" ")).toContain("page bound");
  });

  it("read fails: reported, not a green run that sent nothing", async () => {
    rows24h = mkRows(5);
    readError = { message: "db down" };
    const body = await run();
    expect(body.sentEmail24h).toBe(0);
    expect(body.errors.join(" ")).toContain("db down");
  });

  it("claim update fails: reported", async () => {
    rows24h = mkRows(2);
    claimResult = { data: null, error: { message: "claim boom" } };
    const body = await run();
    expect(body.errors.join(" ")).toContain("claim boom");
  });
});

describe("sms-reminders guest bookings", () => {
  const guest = (profiles: unknown): Row[] => [{
    id: "g1", starts_at: "2026-11-18T10:00:00Z", profiles,
    salons: { name: "S", sms_reminder_24h: true }, services: null,
    guest_phone: "+41790000000", guest_email: "g@x.ch",
  } as Row];

  it("guest booking (no profile) gets the SMS and email from guest_phone/guest_email", async () => {
    const { sendSMS } = await import("@/lib/sms");
    vi.mocked(sendSMS).mockClear();
    rows24h = guest(null);
    const body = await run() as { sent24h: number; sentEmail24h: number };
    expect(sendSMS).toHaveBeenCalledWith("+41790000000", expect.any(String));
    expect(body.sent24h).toBe(1);
    expect(body.sentEmail24h).toBe(1);
  });

  it("a profile user with their own phone and a guest_phone is sent to the profile phone", async () => {
    const { sendSMS } = await import("@/lib/sms");
    vi.mocked(sendSMS).mockClear();
    rows24h = guest({ phone_number: "+41791111111", notification_sms: true, notification_email: false, locale: "de" });
    await run();
    expect(sendSMS).toHaveBeenCalledTimes(1);
    expect(sendSMS).toHaveBeenCalledWith("+41791111111", expect.any(String));
  });

  it("contrast: profile with notification_sms=false still gets no SMS", async () => {
    const { sendSMS } = await import("@/lib/sms");
    vi.mocked(sendSMS).mockClear();
    rows24h = guest({ phone_number: "+41791111111", notification_sms: false, notification_email: false, locale: "de" });
    const body = await run() as { sent24h: number; sentEmail24h: number };
    expect(sendSMS).not.toHaveBeenCalled();
    expect(body.sent24h).toBe(0);
    expect(body.sentEmail24h).toBe(0);
  });
});
