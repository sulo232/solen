// An anonymised guest (guest_phone "[redacted]") has no phone: no SMS, no claim, no error.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret", SEVEN_IO_API_KEY: "k" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn((to: string) => Promise.resolve(to.startsWith("+41"))) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => Promise.resolve()), bookingReminder: vi.fn(() => ({})) }));

let guestPhone: string;
let claims: number;

function readChain(is24hRows: () => unknown[]) {
  let is24h = false;
  const chain: any = {};
  for (const m of ["select", "eq", "gte", "lte", "order", "limit"]) chain[m] = () => chain;
  chain.or = (s: string) => { is24h = s.includes("24h"); return chain; };
  const result = () => Promise.resolve({ data: is24h ? is24hRows() : [], error: null });
  chain.range = result;
  chain.then = (ok: any, bad: any) => result().then(ok, bad);
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => ({
      select: () => readChain(() => [{
        id: "b1", starts_at: "2026-11-18T10:00:00Z", guest_phone: guestPhone, guest_email: null,
        profiles: null, salons: { name: "S", sms_reminder_24h: true }, services: null,
      }]),
      update: () => { claims++; return makeQueryBuilder({ data: [{ id: "b1" }], error: null }); },
    }),
  }),
}));

import { GET } from "@/app/api/cron/sms-reminders/route";
import { sendSMS } from "@/lib/sms";

const run = async () => (await (await GET(new NextRequest("http://localhost/api/cron/sms-reminders", { headers: { authorization: "Bearer secret" } }))).json()) as { errors: string[] };

beforeEach(() => { vi.clearAllMocks(); claims = 0; });

describe("sms-reminders phone validity", () => {
  it("anonymised guest: no sendSMS, no claim, no error", async () => {
    guestPhone = "[redacted]";
    const body = await run();
    expect(sendSMS).not.toHaveBeenCalled();
    expect(claims).toBe(0);
    expect(body.errors).toEqual([]);
  });

  it("contrast: valid +41 guest is still sent to", async () => {
    guestPhone = "+41791234567";
    const body = await run();
    expect(sendSMS).toHaveBeenCalledTimes(1);
    expect(claims).toBeGreaterThan(0);
    expect(body.errors).toEqual([]);
  });
});
