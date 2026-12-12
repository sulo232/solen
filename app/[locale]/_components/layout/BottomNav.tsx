"use client";

// exists-check: `npm run exists BottomNav` returns 2 REMOVED rows and 0 live components. Both
// graveyard rows are NARROWER than they read and NEITHER covers this surface:
//   2026-07-02  a FABRICATED bottom bar drawn on a map MOCKUP ("Solen has NO bottom nav")
//   2026-07-15  a SECOND nav on the operator DASHBOARD, which already has a sidebar
// The customer mobile-web surface has no nav of its own at all, which is the gap this fills.
// A reversal row was filed with `npm run removed` in the same turn, carrying the owner's verbatim
// yes, so a future session finds the approval instead of the old refusal.
//
// Owner 2026-08-10, live and explicit, after picking option C off /dev/menu-placement:
//   "I saw the hamburger menu. I think I want to have, like, a bottom navigation bar for, you
//    know, the web area, so it's actually, like, easier."
//
// MEASURED, NOT EYEBALLED. airbnb.ch, real mobile web, 375x812, the same day:
//   bar      fixed, white, border-top 1px #EBEBEB, NO shadow, z-index 1
//   height   125 total, of which 60 is bottom padding for browser chrome + home indicator
//   items    THREE, each 73x44
//   icon     24x24
//   label    10px, weight 500 active / 400 inactive
//   active   brand red #DA1247 on icon AND label; inactive #6C6C6C
//   hamburger  none anywhere on the page
// That measurement also killed my own first objection before I could raise it. I was about to say
// a bottom bar is an APP pattern that mobile web does not use. It is false, and checking cost
// thirty seconds.
//
// THREE DELIBERATE DIFFERENCES FROM THE REFERENCE, each with its reason:
//
//  1. LABEL IS 12px, NOT THEIR 10. Sub-12px text is below this project's legibility floor
//     (LOCKFILE 2.5) and an armed drift gate refuses it. A statutory-adjacent floor does not lose
//     to a reference measurement. The cost, named: our bar is a few px taller than theirs.
//
//  2. ACTIVE IS INK, NOT A BRAND COLOUR. Theirs is Rausch red on icon and label. Our contract puts
//     blue on small clickable accents only and never on a selected state, and the CONTENT TABS row
//     (owner 2026-07-21) settles the nearest case: active = 600 ink, inactive = 400 ink-2, no fill.
//     A bottom tab is a content tab that happens to live at the thumb, so it inherits that, and the
//     icon fill carries the rest of the signal.
//
//  3. FOUR ITEMS, AND THE FOURTH IS THE MENU. Theirs is three and has no menu at all, because
//     Airbnb puts location inside search. Ours cannot: `MobileMenu` carries the city selector AND
//     the language switcher, and after this lands it has no other trigger on any customer route.
//     Dropping it to three would strand both, which is the exact defect that stopped the hamburger
//     from simply being deleted last turn.
//
// WHERE IT HIDES, and this is a floor deciding rather than a preference: `SalonMobileBookBar`
// (`fixed inset-x-0 bottom-0 z-[800] lg:hidden`) is the PDP's Buchen commit action. Two fixed bars
// stacked at the bottom is precisely the "now we have two navigation, just clutter" the owner
// killed on the dashboard on 2026-07-15. The sticky-CTA floor (hierarchy-density-06) says the
// commit action owns that slot, so the nav yields to it. Same for the booking flow, checkout and
// the queue tracker, which `HideInBooking` already enumerates.
//
// registry-sync-ok: row added to _design-system/COMPONENT_REGISTRY.md and
// _design-system/components/BottomNav.md written in the same turn.

import * as React from "react";
// Plain next/link, NOT next-view-transitions: a view transition suppresses rendering until the new
// route commits (measured 2026-10-07 in WebKit: 7 frames in 900ms, then a multi-second freeze in
// dev), which froze the pill mid-morph. Tab switches skip the page cross-fade so the pill animates
// while the next page loads.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useTranslations } from "next-intl";
import { NavBookmarkIcon, NavHomeIcon, NavSearchIcon, NavUserIcon } from "./NavIcons";
import type { Session } from "@supabase/supabase-js";
import { createBrowserSupabaseClient } from "@/lib/supabase-browser";
import { cn } from "@/lib/utils";

/** Every label comes from the existing `navigation` namespace. No new copy was written.
 *
 * HIS THREE CORRECTIONS, 2026-08-10, applied here and not only to the mockups:
 *   "there shouldn't be, like, hamburger menu. There should be a profile."
 *   "and then saved maybe, like, a heart icon."
 *   "instead of search, like, home about that... No. No. Not home. No. Home is ass."
 *
 * The third one resolves itself on a re-read rather than needing him: he floated replacing Search
 * with Home and then rejected Home in the same breath. Nothing was said against Search, so Search
 * survives by his own elimination. Saying that out loud because guessing at a garbled word is how
 * the last four rounds went wrong.
 *
 * THE HAMBURGER COULD GO WITHOUT STRANDING ANYTHING, checked rather than assumed. Removing the
 * Menu item removes the last trigger for `MobileMenu`, so both things that lived only in that
 * sheet were traced to a second home first:
 *   language  -> /profile/settings/language, linked from /profile/settings:95 (`hubLanguage`)
 *   city      -> the search overlay's own "Wo?" field, on every search entry point
 * Neither is reachable only through the sheet, so nothing is lost. MobileMenu itself still exists
 * and Header keeps its own trigger on deep pages.
 */
// 2026-10-07 owner: his own Iconly icons replace the Lucide set (NavIcons.tsx): Home on the first
// tab ("where the home is I want the home SVG"), so its label is now Home; Search on Inspo;
// Bookmark on Saved; User on the profile tab.
const ITEMS = [
  { key: "search", href: "", labelKey: "home", Icon: NavHomeIcon },
  // Compass, not Sparkles. Sparkles is banned by name in this project's icon rules, and Compass is
  // the app's OWN prior answer for this destination: the deprecated
  // components-legacy/layout/BottomTabBar.tsx used `Compass` for `/inspo` before web dropped its
  // bar. Reusing it rather than picking a fresh glyph.
  { key: "inspo", href: "/inspo", labelKey: "discover", Icon: NavSearchIcon },
  // Heart, not Bookmark. His words: "saved maybe, like, a heart icon." It also matches the heart
  // already on every SalonCard, so the save action and the saved list finally use one glyph.
  { key: "saved", href: "/inspo/saved", labelKey: "saved", Icon: NavBookmarkIcon },
] as const;

// previewPath: a /dev mockup (where the product chrome is hidden) mounts the bar as if on that route.
// Capsule edges spring in 0.18s (leading) and 0.26s (trailing): owner 2026-11-17 on /dev/search-sheet
// "motion too raggedy n slow" (was 0.3 / 0.5, over MOTION.md's 300ms cap for in-place changes).
const MORPH = { lead: 0.18, trail: 0.26 };

// Owner 2026-11-17 "when it scrolls down it shrinks" (picked "New"): true after 24px of scrolling down
// past the top 80px, false after 24px back up or near the top. The 24px run, not any reversal, keeps iOS
// momentum and rubber-band from flickering it. Off under reduced motion (no listener, full size).
function useScrolledDown(off: boolean) {
  const [down, setDown] = React.useState(false);
  React.useEffect(() => {
    if (off) return setDown(false);
    const root = document.documentElement;
    let last = window.scrollY;
    let run = 0; // signed distance scrolled in the current direction
    const onScroll = () => {
      const y = Math.min(Math.max(window.scrollY, 0), root.scrollHeight - window.innerHeight); // ignore rubber-band
      const d = y - last;
      last = y;
      if (y < 80) {
        run = 0;
        return setDown(false);
      }
      run = Math.sign(d) === Math.sign(run) ? run + d : d;
      if (run > 24) setDown(true);
      else if (run < -24) setDown(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [off]);
  return down;
}

export default function BottomNav({ locale, previewPath }: { locale: string; previewPath?: string }) {
  const realPath = usePathname();
  const pathname = previewPath ?? realPath ?? "/";
  const t = useTranslations("navigation");
  const [session, setSession] = React.useState<Session | null>(null);
  React.useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, sess) => setSession(sess));
    return () => subscription.unsubscribe();
  }, []);
  const loggedIn = !!session;

  const base = `/${locale}`;
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) || "/" : pathname;

  const isActive = (href: string) => {
    if (!href) {
      // "Suchen" owns the home page and every category/search route, which is where the search
      // pill lives. Anything deeper belongs to no tab and leaves them all inactive, rather than
      // lighting one up wrongly.
      return rest === "/" || /^\/(search|coiffeur|barbershop|nails|spa)(\/|$)/.test(rest);
    }
    return rest === href || rest.startsWith(href + "/");
  };
  const profileActive = /^\/(profile|account|auth)(\/|$)/.test(rest);


  // NO LABELS, SO NOTHING TO CONDENSE (owner 2026-10-07: "remove the text ... completely").
  // The scroll-condense from 2026-08-10/11 only ever dropped the labels and some height; with the
  // labels gone the bar stays one size, which is also what the Uber bar he picked does.


  // THE MORPH (owner 2026-10-07: "make a morphing ... the bottom navigation bar morphing is like
  // the most important part"). One grey pill lives under the tabs and travels between them instead
  // of each tab painting its own background. It is driven by a motion value, so:
  //   - a tap moves it at once (optimistic `pending`), before the route has even loaded;
  //   - the move is liquid: the pill's LEADING edge springs ahead fast while the TRAILING edge
  //     follows slower, so the pill stretches across the gap, thins a little while stretched, and
  //     pulls itself back to round on arrival (the iOS tab bar look);
  //   - a finger can grab the bar and slide the pill across the tabs 1:1 (LOCKFILE 16.5.1: 10px
  //     hysteresis, pointer capture, touch-action none on the bar only); release picks the tab the
  //     momentum points at (16.5.2 projection) and springs there carrying the release velocity
  //     (16.5.3), then navigates.
  // Reduced motion: dragging still tracks 1:1, the release just jumps (16.5.8).
  const router = useRouter();
  const reduce = useReducedMotion();
  const scrolledDown = useScrolledDown(!!reduce);
  const tabs = [
    ...ITEMS.map((it) => ({ key: it.key, href: `${base}${it.href}`, label: t(it.labelKey), Icon: it.Icon, on: isActive(it.href) })),
    {
      key: "profile",
      href: loggedIn ? `${base}/profile` : `${base}/auth/login`,
      label: loggedIn ? t("account") : t("login"),
      Icon: NavUserIcon,
      on: profileActive,
    },
  ];
  // Most specific match wins: /inspo/saved also starts with /inspo, and must light Saved, not Inspo.
  const activeIndex = tabs.reduce(
    (best, tab, i) => (tab.on && (best < 0 || tab.href.length > tabs[best].href.length) ? i : best),
    -1,
  );
  const [pending, setPending] = React.useState<number | null>(null);
  React.useEffect(() => setPending(null), [pathname]);
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const shown = dragIndex ?? pending ?? activeIndex;

  const listRef = React.useRef<HTMLUListElement>(null);
  const [itemW, setItemW] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => setItemW(el.clientWidth / tabs.length);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tabs.length]);

  // The pill is two edges, not a position: `x` (left edge) and `right`.
  const x = useMotionValue(0);
  const right = useMotionValue(0);
  const width = useTransform(() => Math.max(right.get() - x.get(), 0));
  // Stretched pill gets a little thinner (up to 14% at double width), round again at rest.
  const scaleY = useTransform(() => (itemW ? 1 - Math.min(Math.max(width.get() / itemW - 1, 0), 1) * 0.14 : 1));
  const placed = React.useRef(false);
  const dragging = React.useRef(false);

  const settleTo = React.useCallback(
    (index: number, velocity = 0) => {
      const l = index * itemW;
      const r = l + itemW;
      if (reduce) {
        x.set(l);
        right.set(r);
        return;
      }
      // Overshoot is earned by a flick only (LOCKFILE 16.5.4); a tap hop lands without bounce.
      const bounce = Math.abs(velocity) > 250 ? 0.2 : 0;
      const movingRight = l > x.get();
      const lead = { type: "spring" as const, duration: MORPH.lead, bounce, velocity };
      const trail = { type: "spring" as const, duration: MORPH.trail, bounce: 0, velocity };
      animate(x, l, movingRight ? trail : lead);
      animate(right, r, movingRight ? lead : trail);
    },
    [itemW, reduce, x, right],
  );

  React.useEffect(() => {
    if (!itemW || shown < 0 || dragging.current) return;
    if (!placed.current) {
      placed.current = true;
      x.set(shown * itemW);
      right.set(shown * itemW + itemW);
      return;
    }
    settleTo(shown);
  }, [shown, itemW, settleTo, x, right]);

  // Gesture state lives in a ref: it changes on every pointermove and must not re-render.
  const g = React.useRef<{ id: number; startX: number; grab: number; moved: boolean; hist: { x: number; t: number }[] } | null>(null);
  const suppressClick = React.useRef(false);
  const maxX = itemW * (tabs.length - 1);
  // 16.5.5 rubber band past either end.
  const band = (raw: number) => {
    const c = 0.55;
    if (raw < 0) return -((-raw * itemW * c) / (itemW + c * -raw));
    if (raw > maxX) return maxX + ((raw - maxX) * itemW * c) / (itemW + c * (raw - maxX));
    return raw;
  };

  // Screen x to the list's own (unscaled) x: while the bar is shrunk, k = 0.82.
  const toList = (clientX: number) => {
    const el = listRef.current;
    if (!el) return clientX;
    const r = el.getBoundingClientRect();
    return (clientX - r.left) / (r.width / el.offsetWidth || 1);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLUListElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const local = toList(e.clientX);
    // Grab offset: on the pill, keep where the finger landed on it; anywhere else, centre the
    // pill under the finger once the drag commits.
    const onPill = shown >= 0 && local >= x.get() && local <= x.get() + itemW;
    g.current = { id: e.pointerId, startX: e.clientX, grab: onPill ? local - x.get() : itemW / 2, moved: false, hist: [] };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLUListElement>) => {
    const st = g.current;
    if (!st || st.id !== e.pointerId || !itemW) return;
    if (!st.moved) {
      if (Math.abs(e.clientX - st.startX) < 10) return;
      st.moved = true;
      dragging.current = true;
      x.stop();
      right.stop();
      listRef.current?.setPointerCapture(e.pointerId);
    }
    const pos = band(toList(e.clientX) - st.grab);
    x.set(pos);
    right.set(pos + itemW);
    st.hist.push({ x: pos, t: e.timeStamp });
    if (st.hist.length > 5) st.hist.shift();
    const near = Math.max(0, Math.min(tabs.length - 1, Math.round(pos / itemW)));
    setDragIndex(near);
  };
  const endDrag = (cancelled: boolean) => {
    const st = g.current;
    g.current = null;
    if (!st || !st.moved) return;
    dragging.current = false;
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    let v = 0;
    if (st.hist.length >= 2) {
      const a = st.hist[0], b = st.hist[st.hist.length - 1];
      if (b.t > a.t) v = ((b.x - a.x) / (b.t - a.t)) * 1000;
    }
    // Projection as LOCKFILE 16.5.2, but with Apple's `.fast` rate (d = 0.99, the paging rate)
    // instead of the free-scroll 0.998: measured 2026-10-07, 0.998 threw an ordinary one-tab swipe
    // two and a half tabs. A flick still advances at most one tab past where the finger let go.
    const d = 0.99;
    const projected = x.get() + ((v / 1000) * d) / (1 - d);
    const near = Math.round(x.get() / itemW);
    const index = cancelled
      ? Math.max(0, activeIndex)
      : Math.max(0, Math.min(tabs.length - 1, Math.max(near - 1, Math.min(near + 1, Math.round(projected / itemW)))));
    setDragIndex(null);
    setPending(index);
    settleTo(index, v);
    if (!cancelled && index !== activeIndex) router.push(tabs[index].href);
  };

  return (
    <nav
      aria-label={t("mobileNavigation")}
      className={cn(
        // md:hidden , desktop already carries the full nav inside the header.
        // z-nav (150): above page content, below sheets, modals and toasts (2026-09-04 fix).
        "md:hidden fixed inset-x-0 bottom-0 z-nav",
        // A full-screen sheet owns the bottom of the phone while it is up (N1, 2026-08-11).
        "[body[data-overlay-open]_&]:hidden",
        // 2026-10-07, owner pick B "Uber" (public/_mockups/bottom-bar-2026-10): solid white, 4px inner
        // padding, inset 12.5% each side. Owner 2026-11-17 picked "New" on /dev/search-sheet: no edge
        // (the "weird line" he removed from the search bar) and the search bar's own shadow.
        "rounded-full bg-white p-1 mx-[12.5%]",
        // Shrinks to 82% from its bottom centre while scrolling down, all four tabs kept (iOS 26
        // tabBarMinimizeBehavior .onScrollDown); snap tier, 150ms glide (MOTION.md).
        "origin-bottom transition-transform duration-150 ease-glide will-change-transform motion-reduce:transition-none",
        scrolledDown && "scale-[0.82]",
        // Owner 2026-10-07 on his iPhone: sit it "a little bit near" Safari's bottom bar. 4px plus
        // the safe area (was 12px plus the safe area).
        "mb-[calc(4px+env(safe-area-inset-bottom))]",
      )}
      // viewTransitionName: when ANOTHER link cross-fades the page, the bar must not ghost between
      // its old and new state (globals.css, ::view-transition-*(bottom-nav)).
      style={{ boxShadow: "0 6px 20px rgba(0,0,0,0.10)", viewTransitionName: "bottom-nav" }} // mockup-ok: HomeSearchPill's shadow, /dev/search-sheet?v=motion
    >
      <ul
        ref={listRef}
        className="relative mx-auto flex max-w-[680px] touch-none select-none items-stretch"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => endDrag(false)}
        onPointerCancel={() => endDrag(true)}
      >
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-s-bg-sunken"
          style={{ width, x, scaleY, opacity: shown >= 0 && itemW ? 1 : 0 }}
        />
        {tabs.map(({ key, href, label, Icon, on }, i) => {
          const lit = i === shown;
          return (
            <li key={key} className="relative flex-1">
              {/* PROFILE (last tab) replaced the hamburger, owner 2026-08-10; its label and
                  destination flip on real auth state, session read exactly as Header.tsx does. */}
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                // Icon only (owner 2026-10-07), so the name moves into the accessible label.
                aria-label={label}
                draggable={false}
                onClick={(e) => {
                  if (suppressClick.current) {
                    e.preventDefault();
                    return;
                  }
                  setPending(i);
                }}
                className={cn(
                  // 48px item, over the 44px touch floor.
                  "flex h-12 items-center justify-center rounded-full transition-colors duration-200 ease-glide",
                  lit ? "text-s-ink" : "text-s-ink-2",
                  "active:[&_svg]:scale-[0.94]", // press: icon tier, 90ms (MOTION.md)
                )}
              >
                <Icon
                  size={24}
                  strokeWidth={lit ? 2 : 1.5}
                  // The tab that lights up pops its icon in from 0.88 while the capsule slides under it.
                  className={cn(
                    "transition-transform duration-[90ms] ease-glide motion-reduce:transition-none",
                    lit && "animate-nav-pop motion-reduce:animate-none",
                  )}
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
