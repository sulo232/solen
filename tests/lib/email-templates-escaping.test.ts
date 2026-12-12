import { describe, expect, it } from "vitest";
import * as A from "@/lib/email-templates/audit-notifications";
import * as B from "@/lib/email-templates/booking-notifications";
import * as O from "@/lib/email-templates/off-peak";
import * as S from "@/lib/email-templates/salon-onboarding";
import * as W from "@/lib/email-templates/welcome-series";

// Every data/URL value interpolated into a template HTML body must be HTML-escaped.
const X = '"><script>1</script>';
// One superset of every string field the templates read; numbers are our own formatting.
const v = {
  service: X, salon: X, salonName: X, customerName: X, date: X, time: X, reason: X, name: X,
  approvalUrl: X, detailsUrl: X, payUrl: X, salonUrl: X, reviewUrl: X, downloadUrl: X,
  feeAmount: X, amount: X, net: X, vat: X, rate: X, vatNumber: X, response: X, effectiveDate: X,
  kind: "no_show" as const, rating: 5, strikeCount: 2,
};
const cases: Record<string, (l: "de" | "en" | "fr" | "it") => { html: string }> = {
  ...Object.fromEntries(
    Object.entries({ ...A, ...B, ...S, ...W })
      .filter(([k]) => k !== "preChargeDeclinedNotification")
      .map(([k, f]) => [k, (l: "de" | "en" | "fr" | "it") => (f as (to: string, vars: typeof v, l: string) => { html: string })("a@b.ch", v, l)]),
  ),
  preChargeDeclinedNotification: (l) => B.preChargeDeclinedNotification("a@b.ch", { salon: X, date: X }, l),
  offPeakAlert: (l) => O.offPeakAlert("a@b.ch", { salonName: X, discountPercent: 20, salonUrl: X }, l),
};

describe("email templates escape interpolated values", () => {
  for (const [name, build] of Object.entries(cases)) {
    it.each(["de", "en", "fr", "it"] as const)(`${name} (%s)`, (locale) => {
      const { html } = build(locale);
      expect(html).not.toContain("<script>");
      // these three bodies interpolate no data at all (subject only)
      if (/^onboarding(CompleteProfile|AddServices|AddPhoto)$/.test(name)) return;
      expect(html).toContain("&quot;&gt;&lt;script&gt;");
    });
  }
});
