import * as React from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "./Skeleton";

/**
 * Route loading skeletons, built only from the canonical `<Skeleton>` primitive.
 *
 * Owner 2026-10-07: "the skeleton loaders look wrong everywhere". Measured cause: every route
 * loading.tsx still drew the 2026-06 layout (a 400px desktop hero, 6 category tiles, bordered
 * square cards), so opening a page flashed a layout the page never has. These pieces copy the
 * live geometry measured at 375px on 2026-10-07:
 *   - search band: 64px capsule, 16px side margin, 12px top, soft shadow (HomeSearchPill)
 *   - chip row: 40px capsules, 8px gap, 20px above and below (CategoryPillRow)
 *   - section header: 18px title row in a 44px row, cards 41px below the title (SectionTitle)
 *   - salon card: 5/4 photo at radius 22, no border, then a 14px name line and two 12px meta
 *     lines (SalonCard), at SalonCard's own responsive widths, 12px apart
 */

/** The SalonCard rail width rule, copied from SalonCard.tsx so the placeholder is the card's size. */
const RAIL_CARD_W = [
  "w-[calc((100vw-44px)/1.5)]",
  "sm:w-[calc((100%-24px)/3)]",
  "md:w-[calc((100%-36px)/4)]",
  "lg:w-[calc((100%-48px)/5)]",
  "xl:w-[calc((100%-60px)/6)]",
].join(" ");

export interface SkeletonCardProps {
  /** Extra classes on the outer wrapper (width, grid sizing). */
  className?: string;
  /** Photo corner radius. 22 matches the home rail SalonCard; 16 the search result card. */
  photoRadius?: number;
}

/** A SalonCard-shaped placeholder: 5/4 photo, name line, two meta lines. */
export function SkeletonCard({ className, photoRadius = 22 }: SkeletonCardProps) {
  return (
    <div aria-hidden="true" className={className}>
      <div className="aspect-[5/4] w-full">
        <Skeleton rounded={photoRadius} className="h-full w-full" />
      </div>
      <Skeleton height={14} width="70%" rounded={4} className="mt-[11px]" />
      <Skeleton height={12} width="40%" rounded={4} className="mt-2" />
      <Skeleton height={12} width="85%" rounded={4} className="mt-2" />
    </div>
  );
}

/** The phone search band: one 64px capsule, as HomeSearchPill draws it. Phone only. */
export function SkeletonSearchBand() {
  return (
    <div aria-hidden="true" className="px-4 pt-3 md:hidden">
      <div
        className="h-16 w-full rounded-full bg-white"
        style={{ boxShadow: "0 6px 20px rgba(0,0,0,0.10)" }}
      />
    </div>
  );
}

/** The category chip row under the search band. Phone only, like the real row. */
export function SkeletonChipRow() {
  return (
    <div aria-hidden="true" className="flex gap-2 overflow-hidden px-4 py-5 md:hidden">
      {[76, 126, 135, 96].map((w, i) => (
        <Skeleton key={i} width={w} height={40} rounded="full" className="shrink-0" />
      ))}
    </div>
  );
}

/** One home-style section: a title line, a 44px arrow circle and a row of salon cards. */
export function SkeletonRail({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("mx-auto max-w-[1280px] px-4 py-2 md:px-6", className)}>
      <div className="flex h-11 items-center justify-between">
        <Skeleton height={18} width={150} rounded={4} />
        <Skeleton width={38} height={38} rounded="full" />
      </div>
      <div className="mt-2.5 flex gap-3 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonCard key={i} className={cn("shrink-0", RAIL_CARD_W)} />
        ))}
      </div>
    </div>
  );
}
