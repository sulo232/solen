import {
  Skeleton,
  SkeletonChipRow,
  SkeletonRail,
  SkeletonSearchBand,
} from "@/app/[locale]/_components/primitives";

// Home loading, owner 2026-10-07 ("skeleton loaders look wrong"): mirrors the live home, the
// phone search band and chip row, the desktop title and search bar, then card rails.
export default function Loading() {
  return (
    <div className="bg-white pb-16">
      <SkeletonSearchBand />
      <SkeletonChipRow />
      <div aria-hidden="true" className="mx-auto hidden max-w-[1280px] px-6 pt-12 pb-10 md:block">
        <Skeleton height={44} width="45%" rounded={8} />
        <Skeleton height={16} width="30%" rounded={4} className="mt-4" />
        <Skeleton height={64} width="70%" rounded="full" className="mt-8" />
      </div>
      <SkeletonRail />
      <SkeletonRail className="mt-6" />
      <SkeletonRail className="mt-6" />
    </div>
  );
}
