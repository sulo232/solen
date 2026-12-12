import Link from "next/link";
import TermsSidebar from "./components/TermsSidebar";
import TermsContent from "./components/TermsContent";
import BackToTopButton from "./components/BackToTopButton";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "AGB / Terms of Service — solen.ch",
  description: "Allgemeine Geschäftsbedingungen und Terms of Service für solen.ch",
  alternates: {
    canonical: "https://solen.ch/de/terms",
    languages: { de: "https://solen.ch/de/terms", en: "https://solen.ch/en/terms", fr: "https://solen.ch/fr/terms", it: "https://solen.ch/it/terms" },
  },
};

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="min-h-screen bg-white">
      {/* V3-D300: retired s-coral → s-accent (Layer 2 link accent per LOCKFILE §1); s-yellow-subtle/s-yellow undefined → s-warning-bg + s-warning/20 (universal-color warning per LOCKFILE §1 + §0.4); arbitrary s-ink/X opacities → canonical s-ink-2; font-mono → font-body (LOCKFILE §2) */}
      {/* Sticky header area just for the back link and updated date */}
      <div className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-s-border print:hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <Link href="/" className="text-sm font-semibold text-s-ink-2 transition-colors hover:text-s-ink flex items-center gap-1 group">
            <span className="transition-transform group-hover:-translate-x-1">←</span> Zurück zur Startseite / Back to Home
          </Link>
          <div className="text-[13px] font-[600] leading-[18px] font-body text-s-ink-2 bg-s-bg-sunken py-1 px-3 rounded-full">
            Letzte Aktualisierung / Last Updated: 23. März 2026
          </div>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-16">

        {/* Page Header */}
        <div className="mb-8 md:mb-16">
          <h1 className="font-display text-[30px] font-[700] leading-9 tracking-[-0.02em] text-s-ink mb-4">
            Allgemeine Geschäftsbedingungen (AGB)
          </h1>
          <h2 className="font-display text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] text-s-ink-2">
            Terms of Service
          </h2>

          <div className="mt-8 p-4 bg-s-warning-bg border border-s-warning/20 rounded-[12px] text-s-ink text-sm">
            <p className="font-semibold mb-1">Hinweis: Die deutsche Fassung dieser AGB ist massgebend.</p>
            <p>Die englische Übersetzung dient ausschliesslich der Information. Bei Widersprüchen zwischen den beiden Fassungen gilt die deutsche Version.</p>
            <div className="h-px w-full border-t border-s-warning/20 my-3" />
            <p className="font-semibold mb-1 italic">Note: The German version of these Terms of Service is authoritative.</p>
            <p className="italic">The English translation is provided for information purposes only. In case of any discrepancy between the two versions, the German version shall prevail.</p>
          </div>
        </div>

        {/* Layout: Sidebar + Main Content */}
        <div className="flex flex-col md:flex-row gap-8 lg:gap-16 items-start relative">
          <TermsSidebar />

          {/* Main Terms Content */}
          {/* ig7 (2026-07-17): hand-rolled max-w-3xl (768px, wider than the 68ch/
              80ch reading-width cap) replaced with the shared .prose-measure
              utility, same swap already applied to SalonAbout.tsx. */}
          <div className="prose-measure min-w-0 flex-1 pb-24 [&_strong]:font-[500]">
            {/* GERMAN IS THE BINDING VERSION. English is a convenience translation that
                already exists; French and Italian have none, so those readers are shown the
                binding German with this notice rather than a machine translation dressed as
                terms. Auto-translating binding legal text and publishing it is a legal risk,
                not merely a quality one, and a reader is entitled to know which version
                governs. Remove the notice for a locale the moment a reviewed translation of
                that locale exists. */}
            {(locale === "fr" || locale === "it") && (
              <div className="mb-8 rounded-card border border-s-border bg-s-bg-sunken p-4">
                <p className="text-sm text-s-ink">
                  {locale === "fr"
                    ? "Ces conditions font foi en allemand. Une traduction française n'est pas encore disponible : le texte ci-dessous est la version allemande, qui seule fait foi."
                    : "Queste condizioni fanno fede in tedesco. Una traduzione italiana non è ancora disponibile: il testo qui sotto è la versione tedesca, l'unica vincolante."}
                </p>
              </div>
            )}
            <TermsContent locale={locale} />

            {/* Footer Area within content */}
            <div className="mt-16 pt-8 border-t border-s-border">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 text-sm text-s-ink-2">
                <div>
                  © 2026 solen.ch. Alle Rechte vorbehalten.
                </div>
                <div className="flex gap-4">
                  <Link href="/privacy" className="text-s-accent">
                    Datenschutzerklärung / Privacy Policy
                  </Link>
                  <a href="mailto:support@solen.ch" className="text-s-accent">
                    Kontakt / Contact
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Back to top button */}
        <BackToTopButton />
      </main>
    </div>
  );
}

