"use client";

import { Compass } from "lucide-react";
import { useTranslations } from "next-intl";
import EmptyState from "@/components-legacy/ui/EmptyState";

export default function DiscoveryEmptyState({ reset }: { reset?: () => void }) {
  const t = useTranslations("discovery");

  return (
    <EmptyState
      icon={Compass}
      title={t("emptyTitle")}
      message={t("emptyMessage")}
      action={
        reset ? (
          <button
            onClick={reset}
            className="mt-4 inline-flex items-center gap-2 border border-s-ink/15 text-s-ink/70 font-heading text-[15px] font-[600] px-5 py-2.5 rounded-btn hover:border-s-ink/30 hover:text-s-ink active:scale-[0.97] active:duration-[80ms] transition-[transform,border-color,color] duration-150"
          >
            {t("resetFilters")}
          </button>
        ) : null
      }
    />
  );
}
