import { Skeleton } from "@/app/[locale]/_components/primitives";

/**
 * Booking route loader. Owner 2026-10-07: "View all" on the services "works, but the skeleton loader
 * is completely wrong". Measured cause: this route had no loader of its own, so it inherited the
 * salon page's (a full-width hero photo and a title block), a layout the booking page never has.
 * This copies the first step, Select services, measured at 375px the same day: a 44px control and a
 * centred title in the top bar, a row of 40px chips, then a section title over one rounded group of
 * service rows (name, duration, price, a round add button), and the fixed bottom bar.
 */
export default function Loading() {
  return (
    <div className="min-h-screen bg-white" aria-hidden="true">
      <div className="mx-auto max-w-2xl px-4">
        <div className="flex items-center justify-between pt-3 pb-1">
          <Skeleton width={44} height={44} rounded="full" />
          <Skeleton width={130} height={18} rounded={4} />
          <span className="h-11 w-11" />
        </div>
        <div className="mt-3 flex gap-2 overflow-hidden">
          {[60, 92, 66, 70, 60].map((w, i) => (
            <Skeleton key={i} width={w} height={40} rounded="full" className="shrink-0" />
          ))}
        </div>
        <Skeleton width={70} height={18} rounded={4} className="mt-7" />
        <div className="mt-4 rounded-[20px] border border-s-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 border-t border-s-border px-5 py-[18px] first:border-t-0">
              <div className="min-w-0 flex-1">
                <Skeleton height={16} width="45%" rounded={4} />
                <Skeleton height={13} width="22%" rounded={4} className="mt-2.5" />
                <Skeleton height={15} width="30%" rounded={4} className="mt-3" />
              </div>
              <Skeleton width={36} height={36} rounded="full" className="shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 border-t border-s-border bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div>
            <Skeleton width={80} height={20} rounded={4} />
            <Skeleton width={100} height={12} rounded={4} className="mt-2" />
          </div>
          <Skeleton width={128} height={44} rounded={16} />
        </div>
      </div>
    </div>
  );
}
