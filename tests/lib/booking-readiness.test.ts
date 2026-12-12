import { afterEach, expect, it, vi } from 'vitest';
import { createBookingSchema } from '@/lib/validations';
import { canTakeOnlinePayment } from '@/lib/stripe';

afterEach(() => vi.unstubAllEnvs());

it('accepts the complete appointment note offered by the hair step and enforces its limit', () => {
  const selection = { service_id: '22222222-2222-4222-8222-222222222222', slot_id: '33333333-3333-4333-8333-333333333333' };
  expect(createBookingSchema.safeParse({ ...selection, customer_note: 'a'.repeat(500) }).success).toBe(true);
  expect(createBookingSchema.safeParse({ ...selection, customer_note: 'a'.repeat(501) }).success).toBe(false);
});

it('requires a participating connected salon, both production keys and a webhook secret', () => {
  vi.stubEnv('NODE_ENV', 'production');
  const seller = { accepts_online_payment: true, stripe_account_id: 'acct_fixture' };
  const fields = {
    STRIPE_SECRET_KEY: 'sk_live_fixture',
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_live_fixture',
    STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
  };
  for (const [key, value] of Object.entries(fields)) vi.stubEnv(key, value);
  expect(canTakeOnlinePayment(seller)).toBe(true);
  expect(canTakeOnlinePayment({ ...seller, stripe_account_id: null })).toBe(false);
  expect(canTakeOnlinePayment({ ...seller, accepts_online_payment: false })).toBe(false);
  for (const [key, value] of Object.entries(fields)) {
    vi.stubEnv(key, 'FILL_ME');
    expect(canTakeOnlinePayment(seller)).toBe(false);
    vi.stubEnv(key, value);
  }
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
  expect(canTakeOnlinePayment(seller)).toBe(false);
});
