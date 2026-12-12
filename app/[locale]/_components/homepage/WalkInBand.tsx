"use client";

// WalkInBand — homepage walk-in rail.
//
// 2026-10-07 (owner pick C, public/_mockups/walkin-band-2026-10, "1 C"): the section now uses the
// same frame and the same SalonCard as the "Top X" rails (title + arrow circle, photo cards). The
// cards are the plain Top-rail card (category, postcode and city). A green "Free now · Nobody
// waiting" Row 2 shipped first and the owner cut it the same day ("I don't like that at all ...
// just make it walk in normal"). This revives the
// SalonCard version turned down 2026-09-04 (REMOVED.md) by the owner's explicit pick. The icon
// tile, sub line, "Live" dot and the "All walk-ins" button are gone; the arrow opens all walk-ins.
//
// Earlier history: homepage walk-in rail (mockup-approved 2026-06-04, replaced the
// old dark teaser band). White card-band with depth, design-system blue accent
// (s-accent #276EF1) on the live wait + CTA, queue dots, swipeable shop chips
// (2 full + a ~1/4 peek so the rail reads scrollable), and an "Alle Walk-ins"
// button. Renders the same for everyone (not personalized).
//
// DATA (wired 2026-06-09): fetches GET /api/walkin/nearby on mount → real
// walk-in-enabled salons WITH live wait/queue (shared getWalkinAvailability).
// - Wait shown as a conservative RANGE (waitMinutes-waitMinutesMax); 0 → "Sofort frei".
// - Queue dots driven by real queueLength; 0 waiting → "Niemand wartet".
// - Meta line is the real street address (no geolocation → never a fake distance).
// - Each chip → that salon's PDP in WALK-IN mode (?walkin=1, read by SalonDetailV3);
//   "Alle Walk-ins" → the barbershop search with the walk_in filter applied.
// - 0 walk-in salons (feature off / none enabled) → the whole band hides (null).
// - 1 salon → single full-width chip (no peek).

import * as React from "react";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Section, SectionFrame, SectionTitle, ScrollRow } from "./SectionHeader";
import { SalonCard } from "./SalonCard";
import { SkeletonRail } from "../primitives/SkeletonCard";
import { postalToCity, safeCategory } from "../salon/_shared";

type WalkInSalon = {
  id: string;
  slug: string;
  name: string;
  rating: number;
  reviewCount: number;
  address: string;
  photoUrl: string | null;
  categories: string[];
  postalCode: string | null;
  waitMinutes: number;
  waitMinutesMax: number;
  queueLength: number;
};

export default function WalkInBand() {
  // 2026-08-15 i18n sweep: these were hardcoded German literals, so they rendered German
  // on /en, /fr and /it. Same class the owner caught on the recently-viewed row.
  const t = useTranslations("home.sections");
  const locale = useLocale();
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [salons, setSalons] = useState<WalkInSalon[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/walkin/nearby?limit=8")
      .then((r) => (r.ok ? r.json() : { salons: [] }))
      .then((d) => { if (active) setSalons(d.salons ?? []); })
      .catch((err) => {
        console.error("[WalkInBand] failed to load walk-in availability:", err);
        if (active) setSalons([]);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <SkeletonRail />;
  // Hide the whole band when there are no walk-in salons (feature off / none enabled).
  if (!salons || salons.length === 0) return null;

  return (
    <Section>
      <SectionFrame>
        <SectionTitle
          title="Walk-in"
          link={{ label: t("allWalkIns"), href: `/${locale}/barbershop?walk_in=true` }}
          scrollRef={scrollRef}
        />
        <ScrollRow ref={scrollRef}>
          {salons.map((s) => (
              <SalonCard
                key={s.id}
                slug={s.slug}
                salonId={s.id}
                name={s.name}
                rating={s.reviewCount > 0 ? s.rating : null}
                reviewCount={s.reviewCount}
                category={safeCategory(s.categories)}
                photoUrl={s.photoUrl ?? undefined}
                variant="availability"
                // Opens the PDP in walk-in mode (read by SalonDetailV3).
                href={`/${locale}/salon/${s.slug}?walkin=1`}
                postalCode={s.postalCode ?? undefined}
                city={s.postalCode ? postalToCity(s.postalCode) : undefined}
              />
          ))}
        </ScrollRow>
      </SectionFrame>
    </Section>
  );
}
