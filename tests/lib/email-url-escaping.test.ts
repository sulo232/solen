import { describe, expect, it } from "vitest";
import * as E from "@/lib/email";

// Every data/URL value interpolated into an email HTML body must be HTML-escaped.
const X = '"><script>1</script>';
const base = { service: X, salon: X, date: X, time: X };
const cases: Record<string, (l: E.EmailLocale) => E.EmailPayload> = {
  bookingConfirmation: (l) => E.bookingConfirmation("a@b.ch", { ...base, total: X, net: X, vat: X, rate: X, manageUrl: X }, l),
  bookingCancellation: (l) => E.bookingCancellation("a@b.ch", base, l),
  upchargeRequestEmail: (l) => E.upchargeRequestEmail("a@b.ch", { bookingId: X, upchargeUrl: X }, l),
  bookingReminder24: (l) => E.bookingReminder("a@b.ch", { ...base, manageUrl: X, window: "24h" }, l),
  bookingReminder1: (l) => E.bookingReminder("a@b.ch", { ...base, manageUrl: X, window: "1h" }, l),
  recurringConfirmation: (l) => E.recurringConfirmation("a@b.ch", { ...base, frequency: X }, l),
  recurringFailed: (l) => E.recurringFailed("a@b.ch", base, l),
  salonNewBooking: (l) => E.salonNewBooking("a@b.ch", { ...base, customerName: X, price: 1 }, l),
  salonVerificationRequest: (l) => E.salonVerificationRequest("a@b.ch", { salon: X, confirmUrl: X }, l),
  salonVerificationWarning: (l) => E.salonVerificationWarning("a@b.ch", { salon: X, confirmUrl: X, warningNum: 1 }, l),
  customerBookingSuspended: (l) => E.customerBookingSuspended("a@b.ch", base, l),
  newMessageNotification: (l) => E.newMessageNotification("a@b.ch", { senderName: "n", conversationUrl: X }, l),
  rebookingNudge: (l) => E.rebookingNudge("a@b.ch", { service: X, salon: X, daysSince: 3 }, l),
  reviewPrompt: (l) => E.reviewPrompt("a@b.ch", { service: X, salon: X, reviewUrl: X }, l),
  walkInPaymentEmail: (l) => E.walkInPaymentEmail("a@b.ch", { customerName: X, salonName: X, serviceName: X, paymentUrl: X, amount: X }, l),
  tipPromptEmail: (l) => E.tipPromptEmail("a@b.ch", { customerName: X, stylistName: X, stylistPhoto: X, tipUrl: X }, l),
  giftCardDeliveryEmail: (l) => E.giftCardDeliveryEmail("a@b.ch", { recipientName: X, senderName: X, amount: X, code: X }, l),
  nailInfillReminderEmail: (l) => E.nailInfillReminderEmail("a@b.ch", { customerName: X, salonName: X, serviceName: X, lastVisitDate: X, bookingUrl: X }, l),
  nailAllergyAlertEmail: (l) => E.nailAllergyAlertEmail("a@b.ch", { salonName: X, customerName: X, allergies: X, bookingDate: X }, l),
  tosUpdateNotification: (l) => E.tosUpdateNotification("a@b.ch", { tosVersion: X, effectiveDate: X, termsUrl: X }, l),
  reviewRepliedEmail: (l) => E.reviewRepliedEmail("a@b.ch", { salon: X, salonSlug: X, replyText: X }, l),
  directoryClaimCode: (l) => E.directoryClaimCode("a@b.ch", { salonName: X, code: X }, l),
  staffInviteEmail: (l) => E.staffInviteEmail("a@b.ch", { salonName: X, staffName: X, inviteUrl: X }, l),
  salonVoucherDeliveryEmail: (l) => E.salonVoucherDeliveryEmail("a@b.ch", { salonName: X, amountChf: X, code: X, expiresDate: X, recipientName: X }, l),
  waitlistSlotFreed: (l) => E.waitlistSlotFreed("a@b.ch", base, l),
};

describe("email templates escape interpolated values", () => {
  for (const [name, build] of Object.entries(cases)) {
    it.each(["de", "en", "fr", "it"] as const)(`${name} (%s)`, (locale) => {
      const { html } = build(locale);
      expect(html).not.toContain("<script>");
      expect(html).toContain("&quot;&gt;&lt;script&gt;");
    });
  }

  it("salonOutreachInvitation escapes claimUrl and recipient", async () => {
    const { html } = await E.salonOutreachInvitation('x"><script>1</script>@b.ch', { salonName: X, claimUrl: X });
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="&quot;&gt;&lt;script&gt;');
  });
});
