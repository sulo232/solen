"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronDown, Users } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Service, SalonDetail, StaffMember } from "./_shared";
import { capitalize } from "./_shared";
import { TabPill } from "../primitives/TabPill";
import { Avatar, PriceFrom, SeeAllButton, ServiceDisclosureRow, butterPress } from "../primitives";
import { GLIDE_EASE } from "../primitives/motion";
import ToggleCircle from "@/components-legacy/booking/ToggleCircle";
import { cn } from "@/lib/utils";
import { localizedField } from "@/lib/i18n/localized-field";

/** What the salon page's total bar shows (owner 2026-10-07, book-in-place 1B). */
export type PdpCart = { count: number; total: number; minutes: number; href: string };

/**
 * Duration label. Owner spec (2026-06-09): ALWAYS minutes, lowercase "min",
 * no trailing period. "45 min" / "60 min" / "90 min" (not "1 Std." or "Min.").
 * No Clock icon, text-only second row.
 */
function formatDurationDE(mins: number): string {
  return `${mins} min`;
}

/**
 * SalonServices — V2-D53.3 (2026-05-11).
 *
 * Filter pills (categories derived from `service.category` enum) + service
 * rows with name + duration + price + Book button.
 *
 * Layout split:
 *   • Mobile: divider list, no outer card border, denser padding
 *   • Desktop: each service in its own bordered rounded card with hover lift
 *
 * Brand: per "use Solen brand" instruction —
 *   • Active filter chip: emerald `bg-s-ink text-s-ink`
 *   • Book button: emerald filled
 *   • Price color: dark `text-s-ink` (NOT colored — the price itself shouldn't compete with the CTA)
 *
 * "Alle ansehen" reveals services beyond the first 5 in-place. Once expanded
 * the button hides — re-collapse on category switch.
 */
export function SalonServices({
  services,
  locale,
  slug,
  staff = [],
  onCartChange,
}: {
  services: Service[];
  locale: string;
  slug: string;
  /** V2-D53.3: full salon object (kept for callers; the sheet that used it was removed 2026-07-19). */
  salon?: SalonDetail;
  /** Stylists, for the "Anyone" pill (owner 2026-10-07, 2C). */
  staff?: StaffMember[];
  /** Book-in-place (owner 2026-10-07, 1B): the page's bottom bar shows this total. */
  onCartChange?: (cart: PdpCart | null) => void;
}) {
  const t = useTranslations("salonDetail");
  const tSel = useTranslations("booking.serviceSelection");
  // V2-D53.3: group by subcategory (Schnitt/Farbe/Styling/...) when available,
  // falling back to top-level category for older seed data.
  const grouped = React.useMemo(() => {
    return services.reduce<Record<string, Service[]>>((acc, s) => {
      const key = (s.subcategory ?? s.category ?? "andere");
      (acc[key] ??= []).push(s);
      return acc;
    }, {});
  }, [services]);

  // V2-D53.3 fix #6: always include synthetic "alle" tab so the filter
  // pill row is never empty — Fresha shows chips even with one category.
  // The "alle" tab returns all services; per-category tabs filter.
  const realCategories = Object.keys(grouped);
  const categories = realCategories.length > 0 ? ["alle", ...realCategories] : [];
  const [activeCat, setActiveCat] = React.useState<string>("alle");

  // Compute the "alle" group lazily so any category change flows through one map.
  const fullList = React.useMemo(() => Object.values(grouped).flat(), [grouped]);

  const visible = activeCat === "alle" ? fullList : (grouped[activeCat] ?? []);
  // Inline cap raised 5 -> 6 (2026-08-15). Not a taste tweak: FLOORS LAW 3 sets the density floor
  // for this exact section at ">= 6 services", and a cap of 5 sat under our own floor.
  const shown = visible.slice(0, 6);

  // Re-grouped by the salon's own category (owner 2026-08-15, correcting my misread of his
  // previous message). He asked for the CATEGORIES to be separated from each other, and I split
  // every individual service into its own card instead: "I told you on all, everything was to get
  // even beard or, like, hair and everything ... you just made everything separate, and that's not
  // okay at all. Make it revert that ... It's mixed up."
  //
  // Order is preserved from `visible`, so a group appears where its first service appears rather
  // than in an invented order.
  const shownGroups = React.useMemo(() => {
    const out: { key: string; items: Service[] }[] = [];
    for (const s of shown) {
      const key = s.subcategory ?? s.category ?? "andere";
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(s);
      else {
        const existing = out.find((g) => g.key === key);
        if (existing) existing.items.push(s);
        else out.push({ key, items: [s] });
      }
    }
    return out;
  }, [shown]);

  // Owner 2026-10-07 (book-in-place, his pick 1B with 2C, mockup public/_mockups/book-in-place-2026-10):
  // services are added right here with the booking flow's own + toggle, a total bar slides up, and an
  // "Anyone" pill picks a stylist first. Picking a stylist greys out what they don't do (a stylist with
  // no service links does everything, the same rule as the stylist step) and the stylist step is skipped.
  const [picked, setPicked] = React.useState<string[]>([]);
  const [stylist, setStylist] = React.useState<string>("any");
  const chosen = staff.find((m) => m.id === stylist) ?? null;
  const doesService = React.useCallback(
    (id: string) => !chosen || !chosen.service_ids?.length || chosen.service_ids.includes(id),
    [chosen],
  );
  const toggle = (id: string) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const pickStylist = (id: string) => {
    setStylist(id);
    const m = staff.find((x) => x.id === id);
    if (m?.service_ids?.length) setPicked((cur) => cur.filter((x) => m.service_ids!.includes(x)));
  };

  const bookingBase = `/${locale}/salon/${slug}/booking`;
  const handoff = (extra: string) => {
    const q = [picked.length ? `services=${picked.join(",")}` : "", chosen ? `staff=${chosen.id}` : "", extra]
      .filter(Boolean)
      .join("&");
    return q ? `${bookingBase}?${q}` : bookingBase;
  };

  React.useEffect(() => {
    if (!onCartChange) return;
    const rows = picked.map((id) => services.find((x) => x.id === id)).filter((x): x is Service => !!x);
    if (rows.length === 0) return onCartChange(null);
    const hasStaffStep = staff.length > 1;
    onCartChange({
      count: rows.length,
      total: rows.reduce((sum, x) => sum + x.price, 0),
      minutes: rows.reduce((sum, x) => sum + x.duration_minutes, 0),
      href: handoff(chosen || !hasStaffStep ? "step=datetime" : "step=staff"),
    });
    // handoff reads picked/chosen, both already deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, chosen, services, staff.length, onCartChange]);

  if (services.length === 0) {
    return (
      <section id="section-services">
        <SectionHeader>Services</SectionHeader>
        <p className="font-body mt-4 text-[14px] text-s-ink-2">
          Dieser Salon hat noch keine Services hinterlegt.
        </p>
      </section>
    );
  }

  // Inline preview = the active category's first 5 as ONE flat grouped list-card.
  // Real-category organization is the filter pills above (and the full per-category
  // sectioned view lives in "Alle ansehen" → booking). The old invented
  // Express/Klassisch/Signature duration tiers were removed 2026-07-24, matching the
  // booking flow's 2026-07-19 switch to the salon's own category taxonomy.

  return (
    <section id="section-services">
      <SectionHeader>Services</SectionHeader>

      {staff.length > 1 && (
        <StylistPill staff={staff} value={stylist} onChange={pickStylist} anyLabel={t("anyStylist")} />
      )}

      {/* Filter pills — always render when there's any service. Synthetic
          "Alle" appears first; real categories follow. (V2-D53.3 fix #6) */}
      {categories.length > 0 && (
        <div className="-mx-4 -mb-2 mt-3 flex gap-2 overflow-x-auto px-4 pt-1 pb-3 scroll-px-4 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:snap-start md:mx-0 md:px-0 md:scroll-px-0">{/* owner 2026-10-07: chips ran out at the gutter with a hard cut and no snap; now edge to edge with snap */}
          {/* V3-D202 (A6): inline filter chips → <TabPill> primitive. */}
          {categories.map((c) => (
            <TabPill
              key={c}
              active={activeCat === c}
              onClick={() => setActiveCat(c)}
              size="sm"
            >
              {c === "alle" ? t("allCategories") : capitalize(c)}
            </TabPill>
          ))}
        </div>
      )}

      {/* mockup-ok: ONE CARD PER CATEGORY, with the category as its heading. Owner 2026-08-15,
          correcting me: "on the services I told you, I want groups. Okay? Like, but for each
          category ... you just made everything separate, and that's not okay at all. Make it
          revert that."

          What he was pointing at in the first message was the "Alle" tab INTERLEAVING categories,
          a flat run of beard and hair services in one undifferentiated card. Splitting every
          individual service into its own card did not fix that, it just made the mixing louder.

          The grammar here is not invented and it is not mine: it is copied from the booking flow's
          own service step (components-legacy/booking/ServicesStaffStep.tsx:506-522), which has
          grouped by the salon's category since 2026-07-19, at his instruction. Same 32px rhythm
          between groups, same 16px capitalised heading, same one rounded-24 whisper card per
          category with hairline-divided rows inside. That is FLOORS LAW 8 doing its job: the same
          list is now the same object on both screens of the same funnel, which is exactly the
          drift I flagged to him earlier today. */}
      <div className="mt-5 space-y-8">
        {shownGroups.map((g) => (
          <section key={g.key}>
            <h3 className="font-display mb-3 text-[16px] font-[500] leading-[22px] capitalize text-s-ink">
              {capitalize(g.key)}
            </h3>
            <ul className="overflow-hidden rounded-[24px] border border-s-border bg-white">
              {g.items.map((s) => (
                <ServiceRow
                  key={s.id}
                  service={s}
                  locale={locale}
                  selected={picked.includes(s.id)}
                  available={doesService(s.id)}
                  onToggle={() => toggle(s.id)}
                  choicesHref={handoff(`open=${s.id}`)}
                  addLabel={tSel("add")}
                  removeLabel={tSel("remove")}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* "Alle ansehen" links into the booking flow's service step (the single
          service-selection UI); the standalone sheet was a duplicate, removed 2026-07-19. */}
      {visible.length > 0 && (
        <div className="mt-5 flex justify-center">
          {/* mockup-ok: SeeAllButton port, byte-identical pill class string */}
          <SeeAllButton label={t("viewAllServices")} href={handoff("")} />
        </div>
      )}

    </section>
  );
}

function ServiceRow({
  service,
  locale,
  selected,
  available,
  onToggle,
  choicesHref,
  addLabel,
  removeLabel,
}: {
  service: Service;
  locale: string;
  selected: boolean;
  /** False when the chosen stylist does not do this service (2C): greyed, not addable. */
  available: boolean;
  onToggle: () => void;
  /** A service with a required option or add-ons opens the booking flow's sheet for it. */
  choicesHref: string;
  addLabel: string;
  removeLabel: string;
}) {
  const name = localizedField(service as unknown as Record<string, unknown>, "name", locale);
  // V3-D227 (2026-05-27, user-paste Fresha service-row spec):
  //   - 3-row stack: name (16/700) / duration grey (14/400 "30 Min.") / price (15/700 "ab N CHF")
  //   - NO description line in the list view (Fresha doesn't show it, keeps density). SUPERSEDED
  //     2026-08-09 by owner decision 10: the description is not printed in the row, it OPENS on
  //     tap, so the collapsed row keeps exactly the density this line was protecting.
  //   - NO Clock icon next to duration (Fresha is text-only)
  //   - Price format "ab {N} CHF" (German "ab" prefix, currency suffix)
  //   - BOTH mobile AND desktop variants get the same bordered card treatment now
  //     (previously mobile was a bare list with no border — off-spec)
  // V3-D346 (2026-05-28): name 600->500 + price bold->grey-normal per LOCKFILE §2.5
  // card-hierarchy rule A13 — exactly one ink anchor (the service name); duration + price recede.
  // P1 fix (owner-approved 2026-07-15, fixes-refined): SUPERSEDED per CLAUDE.md taste rule 5 /
  // V3-D442 (a card may carry TWO ink elements, name + price, when the name stays visibly
  // larger): price goes back to bold ink, matching SalonBundles/SalonProducts on this page,
  // duration alone recedes to grey.
  // mockup-ok: RANGE LAW A1 (2026-07-25), owner-approved via /dev/flatness ("go apply
  // evrth"). Name 600->500 (matches the Team-card-name sibling role, LOCKFILE §2 "500");
  // "Buchen" 600->500 (it's the Secondary CTA role, LOCKFILE §2.5 locks that at 500, and
  // there can be several of these per screen so it is never "the one commit CTA" the task
  // keeps at 600, that's SalonMobileBookBar's single "Termin buchen"); price div drops its
  // own font-bold and instead passes PriceFrom's `emphasis` prop, so ONLY the amount stays
  // bold (the price value, kept per A1) while the "ab" prefix recedes to the div's own
  // (now-normal) inherited weight, its colour (text-s-ink-2 inside PriceFrom) already
  // marks it as a qualifier, not part of the number+currency unit (taste rule 5).
  // Owner decision 10 (2026-08-09), verbatim "A like short n if its too long tap to expand yk":
  // the row stays short and the salon's own description opens on tap, the same way the booking
  // service step has behaved since 2026-07-18. Both surfaces now render the ONE
  // <ServiceDisclosureRow> primitive (this was the salon-page half of the rollout parked in
  // _plans/BOOKING_SVC_TIERED.md, mockup public/_mockups/liftup-salon-services-expand/index.html).
  // Type stays exactly as locked here (name 500, duration 13/14 grey, PriceFrom emphasis); only the
  // disclosure comes from the primitive. "Buchen" stays a SIBLING, so tapping the row never books.
  const inner = (
    <div className="flex items-center justify-between gap-4">
      <ServiceDisclosureRow
        title={
          <div className="font-body text-[16px] font-[500] leading-[22px] text-s-ink">
            {name}
          </div>
        }
        meta={
          <div className="font-body mt-1 text-[14px] leading-5 text-s-ink-2">
            {formatDurationDE(service.duration_minutes)}
          </div>
        }
        description={localizedField(service as unknown as Record<string, unknown>, "description", locale)}
        price={
          <div className="font-body mt-3 text-[14px] text-s-ink">
            {/* Owner 2026-10-07: "remove all from ... the from". The row price is this service's exact base price */}
            {/* (no staff overrides; paid options are priced where they are picked), so it stands bare. */}
            <PriceFrom amount={service.price} emphasis />
          </div>
        }
      />
      {/* Owner 2026-10-07 (1B): "Book" became the booking flow's own + toggle, added in place. */}
      {service.has_choices && available ? (
        <Link href={choicesHref} aria-label={`${addLabel}: ${name}`} className={cn("shrink-0", butterPress("icon"))}>
          <ToggleCircle selected={false} />
        </Link>
      ) : (
        <button
          type="button"
          onClick={onToggle}
          disabled={!available}
          aria-pressed={selected}
          aria-label={`${selected ? removeLabel : addLabel}: ${name}`}
          className={cn("shrink-0 disabled:cursor-not-allowed", butterPress("icon"))}
        >
          <ToggleCircle selected={selected} />
        </button>
      )}
    </div>
  );

  // mockup-ok: REVERTED to the hairline-divided row it was before this morning (owner 2026-08-15,
  // "make it revert that"). Byte-identical to the class string that shipped before the
  // one-card-per-service experiment, so this restores an appearance rather than introducing one.
  // Geometry note kept: py-[18px] -> py-4 (16) came from the 2026-07-17 sweep, the tighter
  // neighbour per the row-list convention (SalonBundles.tsx:148 py-3, SalonProducts.tsx:105
  // py-3.5) is closer to 16 than 20.
  return (
    <li
      className={cn(
        "border-t border-s-border px-5 py-4 transition-[background-color,opacity] duration-200 ease-glide first:border-t-0 md:px-6",
        selected && "bg-s-bg-sunken/60",
        !available && "opacity-40",
      )}
    >
      {inner}
    </li>
  );
}

/**
 * The "Anyone" pill (owner 2026-10-07, his pick 2C in public/_mockups/book-in-place-2026-10): a 40px
 * capsule with a 28px avatar, the name and a chevron, opening a list of Anyone plus every stylist.
 */
function StylistPill({
  staff,
  value,
  onChange,
  anyLabel,
}: {
  staff: StaffMember[];
  value: string;
  onChange: (id: string) => void;
  anyLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const wrap = React.useRef<HTMLDivElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const reduce = useReducedMotion();
  const chosen = staff.find((m) => m.id === value) ?? null;

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const anyMark = (px: number) => (
    <span
      className="grid shrink-0 place-items-center rounded-full border border-s-border bg-white text-s-ink"
      style={{ width: px, height: px }}
      aria-hidden
    >
      <Users size={Math.round(px * 0.5)} strokeWidth={2} />
    </span>
  );
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div ref={wrap} className="relative mt-4">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="font-body inline-flex h-10 items-center gap-2 rounded-full border border-s-border bg-white pl-1.5 pr-3 text-[14px] font-medium text-s-ink transition-transform active:scale-[0.97] active:duration-[80ms] active:ease-glide"
      >
        {chosen ? <Avatar src={chosen.avatar_url} name={chosen.name} size={28} /> : anyMark(28)}
        {chosen ? chosen.name : anyLabel}
        <ChevronDown size={16} strokeWidth={2} className="text-s-ink-2" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-label={anyLabel}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4, filter: "blur(4px)" }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, filter: "blur(4px)" }}
            transition={{ duration: 0.2, ease: GLIDE_EASE }}
            className="absolute inset-x-0 top-full z-30 mt-2 rounded-[16px] border border-s-border bg-white p-1.5 shadow-elevation-3"
          >
            {[{ id: "any", name: anyLabel, avatar_url: null as string | null }, ...staff].map((m) => (
              <li key={m.id} role="option" aria-selected={value === m.id}>
                <button
                  type="button"
                  onClick={() => pick(m.id)}
                  className={cn(
                    "font-body flex w-full items-center gap-3 rounded-[10px] p-2 text-left text-[14px] leading-5 font-medium text-s-ink transition-colors duration-200 ease-glide hover:bg-s-bg-sunken",
                    value === m.id && "bg-s-bg-sunken",
                  )}
                >
                  {m.id === "any" ? anyMark(36) : <Avatar src={m.avatar_url} name={m.name} size={36} />}
                  {m.name}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    // V3-D202 (A6): font-body → font-display Inter Tight + Scale B clamp + tracking lock.
    <h2 className="font-display text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] text-s-ink">
      {children}
    </h2>
  );
}
