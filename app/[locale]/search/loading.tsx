import {
  SkeletonCard,
  SkeletonChipRow,
  SkeletonSearchBand,
} from "@/app/[locale]/_components/primitives";

// Search loading, owner 2026-10-07 ("skeleton loaders look wrong"): mirrors the live results, the
// search band and chip row, then full-width result cards (5/4 photo at radius 16, 24px apart).
export default function Loading() {
  return (
    <div className="bg-white pb-16">
      <SkeletonSearchBand />
      <SkeletonChipRow />
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-3 sm:grid-cols-2 md:px-6 md:pt-8 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonCard key={i} photoRadius={16} />
        ))}
      </div>
    </div>
  );
}
