import { describe, expect, it } from "vitest";
import { barberSmartReminderEmail } from "@/lib/email";

describe("barberSmartReminderEmail escaping", () => {
  it.each(["de", "en", "fr", "it"] as const)("escapes names and booking url (%s)", (locale) => {
    const { html } = barberSmartReminderEmail(
      "a@b.ch",
      { customerName: "<script>x</script>", salonName: "<b>Salon</b>", daysSince: 30, bookingUrl: 'https://s.ch/?a="><script>1</script>' },
      locale,
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Salon");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain('href="https://s.ch/?a=&quot;&gt;&lt;script&gt;');
  });
});
