"use client";

// Exists-check (2026-10-22): `npm run exists "all stores"` 0 hits, "all salons" only the dashboard
// AllSalonsPage (operator side, unrelated). Composes the home's own Section/SectionTitle/SalonCard.
import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { Section, SectionFrame, SectionTitle } from "./SectionHeader";
import { SalonCard } from "./SalonCard";
import type { SalonCardDataMap } from "./salonCardData";
import { nameForLocale } from "@/lib/min-price-service";

/** Owner 2026-10-22: "when you go down, make it so there's all stores", Uber Eats' "All stores":
 *  every active salon as one full-width card, best rated first, at the end of the home feed. */
export default function AllSalons({ salonData, ids }: { salonData: SalonCardDataMap; ids: string[] }) {
  const t = useTranslations("home.sections");
  const locale = useLocale();
  const salons = ids.flatMap((id) => {
    const s = salonData[id];
    return s?.name && s.slug && s.category ? [{ ...s, id, name: s.name, slug: s.slug, category: s.category }] : [];
  });
  if (salons.length < 2) return null;

  return (
    <Section>
      <SectionFrame>
        {/* pt-[10px] + mt-[14px]: the rails' rhythm (title 22 under the section top, 14 to the
            content), owner-approved on /dev/unslop 2026-11-01. Page template in LOCKFILE. */}
        <div className="pt-[10px]">
          <SectionTitle title={t("allSalons")} />
        </div>
        <ul className="mt-[14px] flex flex-col gap-6">
          {salons.map((s) => (
            <li key={s.id}>
              <SalonCard
                slug={s.slug}
                salonId={s.id}
                name={s.name}
                rating={s.rating}
                reviewCount={s.reviewCount}
                category={s.category}
                photoUrl={s.photoUrl ?? undefined}
                variant="availability"
                priceFromCHF={s.priceFromCHF}
                priceVaries={s.priceVaries}
                priceFromService={nameForLocale(s.priceFromServiceNames, locale)}
                postalCode={s.postalCode ?? undefined}
                city={s.city ?? undefined}
                walkIn={s.walkIn}
                widthClassName="w-full"
              />
            </li>
          ))}
        </ul>
      </SectionFrame>
    </Section>
  );
}
