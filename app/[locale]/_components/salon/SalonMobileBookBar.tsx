"use client";

import * as React from "react";
import ReactDOM from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight, ShoppingCart } from "lucide-react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { withDateParam } from "./_shared";
import type { PdpCart } from "./SalonServices";
import { useCookieConsent } from "../primitives/CookieConsent";
import { GLIDE_EASE } from "../primitives/motion";
import { formatCurrency } from "@/lib/format-currency";
import { cn } from "@/lib/utils";

/**
 * mockup-ok: SalonMobileBookBar, 2026-07-24 PORT (ref
 * _overhaul/SalonMobileBookBarOverhaul.tsx). Sticky bottom mobile CTA, per Fresha
 * pattern, a prominent full-width button anchored to the bottom of the viewport,
 * always visible while scrolling, never parking/snapping (owner: "it doesn't move
 * from there").
 *
 * Portaled straight to document.body (SSR-guarded via a mounted flag): the root
 * layout's `<main id="main-content" isolate>` traps a plain fixed child inside its
 * own stacking context, so the page's later `<footer>` sibling was painting over this
 * bar regardless of z-index. Portaling escapes that trap. z-[800] is ABOVE the cookie
 * consent banner (`z-tooltip` = 700 in tailwind.config.js), which otherwise painted
 * over the bar at page bottom.
 *
 * REGRESSION FIX (2026-07-24, same-day follow-up): z-[800] also beats the full-screen
 * gallery (`SalonImageGallery`, z-[70]) and lightbox (`SalonLightbox`, z-[80]) overlays,
 * both ALSO portaled to document.body, so the bar started floating on top of them. Those
 * two booleans already live in `SalonDetailV3` (the only real caller); rather than
 * re-derive "an overlay is open" from a DOM signal (both overlays toggle
 * `document.body.style.overflow`, which is an inline style, not something React can read
 * declaratively without a MutationObserver), the parent passes it down explicitly via
 * `suppressed`. Honest > clever.
 *
 * CONSENT-FLOW FIX (2026-07-25): that same z-[800] also beat the cookie consent banner
 * (`z-tooltip` = 700), which sits in the same bottom strip on mobile, so the bar physically
 * covered the banner's "Alle akzeptieren" / "Nur notwendige" buttons and ate the taps meant
 * for them: taps never reached the banner, so a first-time visitor could not dismiss it from
 * a salon page. Fix: this bar now also yields while consent is unanswered, reusing the SAME
 * `suppressed` gate rather than a second mechanism, driven by `useCookieConsent()`'s own
 * `hasConsented` (no bespoke localStorage read). Once the visitor answers either button,
 * `hasConsented` flips true and the bar returns to z-[800] as before.
 *
 * Hidden on desktop (`lg:hidden`), desktop uses SalonSidebar instead.
 */
export function SalonMobileBookBar({
  locale,
  slug,
  suppressed = false,
  cart = null,
}: {
  locale: string;
  slug: string;
  /** True while a full-screen overlay (gallery/lightbox) is open, so this z-[800] bar
   * doesn't paint over it. Defaults to false so every other/future caller is unaffected. */
  suppressed?: boolean;
  /** Book-in-place (owner 2026-10-07, 1B): services added on the page. While set, the total bar
   *  slides up over the Book button (on every width; desktop has no Book button here). */
  cart?: PdpCart | null;
}) {
  const t = useTranslations("salonDetail");
  const tSel = useTranslations("booking.serviceSelection");
  const reduce = useReducedMotion();
  // GAP #5: a searched date (?date=YYYY-MM-DD, forwarded from the search result the
  // user tapped) rides through to the booking picker instead of getting dropped.
  const searchParams = useSearchParams();
  const bookingHref = withDateParam(`/${locale}/salon/${slug}/booking`, searchParams?.get("date"));

  // CONSENT-FLOW FIX (2026-07-25): fold "consent not answered yet" into the same
  // suppressed gate below, so this z-[800] bar never covers the cookie banner's buttons.
  const { hasConsented } = useCookieConsent();

  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted || suppressed || !hasConsented) return null;

  // V3-D202 (A20): drop bg-white/95 backdrop-blur-md → bg-white per drift-detox.
  // V3-D442 (round 2): gradient content-fade above the bar instead of a hard
  // top border (CONTROL_ELEVATION: sticky bar on white = flat, no border/shadow).
  return ReactDOM.createPortal(
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-[800] bg-white px-4 py-3 before:pointer-events-none before:absolute before:inset-x-0 before:-top-6 before:h-6 before:bg-gradient-to-t before:from-white before:to-transparent before:content-['']",
        !cart && "lg:hidden",
      )}
    >
      <Link
        href={bookingHref}
        tabIndex={cart ? -1 : undefined}
        aria-hidden={cart ? true : undefined}
        className="font-body flex w-full items-center justify-center gap-2 rounded-full bg-s-ink py-3.5 text-[15px] font-[600] text-white transition-[background-color,transform] hover:bg-black active:bg-black active:scale-[0.97] active:duration-[80ms] active:ease-glide lg:invisible"
      >
        {t("bookNow")}
        <ChevronRight size={16} strokeWidth={1.9} />
      </Link>
      {/* The total bar, copied from the booking flow's own (ServicesStaffStep bottom bar): total,
          "N services · M min", Continue. It slides up from below over the Book button (the mockup's
          280ms glide) and back down when the last service is removed. */}
      <AnimatePresence>
        {cart && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { y: "105%" }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: "105%" }}
            transition={{ duration: 0.28, ease: GLIDE_EASE }}
            className="absolute inset-0 border-t border-s-border bg-white"
          >
            <div className="mx-auto flex h-full max-w-2xl items-center justify-between px-4">
              <div>
                <p className="font-body text-[14px] font-[500] leading-5 text-s-ink tabular-nums">
                  {formatCurrency(cart.total, locale)}
                </p>
                <p className="mt-1.5 flex items-center gap-1.5 text-[14px] leading-5 text-s-ink-2 tabular-nums">
                  <ShoppingCart size={13} aria-hidden />
                  {tSel("items", { count: cart.count })} · {cart.minutes} {tSel("minutes")}
                </p>
              </div>
              <Link
                href={withDateParam(cart.href, searchParams?.get("date"))}
                className="rounded-btn bg-s-ink px-6 py-3 font-heading text-[15px] font-[600] text-white transition-[transform,filter] duration-150 hover:brightness-[1.06] active:scale-[0.97]"
              >
                {tSel("continue")}
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
