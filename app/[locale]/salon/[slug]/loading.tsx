import { Skeleton } from "@/app/[locale]/_components/primitives";

// Salon page loading. Owner 2026-10-07 ("skeleton loaders look wrong"): on a phone the live page
// opens with a full-bleed 4/3 photo, the white sheet rising over it, the 30px name, the rating
// and address lines, then sections. The old skeleton drew a boxed desktop gallery 64px down.
export default function Loading() {
  return (
    <div className="min-h-screen bg-white" aria-hidden="true">
      {/* Phone */}
      <div className="md:hidden">
        <div className="aspect-[4/3] w-full">
          <Skeleton rounded={0} className="h-full w-full" />
        </div>
        <div className="relative -mt-5 rounded-t-[20px] bg-white px-4 pt-5">
          <Skeleton height={30} width="70%" rounded={6} />
          <Skeleton height={15} width="45%" rounded={4} className="mt-4" />
          <Skeleton height={15} width="55%" rounded={4} className="mt-2.5" />
          <Skeleton height={18} width={110} rounded={4} className="mt-12" />
          <Skeleton height={14} width="100%" rounded={4} className="mt-4" />
          <Skeleton height={14} width="92%" rounded={4} className="mt-2" />
          <Skeleton height={14} width="60%" rounded={4} className="mt-2" />
          <Skeleton height={18} width={90} rounded={4} className="mt-12" />
          <div className="mt-4 flex gap-2 overflow-hidden">
            {[48, 96, 72, 80].map((w, i) => (
              <Skeleton key={i} width={w} height={40} rounded="full" className="shrink-0" />
            ))}
          </div>
        </div>
      </div>
      {/* Desktop */}
      <div className="mx-auto hidden max-w-5xl px-4 pt-16 md:block">
        <Skeleton rounded={20} className="mb-8 aspect-[16/7] w-full" />
        <div className="grid grid-cols-3 gap-8">
          <div className="col-span-2 space-y-4">
            <Skeleton height={34} width="50%" rounded={6} />
            <Skeleton height={16} width="35%" rounded={4} />
            <Skeleton height={16} width="45%" rounded={4} />
          </div>
          <Skeleton height={400} rounded={20} />
        </div>
      </div>
    </div>
  );
}
