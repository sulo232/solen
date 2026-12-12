import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ fetch: vi.fn(), replace: vi.fn(), goToStep: vi.fn(), reset: vi.fn(), toast: vi.fn(), hold: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: h.replace }) }));
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: (ns: string) => (key: string) => `${ns}.${key}` }));
vi.mock('next/image', () => ({ default: 'img' }));
vi.mock('motion/react', () => ({ motion: { div: 'div' }, AnimatePresence: ({ children }: any) => children }));
vi.mock('@/app/[locale]/_components/primitives/Toast', () => ({ toast: { error: h.toast } }));
vi.mock('@/app/[locale]/_components/primitives', () => ({ Avatar: () => null, useEnterMotion: () => ({}), useStepSwapMotion: () => ({ variants: {}, transition: {} }), SectionErrorBoundary: ({ children }: any) => children }));
vi.mock('@/app/[locale]/_components/primitives/BackButton', () => ({ BackButton: (props: any) => React.createElement('button', { ...props, 'data-testid': 'wizard-back' }) }));
vi.mock('@/components-legacy/booking/BookingExitButton', () => ({ default: () => React.createElement('exit-fixture') }));
vi.mock('@/components-legacy/booking/BookingPaymentForm', () => ({ default: (props: any) => React.createElement('payment-fixture', props) }));
vi.mock('@/components-legacy/booking/GuestBookingForm', async () => {
  const ReactModule = await import('react');
  return { default: ReactModule.forwardRef(function Guest(_props, ref) {
    ReactModule.useImperativeHandle(ref, () => ({ validate: () => ({ name: 'Guest', phone: '+41791234567', email: 'guest@example.com' }) }));
    return ReactModule.createElement('div');
  }) };
});
const BookingTestContext = React.createContext<any>(null);
vi.mock('@/lib/booking-context', () => ({ useBooking: () => React.useContext(BookingTestContext) ?? ({
  formData: { services: [{ id: 'service', name_de: 'Cut', name_en: 'Cut', price: 45, duration_minutes: 30 }], selectedStaffId: 'any', selectedDate: new Date(2030, 0, 10), selectedTime: '10:00', selectedStartAt: '2030-01-10T09:00:00.000Z', totalPrice: 45, promoCode: '', giftCardCode: '' },
  goToStep: h.goToStep, resetForm: h.reset,
}) }));
import PayConfirmStep from '@/components-legacy/booking/PayConfirmStep';
vi.mock('@/components-legacy/booking', async () => {
  const { default: PayConfirm } = await import('@/components-legacy/booking/PayConfirmStep');
  return { PayConfirmStep: PayConfirm, ServicesStaffStep: () => React.createElement('service-fixture'), StaffStep: () => null, DateTimeStep: () => null, HairStep: () => null };
});
import BookingWizard from '@/components-legacy/booking/BookingWizard';

let tree: ReactTestRenderer | undefined;
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const calls = (path: string) => h.fetch.mock.calls.filter(([url]) => url === path);
const confirm = () => tree!.root.findAllByType('button').at(-1)!.props.onClick();
const mount = async (loggedIn: boolean) => act(async () => {
  tree = create(React.createElement(PayConfirmStep, { salon: { id: 'salon', name: 'Salon', payment_mode: 'at_salon', accepts_online_payment: true } as any, staff: null, isLoggedIn: loggedIn, salonHasRedeemableVoucher: false, onHoldChange: h.hold }));
});

beforeEach(() => {
  h.fetch.mockReset(); h.replace.mockReset(); h.goToStep.mockReset(); h.reset.mockReset(); h.toast.mockReset(); h.hold.mockReset();
  vi.stubGlobal('fetch', h.fetch); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(async () => { if (tree) await act(async () => tree!.unmount()); tree = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([false, true])('retries transient PI initialization on the same %s guest/session booking and confirmation path', async (loggedIn) => {
  let attempts = 0;
  h.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url === '/api/profile') return response({ display_name: 'User', phone_number: '+41791234567' });
    if (url === '/api/bookings') return response({ data: { id: 'booking-1' }, access_token: 'guest-token', reference_code: 'REF' }, 201);
    if (url === '/api/stripe/booking-pay-intent') return ++attempts === 1 ? response({ error: 'temporary' }, 503) : response({ client_secret: 'secret', amount: 45 });
    throw new Error(`unexpected ${url} ${options?.method}`);
  });
  await mount(loggedIn);
  await act(async () => confirm());
  expect(calls('/api/bookings')).toHaveLength(1);
  expect(h.hold).toHaveBeenLastCalledWith(true);
  const salon = tree!.root.findAllByType('button').find((b) => b.props['aria-pressed'] === false);
  expect(salon?.props.disabled).toBe(true);
  await act(async () => confirm());
  expect(calls('/api/bookings')).toHaveLength(1);
  expect(calls('/api/stripe/booking-pay-intent').map(([, options]) => JSON.parse(options.body))).toEqual([
    { booking_id: 'booking-1', ...(!loggedIn ? { access_token: 'guest-token' } : {}) },
    { booking_id: 'booking-1', ...(!loggedIn ? { access_token: 'guest-token' } : {}) },
  ]);
  const payment = tree!.root.findByType('payment-fixture');
  expect(payment.props.returnUrl).toContain(loggedIn ? '/en/confirmation?booking_id=booking-1' : '/en/confirmation?booking_id=booking-1&access_token=guest-token&ref=REF');
  await act(async () => payment.props.onUseOtherMethod());
  expect(tree!.root.findByType('payment-fixture').props.clientSecret).toBe('secret');
  expect(calls('/api/bookings')).toHaveLength(1); expect(calls('/api/stripe/booking-pay-intent')).toHaveLength(2);
  await act(async () => tree!.root.findByType('payment-fixture').props.onSucceeded());
  expect(h.hold).toHaveBeenLastCalledWith(false);
  expect(h.replace).toHaveBeenCalledWith(loggedIn ? '/en/confirmation?booking_id=booking-1' : '/en/confirmation?booking_id=booking-1&access_token=guest-token&ref=REF');
});

it.each(['PRICE_CHANGED', 'INVALID_PRICE'])('%s directs service reselection and does not retry or charge', async (code) => {
  h.fetch.mockImplementation(async (url: string) => url === '/api/bookings'
    ? response({ data: { id: 'booking-1' }, access_token: 'token' }, 201)
    : response({ code, released: true }, 409));
  await mount(false);
  await act(async () => confirm());
  expect(h.goToStep).toHaveBeenCalledWith('services-staff');
  expect(h.hold).toHaveBeenLastCalledWith(false);
  expect(h.toast).toHaveBeenCalledWith(expect.stringContaining('booking.chooseServices'));
  await act(async () => confirm());
  expect(calls('/api/bookings')).toHaveLength(1); expect(calls('/api/stripe/booking-pay-intent')).toHaveLength(1);
  expect(tree!.root.findAllByType('payment-fixture')).toHaveLength(0);
});

it('releases the navigation hold when booking creation fails before a pending booking exists', async () => {
  h.fetch.mockResolvedValue(response({ error: 'temporary' }, 503));
  await mount(false);
  await act(async () => confirm());
  expect(h.hold.mock.calls.map(([value]) => value)).toEqual([true, false]);
});

it('locks the in-person choice and navigation while the booking request is unresolved', async () => {
  let resolveBooking!: (value: Response) => void;
  h.fetch.mockImplementation((url: string) => url === '/api/bookings'
    ? new Promise<Response>((resolve) => { resolveBooking = resolve; })
    : Promise.resolve(response({ error: 'temporary' }, 503)));
  await mount(false);
  await act(async () => { void confirm(); });
  expect(h.hold).toHaveBeenLastCalledWith(true);
  expect(tree!.root.findAllByType('button').find((b) => b.props['aria-pressed'] === false)?.props.disabled).toBe(true);
  await act(async () => { resolveBooking(response({ data: { id: 'booking-1' }, access_token: 'token' }, 201)); });
  expect(calls('/api/bookings')).toHaveLength(1);
  expect(h.hold).toHaveBeenLastCalledWith(true);
});

it('a quote rejection on booking creation requires reselection and allows a fresh flow after remount', async () => {
  let attempts = 0;
  h.fetch.mockImplementation(async (url: string) => {
    if (url === '/api/bookings') return ++attempts === 1 ? response({ code: 'PRICE_CHANGED' }, 409) : response({ data: { id: 'new-booking' }, access_token: 'new-token' }, 201);
    if (url === '/api/stripe/booking-pay-intent') return response({ client_secret: 'new-secret', amount: 45 });
    throw new Error(`unexpected ${url}`);
  });
  await mount(false);
  await act(async () => confirm());
  expect(h.goToStep).toHaveBeenCalledWith('services-staff');
  expect(calls('/api/stripe/booking-pay-intent')).toHaveLength(0);
  await act(async () => confirm());
  expect(calls('/api/bookings')).toHaveLength(1);
  await act(async () => tree!.unmount()); tree = undefined;
  await mount(false);
  await act(async () => confirm());
  expect(calls('/api/bookings')).toHaveLength(2);
  expect(tree!.root.findByType('payment-fixture').props.clientSecret).toBe('new-secret');
});

it.each([
  ['PRICE_CHANGED', false], ['INVALID_PRICE', false], ['PRICE_CHANGED', undefined], ['INVALID_PRICE', 'true'],
])('%s with released=%s keeps the real wizard mounted until the server confirms release, then allows a new booking', async (code, unconfirmedRelease) => {
  let bookings = 0;
  let intents = 0;
  h.fetch.mockImplementation(async (url: string) => {
    if (url === '/api/bookings') return response({ data: { id: `booking-${++bookings}` }, access_token: `token-${bookings}` }, 201);
    if (url === '/api/stripe/booking-pay-intent') {
      intents += 1;
      if (intents === 1) return response({ code, ...(unconfirmedRelease === undefined ? {} : { released: unconfirmedRelease }) }, 409);
      if (intents === 2) return response({ code, released: true }, 409);
      return response({ client_secret: 'new-secret', amount: 45 });
    }
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal('window', { scrollTo: vi.fn(), location: { origin: 'https://test.local' } });
  const formData = { services: [{ id: 'service', name_de: 'Cut', name_en: 'Cut', price: 45, duration_minutes: 30 }], selectedStaffId: 'any', selectedDate: new Date(2030, 0, 10), selectedTime: '10:00', selectedStartAt: '2030-01-10T09:00:00.000Z', totalPrice: 45, promoCode: '', giftCardCode: '' };
  const salon = { id: 'salon', slug: 'salon', name: 'Salon', payment_mode: 'at_salon', accepts_online_payment: true };
  function Harness() {
    const [currentStep, goToStep] = React.useState('pay-confirm');
    return React.createElement(BookingTestContext.Provider, { value: { formData, currentStep, goToStep, resetForm: h.reset } },
      React.createElement('button', { 'data-testid': 'restart', onClick: () => goToStep('pay-confirm') }),
      React.createElement(BookingWizard, { salon: salon as any, services: [], staffList: [], staffServices: [], serviceAddons: [], serviceOptions: [], isLoggedIn: false, salonHasRedeemableVoucher: false }));
  }
  await act(async () => { tree = create(React.createElement(Harness)); });
  await act(async () => confirm());
  expect(tree!.root.findAllByType(PayConfirmStep)).toHaveLength(1);
  expect(tree!.root.findAllByProps({ 'data-testid': 'wizard-back' })).toHaveLength(0);
  expect(calls('/api/bookings')).toHaveLength(1);
  await act(async () => confirm());
  expect(tree!.root.findAllByType(PayConfirmStep)).toHaveLength(0);
  expect(tree!.root.findAllByType('service-fixture')).toHaveLength(1);
  expect(calls('/api/bookings')).toHaveLength(1);
  expect(calls('/api/stripe/booking-pay-intent').map(([, options]) => JSON.parse(options.body))).toEqual([
    { booking_id: 'booking-1', access_token: 'token-1' },
    { booking_id: 'booking-1', access_token: 'token-1' },
  ]);
  await act(async () => tree!.root.findByProps({ 'data-testid': 'restart' }).props.onClick());
  await act(async () => confirm());
  expect(calls('/api/bookings')).toHaveLength(2);
  expect(JSON.parse(calls('/api/stripe/booking-pay-intent')[2][1].body)).toEqual({ booking_id: 'booking-2', access_token: 'token-2' });
  expect(tree!.root.findByType('payment-fixture').props.clientSecret).toBe('new-secret');
});

it('keeps one exit guard when leaving date selection resets the flow to services', async () => {
  vi.stubGlobal('window', { scrollTo: vi.fn() });
  const salon = { id: 'salon', slug: 'salon', name: 'Salon', payment_mode: 'at_salon', accepts_online_payment: false };
  const renderStep = (currentStep: string) => React.createElement(BookingTestContext.Provider, {
    value: { currentStep, goToStep: h.goToStep, formData: { services: [] } },
  }, React.createElement(BookingWizard, {
    salon: salon as React.ComponentProps<typeof BookingWizard>['salon'], services: [], staffList: [],
    staffServices: [], serviceAddons: [], serviceOptions: [], isLoggedIn: false, salonHasRedeemableVoucher: false,
  }));
  await act(async () => { tree = create(renderStep('datetime')); });
  const guard = () => tree!.root.find(node => String(node.type) === 'exit-fixture');
  const first = guard();
  await act(async () => tree!.update(renderStep('services-staff')));
  expect(guard() === first).toBe(true);
  expect(tree!.root.findAllByProps({ 'data-testid': 'wizard-back' })).toHaveLength(0);
});
