import {
  SkeletonChipRow,
  SkeletonRail,
  SkeletonSearchBand,
} from "@/app/[locale]/_components/primitives";

// Category route loading (coiffeur, barbershop, nails and spa re-export this one file so all four
// share one anatomy). Owner 2026-10-07 ("skeleton loaders look wrong"): mirrors the live category
// page, the search band and chip row, then card rails, instead of the old banner and bordered grid.
export default function Loading() {
  return (
    <div className="bg-white pb-16">
      <SkeletonSearchBand />
      <SkeletonChipRow />
      <SkeletonRail className="md:pt-8" />
      <SkeletonRail className="mt-6" />
    </div>
  );
}
