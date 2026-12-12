import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sicherheit — Solen",
  description: "Wie Solen Sie schützt: sichere Zahlungen über Stripe, geprüfte Salons, Melde-Funktion.",
};

export default async function SicherheitPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const p = `/${locale}`;

  return (
    <main className="min-h-screen bg-white pb-24">
      {/* mockup-ok: max-w-2xl swapped for the shared prose-measure utility (68ch), punch-list
          long-form-prose sweep (globals.css:223-225, owner-approved law TASTE_LOG.md:187 2026-07-15). */}
      <div className="prose-measure mx-auto px-4 pt-8">
        <h1 className="font-display text-[30px] font-[700] leading-9 tracking-[-0.02em] text-s-ink mb-2">
          Sicherheit
        </h1>
        <p className="text-sm text-s-ink-2 mb-10">Wie wir Sie auf Solen schützen.</p>

        <div className="space-y-8">
          <section>
            <h2 className="font-display text-s-ink text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] mb-3 pb-2 border-b border-s-border">
              Sichere Zahlungen
            </h2>
            <p className="text-sm text-s-ink-2 leading-5">
              Alle Online-Zahlungen laufen über Stripe, einen PCI-DSS-zertifizierten
              Zahlungsdienstleister. Solen speichert keine Kartendaten.
            </p>
          </section>

          <section>
            <h2 className="font-display text-s-ink text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] mb-3 pb-2 border-b border-s-border">
              Geprüfte Salons
            </h2>
            <p className="text-sm text-s-ink-2 leading-5">
              Neue Salons werden vor der Freischaltung geprüft, bevor sie auf Solen
              buchbar sind.
            </p>
          </section>

          <section>
            <h2 className="font-display text-s-ink text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] mb-3 pb-2 border-b border-s-border">
              Etwas melden
            </h2>
            <p className="text-sm text-s-ink-2 leading-5">
              Unangemessene Inhalte, Profile oder Bewertungen können Sie jederzeit{" "}
              <Link href={`${p}/report`} className="text-s-accent">
                melden
              </Link>
              . Wir prüfen jede Meldung.
            </p>
          </section>

          <section>
            <h2 className="font-display text-s-ink text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] mb-3 pb-2 border-b border-s-border">
              Ihre Daten
            </h2>
            <p className="text-sm text-s-ink-2 leading-5">
              Wie wir mit Ihren Daten umgehen, steht in der{" "}
              <Link href={`${p}/privacy`} className="text-s-accent">
                Datenschutzerklärung
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
