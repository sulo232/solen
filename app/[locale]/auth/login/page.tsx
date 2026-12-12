import { Suspense } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import SignIn from "@/components-legacy/auth/SignIn";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  // 2026-08-21: safe-area-aware bottom reserve, sized to the cookie banner's own footprint
  // (~144px content + 12px bottom margin, rounded to 160), same calc(...+env(safe-area-inset-bottom))
  // pattern BottomNav.tsx already uses. Measured live and reported separately: this alone does
  // not close the 10px overlap between the banner and the register line, this container is a
  // top-anchored flex column (min-h-screen, default justify-start) so trailing padding cannot
  // move earlier content, only the two gaps ABOVE the register line can, and those are
  // gate-locked pending owner confirmation, see the coder handoff note.
  return (
    <div className="min-h-screen bg-white flex flex-col px-6 pt-8 pb-[calc(160px+env(safe-area-inset-bottom))]">
      <div className="w-full max-w-sm mx-auto">
        <h1 className="font-display text-[30px] font-[700] leading-9 tracking-[-0.02em] text-s-ink">
          {t("welcome_back")}
        </h1>
        {/* mockup-ok: public/_mockups/login-uncluttered-2026-08-20.html, "B, with your three changes" panel, owner-approved */}
        <div className="mt-8">
          <Suspense>
            <SignIn />
          </Suspense>
        </div>

        <p className="text-center mt-5 text-[14px] font-normal leading-5 text-s-ink-2">
          {t("no_account_yet")}{" "}
          <Link href={`/${locale}/auth/register`}
            className="text-s-ink font-[600]">
            {t("register_title")}
          </Link>
        </p>
      </div>
    </div>
  );
}
