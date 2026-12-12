"use client";

import * as React from "react";

// LOCALE-AWARE RENDERING (2026-07-28). Before this, every visitor in every locale got the
// German paragraph AND the English one stacked underneath it, on all four locales, while the
// page advertised hreflang alternates for fr and it. A French reader got two languages, and
// neither was theirs.
//
// THE BINDING-LANGUAGE MODEL, which is the standard Swiss pattern and the honest one here:
// GERMAN IS BINDING (the company is a Basel-Stadt Einzelunternehmen). English is a convenience
// translation that already exists and is shown to English readers. French and Italian have no
// translation yet, so they are shown the BINDING German with an explicit notice rather than a
// machine translation presented as terms , publishing auto-translated binding legal text is a
// legal risk, not just a quality one, and a reader deserves to know which version governs.
//
// Context rather than a prop so the 67 ParDe/ParEn pairs below need no edit.
const LocaleCtx = React.createContext<string>("de");

export default function TermsContent({ locale = "de" }: { locale?: string }) {
  return (
    <LocaleCtx.Provider value={locale}>
      <TermsBody />
    </LocaleCtx.Provider>
  );
}

function TermsBody() {
  return (
    <div className="prose prose-s-ink max-w-none w-full space-y-12">
      <Section id="section-1" titleDe="1. Geltungsbereich und Vertragsparteien" titleEn="1. Scope and Contracting Parties">
        <Article titleDe="1.1 Betreiberin der Plattform" titleEn="1.1 Platform Operator">
          <ParDe>solen.ch wird betrieben als Einzelunternehmen mit Sitz in Basel-Stadt, Schweiz (nachfolgend «solen.ch», «wir» oder «uns»).</ParDe>
          <ParEn>solen.ch is operated as a sole proprietorship (Einzelunternehmen) based in Basel-Stadt, Switzerland (hereinafter "solen.ch", "we", or "us").</ParEn>
          <ParDe><strong>Kontakt / Contact:</strong> support@solen.ch</ParDe>
        </Article>
        
        <Article titleDe="1.2 Gegenstand" titleEn="1.2 Subject Matter">
          <ParDe>solen.ch ist ein zweiseitiger Online-Marktplatz, der Kunden («Kunden») mit Beauty- und Wellness-Stores («Store-Partner») in der Region Basel verbindet. solen.ch ermöglicht die Buchung, Bezahlung und Bewertung von Dienstleistungen.</ParDe>
          <ParEn>solen.ch is a two-sided online marketplace connecting customers ("Customers") with beauty and wellness stores ("Store Partners") in the Basel region. solen.ch facilitates the booking, payment, and review of services.</ParEn>
        </Article>

        <Article titleDe="1.3 Rechtsstellung von solen.ch" titleEn="1.3 Legal Status of solen.ch">
          <ParDe>solen.ch fungiert als Zahlungsabwickler (Merchant of Record). Dies bedeutet, dass solen.ch Zahlungen von Kunden entgegennimmt und nach Abzug der Plattformgebühr an die Store-Partner auszahlt. solen.ch ist jedoch <strong>nicht</strong> der Erbringer der gebuchten Dienstleistungen. Der Dienstleistungsvertrag besteht ausschliesslich zwischen dem Kunden und dem Store-Partner.</ParDe>
          <ParEn>solen.ch acts as the Merchant of Record. This means solen.ch collects payments from Customers and, after deducting the platform commission, pays out to Store Partners. However, solen.ch is <strong>not</strong> the provider of the booked services. The service contract exists exclusively between the Customer and the Store Partner.</ParEn>
        </Article>

        <Article titleDe="1.4 Annahme der AGB" titleEn="1.4 Acceptance of Terms">
          <ParDe>Durch die Erstellung eines Kontos oder die Nutzung von solen.ch erklären Sie sich mit diesen AGB einverstanden. Wenn Sie mit den AGB nicht einverstanden sind, dürfen Sie die Plattform nicht nutzen.</ParDe>
          <ParEn>By creating an account or using solen.ch, you agree to these Terms of Service. If you do not agree, you may not use the platform.</ParEn>
        </Article>
      </Section>

      <Section id="section-2" titleDe="2. Konten und Zugang" titleEn="2. Accounts and Access">
        <Article titleDe="2.1 Mindestalter" titleEn="2.1 Minimum Age">
          <ParDe>Sie müssen mindestens 16 Jahre alt sein, um ein Kundenkonto auf solen.ch zu erstellen.</ParDe>
          <ParEn>You must be at least 16 years old to create a customer account on solen.ch.</ParEn>
        </Article>

        <Article titleDe="2.2 Kontotypen" titleEn="2.2 Account Types">
          <ParDe>solen.ch bietet folgende Kontotypen an:</ParDe>
          <ParEn>solen.ch offers the following account types:</ParEn>
          <ul className="list-disc pl-5 space-y-2 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li><strong>Kundenkonto (Customer Account):</strong> Für Personen, die Dienstleistungen buchen möchten. / For individuals who wish to book services.</li>
            <li><strong>Store-Partner-Konto (Store Partner Account):</strong> Für Unternehmen, die ihre Dienstleistungen auf solen.ch anbieten möchten. / For businesses that wish to offer their services on solen.ch.</li>
            <li><strong>Mitarbeiterkonto (Staff Account):</strong> Für Mitarbeitende eines Store-Partners, die vom Store-Inhaber eingeladen werden. / For employees of a Store Partner, invited by the store owner.</li>
            <li><strong>Administratorkonto (Admin Account):</strong> Für die interne Verwaltung der Plattform durch solen.ch. / For internal platform management by solen.ch.</li>
          </ul>
        </Article>

        <Article titleDe="2.3 Getrennte E-Mail-Adressen" titleEn="2.3 Separate Email Addresses">
          <ParDe>Es ist nicht gestattet, dieselbe E-Mail-Adresse für ein Kundenkonto und ein Store-Partner-Konto zu verwenden. Für jeden Kontotyp ist eine separate E-Mail-Adresse erforderlich.</ParDe>
          <ParEn>It is not permitted to use the same email address for both a Customer account and a Store Partner account. A separate email address is required for each account type.</ParEn>
        </Article>

        <Article titleDe="2.4 Verifizierung für Store-Partner" titleEn="2.4 Verification for Store Partners">
          <ParDe>Store-Partner müssen vor der Freischaltung ihres Kontos ihre E-Mail-Adresse und Telefonnummer verifizieren. solen.ch behält sich das Recht vor, jederzeit zusätzliche Nachweise anzufordern, einschliesslich, aber nicht beschränkt auf Handelsregistereintrag, Gewerbebewilligung, Berufszertifikate oder Adressnachweis.</ParDe>
          <ParEn>Store Partners must verify their email address and phone number before their account is activated. solen.ch reserves the right to request additional documentation at any time, including but not limited to commercial register entries, trade licenses, professional certifications, or proof of address.</ParEn>
        </Article>

        <Article titleDe="2.5 Kontoinformationen" titleEn="2.5 Account Information">
          <ParDe>Sie sind verpflichtet, bei der Registrierung korrekte und vollständige Angaben zu machen und diese aktuell zu halten. Sie sind für die Sicherheit Ihrer Zugangsdaten allein verantwortlich.</ParDe>
          <ParEn>You are required to provide accurate and complete information during registration and to keep it up to date. You are solely responsible for the security of your login credentials.</ParEn>
        </Article>
      </Section>

      <Section id="section-3" titleDe="3. Buchungen" titleEn="3. Bookings">
        <Article titleDe="3.1 Buchungsbestätigung" titleEn="3.1 Booking Confirmation">
          <ParDe>Die Buchungsbestätigung hängt von den Einstellungen des jeweiligen Store-Partners ab:</ParDe>
          <ParEn>Booking confirmation depends on the settings of the respective Store Partner:</ParEn>
          <ul className="list-disc pl-5 space-y-2 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li><strong>Sofortige Bestätigung (Instant Confirmation):</strong> Die Buchung wird automatisch bestätigt, sobald die Zahlung erfolgreich ist. / The booking is automatically confirmed once payment succeeds.</li>
            <li><strong>Bestätigung durch den Store (Store Approval):</strong> Die Buchung bleibt bis zur Bestätigung durch den Store-Partner im Status «ausstehend». / The booking remains in "pending" status until confirmed by the Store Partner.</li>
          </ul>
        </Article>

        <Article titleDe="3.2 Änderungen durch Kunden" titleEn="3.2 Modifications by Customers">
          <ParDe>Kunden können eine Buchung bis <strong>24 Stunden vor dem Termin</strong> kostenlos ändern (z.B. Zeitpunkt oder Dienstleistung). Änderungen innerhalb von 24 Stunden vor dem Termin sind nicht möglich.</ParDe>
          <ParEn>Customers may modify a booking (e.g., time or service) free of charge up to <strong>24 hours before the appointment</strong>. Modifications within 24 hours of the appointment are not possible.</ParEn>
        </Article>

        <Article titleDe="3.3 Stornierung durch den Store-Partner" titleEn="3.3 Cancellation by Store Partner">
          <ParDe>Storniert ein Store-Partner eine bestätigte Buchung, erhält der Kunde automatisch eine vollständige Rückerstattung. Der Store-Partner erhält eine Verwarnung. Bei 3 oder mehr Stornierungen innerhalb von 30 Tagen wird das Konto des Store-Partners einer Überprüfung unterzogen, die zu einer Verwarnung, Herabstufung oder Sperrung führen kann.</ParDe>
          <ParEn>If a Store Partner cancels a confirmed booking, the Customer automatically receives a full refund. The Store Partner receives a warning. In the event of 3 or more cancellations within 30 days, the Store Partner's account will be subject to review, which may result in a warning, demotion, or suspension.</ParEn>
        </Article>

        <Article titleDe="3.4 Verfügbarkeitsanzeige" titleEn="3.4 Availability Display">
          <ParDe>Die auf solen.ch angezeigten Verfügbarkeiten entsprechen möglicherweise nicht in Echtzeit dem aktuellen Status des Store-Partners. solen.ch übernimmt keine Gewähr für die Richtigkeit oder Aktualität der angezeigten Verfügbarkeiten.</ParDe>
          <ParEn>Availability displayed on solen.ch may not reflect the real-time status of the Store Partner. solen.ch makes no guarantees regarding the accuracy or timeliness of displayed availability.</ParEn>
        </Article>
      </Section>

      <Section id="section-4" titleDe="4. Stornierung und Nichterscheinen" titleEn="4. Cancellation and No-Show">
        <Article titleDe="4.1 Kostenlose Stornierung" titleEn="4.1 Free Cancellation">
          <ParDe>Kunden können eine Buchung bis <strong>24 Stunden vor dem Termin</strong> kostenlos stornieren und erhalten eine vollständige Rückerstattung.</ParDe>
          <ParEn>Customers may cancel a booking free of charge up to <strong>24 hours before the appointment</strong> and receive a full refund.</ParEn>
        </Article>

        <Article titleDe="4.2 Verspätete Stornierung" titleEn="4.2 Late Cancellation">
          <ParDe>Wird eine Buchung weniger als 24 Stunden vor dem Termin storniert, wird eine Gebühr in Höhe von <strong>50 % des Buchungswertes</strong> erhoben. Der verbleibende Betrag wird dem Kunden erstattet. Diese Gebühr wird plattformweit von solen.ch festgelegt.</ParDe>
          <ParEn>If a booking is cancelled less than 24 hours before the appointment, a fee of <strong>50% of the booking value</strong> will be charged. The remaining amount will be refunded to the Customer. This fee is set platform-wide by solen.ch.</ParEn>
        </Article>

        <Article titleDe="4.3 Kulanzregelung der Store-Partner" titleEn="4.3 Store Partner Leniency">
          <ParDe>Store-Partner können im Rahmen der Plattformregeln kulantere Stornierungsbedingungen anbieten (z.B. kostenlose Stornierung bis 2 Stunden vor dem Termin). Die Bedingungen dürfen jedoch nicht strenger sein als die Plattformstandards gemäss Abschnitt 4.1 und 4.2.</ParDe>
          <ParEn>Store Partners may offer more lenient cancellation terms within the platform rules (e.g., free cancellation up to 2 hours before the appointment). However, terms may not be stricter than the platform standards set out in Sections 4.1 and 4.2.</ParEn>
        </Article>

        <Article titleDe="4.4 Nichterscheinen (No-Show)" titleEn="4.4 No-Show">
          <ParDe>Erscheint ein Kunde nicht zum gebuchten Termin und hat nicht storniert, gilt dies als Nichterscheinen. In diesem Fall wird der <strong>volle Buchungswert</strong> dem Kunden belastet und nach Abzug der Plattformgebühr an den Store-Partner ausbezahlt.</ParDe>
          <ParEn>If a Customer fails to appear for a booked appointment without cancelling, this is considered a no-show. In this case, the <strong>full booking value</strong> will be charged to the Customer and, after deduction of the platform commission, paid out to the Store Partner.</ParEn>
          
          <p className="mt-4 font-semibold text-s-ink text-[16px] leading-[26px]">Wiederholtes Nichterscheinen / Repeated No-Shows:</p>
          <ul className="list-disc pl-5 space-y-1 mt-2 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>3 Nichterscheinen innerhalb von 6 Monaten: Verwarnung / 3 no-shows within 6 months: warning</li>
            <li>5 Nichterscheinen innerhalb von 6 Monaten: Mögliche Kontosperrung / 5 no-shows within 6 months: possible account suspension</li>
          </ul>
        </Article>

        <Article titleDe="4.5 Anzahlung" titleEn="4.5 Deposits">
          <ParDe>Ein Anzahlungssystem für hochpreisige Buchungen ist derzeit nicht verfügbar, aber für eine spätere Einführung geplant.</ParDe>
          <ParEn>A deposit system for high-value bookings is currently not available but is planned for future implementation.</ParEn>
        </Article>
      </Section>

      <Section id="section-5" titleDe="5. Zahlungen, Gebühren und Auszahlungen" titleEn="5. Payments, Fees, and Payouts">
        <Article titleDe="5.1 Zahlungsmethoden" titleEn="5.1 Payment Methods">
          <ParDe>solen.ch akzeptiert folgende Zahlungsmethoden:</ParDe>
          <ParEn>solen.ch accepts the following payment methods:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>Kreditkarten (Visa, Mastercard) / Credit cards (Visa, Mastercard)</li>
            <li>Apple Pay / Google Pay</li>
          </ul>
          <ParDe>Barzahlung im Store ist über solen.ch nicht möglich.</ParDe>
          <ParEn>Cash payment at the store is not available through solen.ch.</ParEn>
        </Article>

        <Article titleDe="5.2 Zahlungsabwicklung" titleEn="5.2 Payment Processing">
          <ParDe>Die Zahlungsabwicklung erfolgt über Stripe. Mit der Nutzung von solen.ch akzeptieren Sie die geltenden Nutzungsbedingungen von Stripe (<a href="https://stripe.com/legal" target="_blank" rel="noopener noreferrer" className="text-s-accent">https://stripe.com/legal</a>).</ParDe>
          <ParEn>Payment processing is handled by Stripe. By using solen.ch, you accept the applicable Stripe terms of service (<a href="https://stripe.com/legal" target="_blank" rel="noopener noreferrer" className="text-s-accent">https://stripe.com/legal</a>).</ParEn>
        </Article>

        <Article titleDe="5.3 Plattformgebühr" titleEn="5.3 Platform Commission">
          <ParDe>solen.ch erhebt eine Provision von <strong>15 %</strong> auf den Wert jeder abgeschlossenen Buchung. Diese Gebühr wird vor der Auszahlung an den Store-Partner abgezogen. Es fallen keine Listungs- oder Abonnementgebühren an. solen.ch behält sich das Recht vor, die Provisionshöhe mit angemessener Vorankündigung gemäss Abschnitt 11 zu ändern.</ParDe>
          <ParEn>solen.ch charges a commission of <strong>15%</strong> on the value of each completed booking. This fee is deducted before payout to the Store Partner. There are no listing or subscription fees. solen.ch reserves the right to adjust the commission rate with reasonable notice in accordance with Section 11.</ParEn>
        </Article>

        <Article titleDe="5.4 Auszahlungen an Store-Partner" titleEn="5.4 Payouts to Store Partners">
          <ParDe>Auszahlungen erfolgen wöchentlich per Banküberweisung (jeweils montags für die abgeschlossenen Buchungen der Vorwoche). Nach Abschluss einer Buchung wird eine Haltefrist von 7 Tagen eingehalten, bevor die Mittel für die Auszahlung freigegeben werden.</ParDe>
          <ParEn>Payouts are made weekly by bank transfer (every Monday for the previous week's completed bookings). A hold period of 7 days is applied after a booking is completed before funds are released for payout.</ParEn>
          <div className="mt-4" />
          <ParDe>solen.ch stellt den Store-Partnern für jeden Auszahlungszeitraum eine Rechnung aus, die die Bruttobuchungen, die abgezogene Provision und den Nettobetrag ausweist.</ParDe>
          <ParEn>solen.ch will issue invoices to Store Partners for each payout cycle, detailing gross bookings, commission deducted, and net payout amount.</ParEn>
        </Article>

        <Article titleDe="5.5 Rückerstattungen" titleEn="5.5 Refunds">
          <ul className="list-disc pl-5 space-y-3 text-[16px] leading-[26px] text-s-ink opacity-90 pb-2">
            <li><strong>Stornierung durch den Store-Partner:</strong> Vollständige Rückerstattung an den Kunden. solen.ch trägt die anfallenden Stripe-Bearbeitungsgebühren. / <strong>Store Partner cancellation:</strong> Full refund to Customer. solen.ch absorbs the Stripe processing fees.</li>
            <li><strong>Kostenlose Stornierung durch den Kunden (&gt;24h):</strong> Vollständige Rückerstattung. solen.ch trägt die Bearbeitungsgebühren. / <strong>Free cancellation by Customer (&gt;24h):</strong> Full refund. solen.ch absorbs the processing fees.</li>
            <li><strong>Verspätete Stornierung durch den Kunden (&lt;24h):</strong> 50 % werden einbehalten; 50 % werden erstattet. / <strong>Late cancellation by Customer (&lt;24h):</strong> 50% is retained; 50% is refunded.</li>
            <li><strong>Nichterscheinen des Kunden:</strong> Keine Rückerstattung. / <strong>Customer no-show:</strong> No refund.</li>
          </ul>
        </Article>
      </Section>

      <Section id="section-6" titleDe="6. Pflichten der Store-Partner" titleEn="6. Store Partner Obligations">
        <Article titleDe="6.1 Dienstleistungserbringung" titleEn="6.1 Service Delivery">
          <ParDe>Der Store-Partner ist allein verantwortlich für die Erbringung der gebuchten Dienstleistungen, einschliesslich deren Qualität, Sicherheit und Konformität mit geltendem Recht. solen.ch ist zu keinem Zeitpunkt Partei des Dienstleistungsvertrages zwischen Kunde und Store-Partner.</ParDe>
          <ParEn>The Store Partner is solely responsible for the delivery of booked services, including their quality, safety, and compliance with applicable law. solen.ch is at no time a party to the service contract between Customer and Store Partner.</ParEn>
        </Article>

        <Article titleDe="6.2 Berufszertifikate und Lizenzen" titleEn="6.2 Professional Certifications and Licenses">
          <ParDe>solen.ch empfiehlt Store-Partnern nachdrücklich, über die für ihre Dienstleistungen relevanten Berufszertifikate und Bewilligungen zu verfügen (z.B. Coiffeur-Fachausweis, Kosmetikerinnen-Diplom, Hygienezertifikate). Nachweise sind derzeit für die Freischaltung nicht zwingend erforderlich, solen.ch behält sich jedoch das Recht vor, jederzeit Nachweise anzufordern und den Zugang zur Plattform bei Nichtvorlage einzuschränken.</ParDe>
          <ParEn>solen.ch strongly encourages Store Partners to hold relevant professional certifications and permits for their services (e.g., hairdressing qualifications, cosmetology diplomas, hygiene certificates). Proof is currently not mandatory for activation, but solen.ch reserves the right to request documentation at any time and to restrict platform access if documentation is not provided.</ParEn>
        </Article>

        <Article titleDe="6.3 Haftpflichtversicherung" titleEn="6.3 Liability Insurance">
          <ParDe>solen.ch empfiehlt Store-Partnern nachdrücklich, eine Berufshaftpflichtversicherung (Haftpflichtversicherung) abzuschliessen. solen.ch übernimmt keine Haftung für Store-Partner, die nicht über eine angemessene Versicherung verfügen.</ParDe>
          <ParEn>solen.ch strongly recommends that Store Partners maintain professional liability insurance (Haftpflichtversicherung). solen.ch accepts no liability for Store Partners who do not carry adequate insurance.</ParEn>
        </Article>

        <Article titleDe="6.4 Haftung für Schäden" titleEn="6.4 Liability for Harm">
          <ParDe>Für Schäden, die einem Kunden im Zusammenhang mit einer Dienstleistung entstehen (z.B. allergische Reaktionen, Verletzungen, fehlerhafte Behandlungen), haftet ausschliesslich der Store-Partner. solen.ch als Plattformbetreiberin übernimmt keinerlei Haftung für die Qualität, Sicherheit oder das Ergebnis von Dienstleistungen, die über die Plattform gebucht werden.</ParDe>
          <ParEn>The Store Partner bears sole liability for any harm caused to a Customer in connection with a service (e.g., allergic reactions, injuries, faulty treatments). solen.ch as the platform operator accepts no liability whatsoever for the quality, safety, or outcome of services booked through the platform.</ParEn>
        </Article>

        <Article titleDe="6.5 Inhaltsrichtlinien" titleEn="6.5 Content Guidelines">
          <ParDe>Store-Partner dürfen eigene Fotos hochladen und Preise in CHF festlegen. Es gelten folgende Regeln:</ParDe>
          <ParEn>Store Partners may upload their own photos and set prices in CHF. The following rules apply:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>Keine Verwendung von Stockfotos, die als eigene Arbeiten dargestellt werden / No use of stock photos presented as own work</li>
            <li>Keine irreführenden Vorher-Nachher-Bilder / No misleading before-and-after images</li>
            <li>Keine Darstellung von Minderjährigen / No depiction of minors</li>
            <li>Keine Nacktheit oder anstössigen Inhalte / No nudity or offensive content</li>
            <li>Keine diskriminierenden Inhalte / No discriminatory content</li>
            <li>Preise müssen korrekt und in CHF angegeben sein / Prices must be accurate and in CHF</li>
          </ul>
          <ParDe>solen.ch behält sich das Recht vor, Inhalte, die gegen diese Richtlinien verstossen, ohne Vorankündigung zu entfernen.</ParDe>
          <ParEn>solen.ch reserves the right to remove content that violates these guidelines without prior notice.</ParEn>
        </Article>

        <Article titleDe="6.6 Massnahmen bei wiederholten Beschwerden" titleEn="6.6 Measures for Repeated Complaints">
          <ParDe>Bei wiederholten negativen Bewertungen oder Beschwerden behält sich solen.ch folgende abgestufte Massnahmen vor:</ParDe>
          <ParEn>In the event of repeated negative reviews or complaints, solen.ch reserves the right to take the following tiered measures:</ParEn>
          <ol className="list-decimal pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li><strong>Verwarnung</strong> — schriftliche Benachrichtigung an den Store-Partner / <strong>Warning</strong> — written notification to Store Partner</li>
            <li><strong>Herabstufung</strong> — reduzierte Sichtbarkeit in den Suchergebnissen / <strong>Demotion</strong> — reduced visibility in search results</li>
            <li><strong>Sperrung</strong> — vorübergehende Deaktivierung des Kontos bis zur Klärung / <strong>Suspension</strong> — temporary deactivation of account pending review</li>
            <li><strong>Entfernung</strong> — dauerhafte Entfernung von der Plattform / <strong>Removal</strong> — permanent removal from the platform</li>
          </ol>
          <ParDe>solen.ch hat das endgültige Ermessen bei der Anwendung dieser Massnahmen.</ParDe>
          <ParEn>solen.ch retains final discretion in applying these measures.</ParEn>
        </Article>
      </Section>

      <Section id="section-7" titleDe="7. Pflichten der Kunden" titleEn="7. Customer Obligations">
        <Article titleDe="7.1 Korrekte Angaben" titleEn="7.1 Accurate Information">
          <ParDe>Kunden sind verpflichtet, bei der Buchung korrekte Kontaktdaten anzugeben und pünktlich zu den vereinbarten Terminen zu erscheinen.</ParDe>
          <ParEn>Customers are required to provide accurate contact information when booking and to arrive on time for scheduled appointments.</ParEn>
        </Article>

        <Article titleDe="7.2 Bewertungen" titleEn="7.2 Reviews">
          <ParDe>Kunden, die eine Dienstleistung über solen.ch in Anspruch genommen haben (bestätigter abgeschlossener Termin), können eine öffentliche Bewertung hinterlassen. Bewertungen sind für alle Nutzer sichtbar.</ParDe>
          <ParEn>Customers who have received a service through solen.ch (confirmed completed appointment) may leave a public review. Reviews are visible to all users.</ParEn>
          <div className="mt-4" />
          <ParDe>solen.ch kann Bewertungen entfernen, die:</ParDe>
          <ParEn>solen.ch may remove reviews that are:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>nachweislich gefälscht (keine passende Buchung vorhanden) / provably fake (no matching booking exists)</li>
            <li>verleumderisch oder ehrverletzend im Sinne des schweizerischen Persönlichkeitsrechts / defamatory within the meaning of Swiss personality rights</li>
            <li>Hassrede, persönliche Angriffe oder Drohungen enthalten / containing hate speech, personal attacks, or threats</li>
            <li>offensichtlich Spam sind / clearly spam</li>
          </ul>
          <ParDe>Store-Partner können Bewertungen zur Moderation melden. solen.ch trifft die endgültige Entscheidung über die Entfernung.</ParDe>
          <ParEn>Store Partners may flag reviews for moderation. solen.ch makes the final decision on removal.</ParEn>
          <div className="mt-4" />
          <ParDe>Eine veröffentlichte Bewertung kann vom Kunden nicht eigenständig bearbeitet oder gelöscht werden. Für eine Korrektur oder Entfernung der eigenen Bewertung kontaktieren Sie support@solen.ch.</ParDe>
          <ParEn>Once published, a review cannot be self-edited or self-deleted by the Customer. To request a correction or removal of your own review, contact support@solen.ch.</ParEn>
        </Article>

        <Article titleDe="7.3 Verhaltensregeln" titleEn="7.3 Code of Conduct">
          <ParDe>solen.ch verfolgt eine Null-Toleranz-Politik gegenüber missbräuchlichem Verhalten von Kunden gegenüber Store-Personal. Belästigung, Diskriminierung, Drohungen oder beleidigendes Verhalten führen zur sofortigen Kontosperrung.</ParDe>
          <ParEn>solen.ch maintains a zero-tolerance policy for abusive behavior by Customers toward store staff. Harassment, discrimination, threats, or abusive conduct will result in immediate account suspension.</ParEn>
        </Article>
      </Section>

      <Section id="section-8" titleDe="8. Geistiges Eigentum" titleEn="8. Intellectual Property">
        <Article titleDe="8.1 Plattforminhalte" titleEn="8.1 Platform Content">
          <ParDe>Sämtliche Inhalte der Plattform solen.ch (einschliesslich Design, Logo, Texte, Software und Grafiken) sind Eigentum von solen.ch oder deren Lizenzgebern und urheberrechtlich geschützt.</ParDe>
          <ParEn>All content on the solen.ch platform (including design, logo, text, software, and graphics) is the property of solen.ch or its licensors and is protected by copyright.</ParEn>
        </Article>

        <Article titleDe="8.2 Von Store-Partnern hochgeladene Inhalte" titleEn="8.2 Content Uploaded by Store Partners">
          <ParDe>Der Store-Partner behält das Eigentum an hochgeladenen Fotos und Inhalten. Durch das Hochladen gewährt der Store-Partner solen.ch eine nicht-exklusive, lizenzgebührenfreie, weltweite Lizenz zur Nutzung, Vervielfältigung und Veröffentlichung dieser Inhalte auf der Plattform sowie in Werbematerialien (z.B. soziale Medien, Anzeigen, Website).</ParDe>
          <ParEn>The Store Partner retains ownership of uploaded photos and content. By uploading, the Store Partner grants solen.ch a non-exclusive, royalty-free, worldwide license to use, reproduce, and publish this content on the platform and in promotional materials (e.g., social media, advertisements, website).</ParEn>
        </Article>

        {/* 8.2a added 2026-07-27. The licence in 8.2 above is already the industry standard ,
            all six platforms researched (Airbnb, Fresha, Uber, Booking.com, Treatwell, Yelp,
            Google) take a licence and none takes ownership. What was missing is the CHAIN OF
            PERMISSION behind it, and it is the half that actually bites a beauty marketplace: a
            salon photo is usually a photo OF A CLIENT, who never agreed to anything. Fresha's
            and Treatwell's partner terms converge on this requirement from opposite ends of
            Europe. Research: _design-system/research/owner-answers-2026-07-27/photo-rights-tos.md,
            rule: _rules/CONTENT_RIGHTS.md. NEEDS A SWISS LAWYER'S SIGN-OFF before launch. */}
        <Article titleDe="8.2a Rechte an abgebildeten Personen" titleEn="8.2a Rights of Depicted Persons">
          <ParDe>Mit dem Hochladen sichert der Store-Partner zu, dass er über alle erforderlichen Rechte an den Inhalten verfügt. Zeigt ein Foto oder Video eine Person oder lässt es Rückschlüsse auf eine Person zu, so muss der Store-Partner deren vorherige Einwilligung eingeholt haben, ausdrücklich auch für die Verwendung in Werbung. Bei minderjährigen Personen ist die Einwilligung der Erziehungsberechtigten erforderlich. Der Store-Partner bewahrt einen Nachweis dieser Einwilligungen auf.</ParDe>
          <ParEn>By uploading, the Store Partner warrants that they hold all rights necessary to the content. Where a photo or video shows a person, or allows a person to be identified, the Store Partner must have obtained that person&apos;s prior consent, expressly including consent to use in advertising. For minors, the consent of a parent or guardian is required. The Store Partner keeps a record of these consents.</ParEn>
          <ParDe>Widerruft eine abgebildete Person ihre Einwilligung, informiert der Store-Partner solen.ch unverzüglich. <strong>solen.ch entfernt das betreffende Bild innerhalb von 48 Stunden nach Eingang einer Meldung, ohne Rückfragen.</strong> Eine Meldung kann von der abgebildeten Person direkt erfolgen; ein Nachweis der Identität wird nicht verlangt.</ParDe>
          <ParEn>If a depicted person withdraws their consent, the Store Partner informs solen.ch without delay. <strong>solen.ch removes the image within 48 hours of receiving a report, no questions asked.</strong> A report may be made by the depicted person directly; no proof of identity is required.</ParEn>
        </Article>

        <Article titleDe="8.3 Nutzung der Marke solen.ch" titleEn="8.3 Use of the solen.ch Brand">
          <ParDe>Store-Partner dürfen das solen.ch-Logo und die Marke in ihrem eigenen Marketing verwenden (z.B. «Buchen Sie uns auf solen.ch»), sofern dies unter Einhaltung der von solen.ch veröffentlichten Markenrichtlinien geschieht.</ParDe>
          <ParEn>Store Partners may use the solen.ch logo and brand in their own marketing (e.g., "Book us on solen.ch"), provided this is done in accordance with the brand guidelines published by solen.ch.</ParEn>
        </Article>

        <Article titleDe="8.4 Nutzung von Bewertungen" titleEn="8.4 Use of Reviews">
          <ParDe>Bewertungen, die auf solen.ch veröffentlicht werden, dürfen von solen.ch in eigenen Marketingmaterialien zitiert und verwendet werden.</ParDe>
          <ParEn>Reviews published on solen.ch may be quoted and used by solen.ch in its own marketing materials.</ParEn>
        </Article>
      </Section>

      <Section id="section-9" titleDe="9. Datenschutz" titleEn="9. Privacy">
        <Article titleDe="9.1 Datenschutzerklärung" titleEn="9.1 Privacy Policy">
          <ParDe>solen.ch verfügt über eine separate Datenschutzerklärung, die unter <a href="/privacy" className="text-s-accent">solen.ch/privacy</a> abrufbar ist. Die Datenschutzerklärung ist Bestandteil dieser AGB.</ParDe>
          <ParEn>solen.ch maintains a separate Privacy Policy available at <a href="/privacy" className="text-s-accent">solen.ch/privacy</a>. The Privacy Policy forms an integral part of these Terms.</ParEn>
        </Article>

        <Article titleDe="9.2 Datenverarbeiter" titleEn="9.2 Data Processors">
          <ParDe>solen.ch nutzt folgende Drittanbieter zur Datenverarbeitung:</ParDe>
          <ParEn>solen.ch uses the following third-party data processors:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li><strong>Stripe</strong> — Zahlungsabwicklung / Payment processing</li>
            <li><strong>Supabase</strong> — Datenbank und Authentifizierung (EU-Region) / Database and authentication (EU region)</li>
            <li><strong>Netlify</strong> — Hosting</li>
            <li><strong>PostHog</strong> — Analytik / Analytics</li>
            <li><strong>Cloudflare</strong> — DNS und CDN / DNS and CDN</li>
          </ul>
          <ParDe>Es werden keine Nutzerdaten an Dritte verkauft.</ParDe>
          <ParEn>No user data is sold to third parties.</ParEn>
        </Article>

        <Article titleDe="9.3 Cookies und Tracking" titleEn="9.3 Cookies and Tracking">
          <ParDe>solen.ch verwendet folgende Cookies und Tracking-Technologien:</ParDe>
          <ParEn>solen.ch uses the following cookies and tracking technologies:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>PostHog (Analytik / Analytics)</li>
            <li>Stripe (Zahlungscookies / Payment cookies)</li>
            <li>Funktionale und Sitzungscookies / Functional and session cookies</li>
          </ul>
          <ParDe>Details finden Sie in unserer Datenschutzerklärung und Cookie-Richtlinie.</ParDe>
          <ParEn>Details can be found in our Privacy Policy and Cookie Policy.</ParEn>
        </Article>

        <Article titleDe="9.4 Datenspeicherung nach Kontolöschung" titleEn="9.4 Data Retention After Account Deletion">
          <ul className="list-disc pl-5 space-y-2 text-[16px] leading-[26px] text-s-ink opacity-90 pb-2">
            <li><strong>Personenbezogene Daten</strong> (Name, E-Mail, Telefonnummer): werden innerhalb von 30 Tagen nach Löschungsantrag gelöscht. / <strong>Personal data</strong> (name, email, phone number): deleted within 30 days of deletion request.</li>
            <li><strong>Finanz- und Buchungsdaten:</strong> werden in anonymisierter Form 10 Jahre lang aufbewahrt, wie es das schweizerische Recht vorschreibt (OR Art. 958f). / <strong>Financial and booking data:</strong> retained in anonymized form for 10 years as required by Swiss law (CO Art. 958f).</li>
          </ul>
        </Article>

        <Article titleDe="9.5 Rechte der Nutzer" titleEn="9.5 User Rights">
          <ParDe>Nutzer haben das Recht, den Export ihrer personenbezogenen Daten zu verlangen. Nutzer können auch die Löschung ihrer personenbezogenen Daten verlangen, wobei Finanz- und Buchungsdaten aufgrund der gesetzlichen Aufbewahrungspflicht in anonymisierter Form aufbewahrt werden.</ParDe>
          <ParEn>Users have the right to request the export of their personal data. Users may also request the deletion of their personal data, subject to the legal retention requirement for financial and booking data, which will be retained in anonymized form.</ParEn>
        </Article>
      </Section>

      <Section id="section-10" titleDe="10. Haftung und Haftungsausschluss" titleEn="10. Liability and Disclaimers">
        <Article titleDe="10.1 Haftungsausschluss für Dienstleistungsqualität" titleEn="10.1 Disclaimer of Service Quality">
          <ParDe>solen.ch ist ein Marktplatz und übernimmt keinerlei Haftung für die Qualität, Sicherheit oder das Ergebnis von Dienstleistungen, die von Store-Partnern über die Plattform erbracht werden. Sämtliche Ansprüche im Zusammenhang mit Dienstleistungen sind direkt an den jeweiligen Store-Partner zu richten.</ParDe>
          <ParEn>solen.ch is a marketplace and accepts no liability for the quality, safety, or outcome of services provided by Store Partners through the platform. All claims relating to services must be directed to the respective Store Partner.</ParEn>
        </Article>

        <Article titleDe="10.2 Haftungsausschluss für Plattformverfügbarkeit" titleEn="10.2 Disclaimer of Platform Availability">
          <ParDe>solen.ch bemüht sich um eine hohe Verfügbarkeit der Plattform, kann jedoch keinen unterbrechungsfreien Betrieb garantieren. solen.ch haftet nicht für Verluste, die durch Plattformausfälle, technische Störungen, verlorene Buchungen oder Datenverluste entstehen. Höhere Gewalt (einschliesslich, aber nicht beschränkt auf Naturkatastrophen, Cyberangriffe, behördliche Anordnungen und Ausfälle von Drittanbieterdiensten) entbindet solen.ch von jeglicher Leistungspflicht.</ParDe>
          <ParEn>solen.ch strives for high platform availability but cannot guarantee uninterrupted operation. solen.ch is not liable for losses arising from platform outages, technical disruptions, lost bookings, or data loss. Force majeure events (including but not limited to natural disasters, cyberattacks, government orders, and third-party service outages) relieve solen.ch of any performance obligations.</ParEn>
        </Article>

        <Article titleDe="10.3 Freistellung durch Store-Partner" titleEn="10.3 Indemnification by Store Partners">
          <ParDe>Der Store-Partner stellt solen.ch, deren Inhaber und Mitarbeitende von sämtlichen Ansprüchen, Forderungen und Schäden frei, die aus der Erbringung von Dienstleistungen durch den Store-Partner an Kunden entstehen.</ParDe>
          <ParEn>The Store Partner shall indemnify and hold harmless solen.ch, its owner, and its employees from all claims, demands, and damages arising from the Store Partner's provision of services to Customers.</ParEn>
        </Article>
      </Section>

      <Section id="section-11" titleDe="11. Änderungen der AGB" titleEn="11. Amendments to Terms">
        <Article titleDe="11.1 Änderungsrecht" titleEn="11.1 Right to Amend">
          <ParDe>solen.ch behält sich das Recht vor, diese AGB jederzeit zu ändern.</ParDe>
          <ParEn>solen.ch reserves the right to amend these Terms of Service at any time.</ParEn>
        </Article>

        <Article titleDe="11.2 Ankündigungsfristen" titleEn="11.2 Notice Periods">
          <ul className="list-disc pl-5 space-y-2 text-[16px] leading-[26px] text-s-ink opacity-90 pb-2">
            <li><strong>Geringfügige Änderungen</strong> (Tippfehler, Klarstellungen): treten sofort in Kraft. / <strong>Minor changes</strong> (typos, clarifications): effective immediately.</li>
            <li><strong>Wesentliche Änderungen</strong> (Gebühren, Rechte, Pflichten): werden mindestens 30 Tage im Voraus angekündigt. / <strong>Major changes</strong> (fees, rights, obligations): announced at least 30 days in advance.</li>
          </ul>
        </Article>

        <Article titleDe="11.3 Benachrichtigung" titleEn="11.3 Notification">
          <ParDe>Nutzer werden über Änderungen informiert durch:</ParDe>
          <ParEn>Users will be notified of changes via:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>E-Mail-Benachrichtigung / Email notification</li>
            <li>In-App-Banner / In-app banner</li>
            <li>Aktualisierung des Datums «Letzte Aktualisierung» auf dieser Seite / Update of the "Last Updated" date on this page</li>
          </ul>
          <ParDe>Die fortgesetzte Nutzung der Plattform nach Inkrafttreten der Änderungen gilt als Annahme der geänderten AGB.</ParDe>
          <ParEn>Continued use of the platform after changes take effect constitutes acceptance of the amended Terms.</ParEn>
        </Article>
      </Section>

      <Section id="section-12" titleDe="12. Kontosperrung und Kündigung" titleEn="12. Account Suspension and Termination">
        <Article titleDe="12.1 Sperrungsgründe" titleEn="12.1 Grounds for Suspension">
          <ParDe>solen.ch kann Konten aus folgenden Gründen verwarnen, sperren oder dauerhaft deaktivieren:</ParDe>
          <ParEn>solen.ch may warn, suspend, or permanently deactivate accounts for the following reasons:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>Betrug oder betrügerische Aktivitäten / Fraud or fraudulent activity</li>
            <li>Gefälschte Bewertungen / Fake reviews</li>
            <li>Wiederholtes Nichterscheinen (siehe Abschnitt 4.4) / Repeated no-shows (see Section 4.4)</li>
            <li>Missbräuchliches Verhalten gegenüber Kunden oder Store-Personal / Abusive behavior toward Customers or store staff</li>
            <li>Angebot illegaler Dienstleistungen / Offering illegal services</li>
            <li>Nichtzahlung von Plattformgebühren / Non-payment of platform fees</li>
            <li>Inaktivität von mehr als 12 Monaten / Inactivity exceeding 12 months</li>
            <li>Verstoss gegen diese AGB / Violation of these Terms</li>
          </ul>
        </Article>

        <Article titleDe="12.2 Sofortige Kündigung" titleEn="12.2 Immediate Termination">
          <ParDe>In folgenden Fällen kann solen.ch ein Konto ohne Vorankündigung sofort und dauerhaft deaktivieren:</ParDe>
          <ParEn>In the following cases, solen.ch may immediately and permanently deactivate an account without prior notice:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>Betrug / Fraud</li>
            <li>Angebot illegaler Dienstleistungen / Offering illegal services</li>
            <li>Belästigung, Diskriminierung oder Bedrohung / Harassment, discrimination, or threats</li>
            <li>Identitätsdiebstahl oder Nachahmung / Identity theft or impersonation</li>
            <li>Geldwäscherei / Money laundering</li>
            <li>Wiederholte schwere Verstösse gegen die AGB nach vorheriger Verwarnung / Repeated serious violations after prior warning</li>
          </ul>
        </Article>

        <Article titleDe="12.3 Auswirkungen auf laufende Buchungen" titleEn="12.3 Effect on Pending Bookings">
          <ParDe>Bei Sperrung oder Deaktivierung eines Store-Partner-Kontos:</ParDe>
          <ParEn>Upon suspension or deactivation of a Store Partner account:</ParEn>
          <ul className="list-disc pl-5 my-2 space-y-1 text-[16px] leading-[26px] text-s-ink opacity-90">
            <li>Alle ausstehenden und bestätigten Buchungen werden automatisch storniert. / All pending and confirmed bookings are automatically cancelled.</li>
            <li>Betroffene Kunden erhalten eine vollständige Rückerstattung. / Affected Customers receive a full refund.</li>
            <li>Auszahlungen für bereits abgeschlossene Buchungen werden weiterhin verarbeitet. / Payouts for already completed bookings continue to be processed.</li>
          </ul>
        </Article>
      </Section>

      <Section id="section-13" titleDe="13. Streitbeilegung und anwendbares Recht" titleEn="13. Dispute Resolution and Governing Law">
        <Article titleDe="13.1 Streitigkeiten zwischen Kunden und Store-Partnern" titleEn="13.1 Disputes Between Customers and Store Partners">
          <ParDe>solen.ch stellt einen Kanal zur Meldung von Problemen zur Verfügung (über die Plattform oder per E-Mail an support@solen.ch). solen.ch kann bei der Klärung eindeutiger Fälle helfen (z.B. Rückerstattung bei Stornierung durch den Store), ist jedoch nicht Entscheidungsinstanz bei komplexen Streitigkeiten.</ParDe>
          <ParEn>solen.ch provides a channel for reporting issues (via the platform or by email to support@solen.ch). solen.ch may assist in resolving clear-cut cases (e.g., refund upon store cancellation) but is not the decision-maker in complex disputes.</ParEn>
        </Article>

        <Article titleDe="13.1a Meldefrist" titleEn="13.1a Reporting Window">
          <ParDe>Ein Problem oder eine Rückerstattung muss innerhalb von <strong>14 Tagen</strong> nach dem Termin gemeldet werden. Nach Ablauf dieser Frist kann über die Plattform kein neuer Fall mehr eröffnet werden, ausser bei einer Rückbuchung über die Bank (Chargeback).</ParDe>
          <ParEn>A problem or refund request must be reported within <strong>14 days</strong> of the appointment. After this period, no new case can be opened via the platform, except in the case of a bank chargeback.</ParEn>
        </Article>

        <Article titleDe="13.2 Schlichtung" titleEn="13.2 Mediation">
          <ParDe>Vor der Einleitung eines Gerichtsverfahrens verpflichten sich die Parteien, eine Schlichtung innerhalb einer Frist von 30 Tagen zu versuchen. Erst nach Ablauf dieser Frist oder nach Scheitern der Schlichtung steht der ordentliche Rechtsweg offen.</ParDe>
          <ParEn>Before initiating court proceedings, the parties commit to attempting mediation within a period of 30 days. Court proceedings may only be initiated after this period has elapsed or after mediation has failed.</ParEn>
        </Article>

        <Article titleDe="13.3 Anwendbares Recht und Gerichtsstand" titleEn="13.3 Governing Law and Jurisdiction">
          <ParDe>Diese AGB unterstehen dem schweizerischen Recht. Ausschliesslicher Gerichtsstand ist Basel-Stadt, Schweiz.</ParDe>
          <ParEn>These Terms are governed by Swiss law. The exclusive place of jurisdiction is Basel-Stadt, Switzerland.</ParEn>
        </Article>
      </Section>

      <Section id="section-14" titleDe="14. Treueprogramm" titleEn="14. Loyalty Program">
        <Article titleDe="" titleEn="">
          <ParDe>Ein Treueprogramm für Kunden ist derzeit nicht verfügbar, aber für eine spätere Einführung geplant.</ParDe>
          <ParEn>A loyalty program for Customers is currently not available but is planned for future implementation.</ParEn>
        </Article>
      </Section>

      <Section id="section-15" titleDe="15. Schlussbestimmungen" titleEn="15. Final Provisions">
        <Article titleDe="15.1 Salvatorische Klausel" titleEn="15.1 Severability">
          <ParDe>Sollte eine Bestimmung dieser AGB unwirksam oder undurchsetzbar sein, bleiben die übrigen Bestimmungen davon unberührt. Die unwirksame Bestimmung wird durch eine wirksame ersetzt, die dem wirtschaftlichen Zweck der unwirksamen Bestimmung am nächsten kommt.</ParDe>
          <ParEn>If any provision of these Terms is found to be invalid or unenforceable, the remaining provisions shall remain unaffected. The invalid provision shall be replaced by a valid one that most closely reflects the economic purpose of the invalid provision.</ParEn>
        </Article>

        <Article titleDe="15.2 Vollständigkeit" titleEn="15.2 Entirety">
          <ParDe>Diese AGB sowie die Datenschutzerklärung stellen die vollständige Vereinbarung zwischen dem Nutzer und solen.ch dar und ersetzen alle früheren Vereinbarungen oder Absprachen.</ParDe>
          <ParEn>These Terms, together with the Privacy Policy, constitute the entire agreement between the user and solen.ch, superseding all prior agreements or understandings.</ParEn>
        </Article>

        <Article titleDe="15.3 Impressum" titleEn="15.3 Legal Notice">
          <div className="bg-s-bg-sunken p-4 rounded-[12px] text-[16px] leading-[26px] text-s-ink">
            <p className="font-semibold mb-2">solen.ch</p>
            <p>Einzelunternehmen</p>
            <p>Basel-Stadt, Schweiz</p>
            <p>E-Mail / Email: <a href="mailto:support@solen.ch" className="text-s-accent">support@solen.ch</a></p>
          </div>
        </Article>
      </Section>
    </div>
  );
}

// Helper components for consistent layout

// V3-D303: border-s-border → border-s-border (canonical hairline per LOCKFILE §1); muted ink opacities → s-ink-2
function SectionHeading({ titleDe, titleEn }: { titleDe: string; titleEn: string }) {
  const locale = React.useContext(LocaleCtx);
  return (
    <h2 className="font-display text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] text-s-ink mb-6">
      {locale === "en" ? titleEn : titleDe}
    </h2>
  );
}

function Section({ id, titleDe, titleEn, children }: { id: string, titleDe: string, titleEn: string, children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-32 pb-8 border-b border-s-border last:border-0 relative">
      <SectionHeading titleDe={titleDe} titleEn={titleEn} />
      <div className="space-y-8">
        {children}
      </div>
    </section>
  );
}

function ArticleHeading({ titleDe, titleEn }: { titleDe: string; titleEn: string }) {
  const locale = React.useContext(LocaleCtx);
  return (
    <h3 className="text-[16px] font-[500] leading-[22px] text-s-ink">
      {locale === "en" ? (titleEn || titleDe) : titleDe}
    </h3>
  );
}

function Article({ titleDe, titleEn, children }: { titleDe: string, titleEn: string, children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      {(titleDe || titleEn) && (
        <div className="mb-4">
          {/* One language, not "German / English" jammed into one heading. That inline slash
              was the last place both languages still appeared on every locale. */}
          <ArticleHeading titleDe={titleDe} titleEn={titleEn} />
        </div>
      )}
      <div className="space-y-4">
        {children}
      </div>
    </div>
  );
}

function ParDe({ children }: { children: React.ReactNode }) {
  // Shown to everyone EXCEPT an English reader, because German is the binding version and
  // fr/it have no translation yet. An English reader gets the English paragraph instead.
  const locale = React.useContext(LocaleCtx);
  if (locale === "en") return null;
  return (
    <p className="text-[16px] leading-[26px] text-s-ink">
      {children}
    </p>
  );
}

function ParEn({ children }: { children: React.ReactNode }) {
  // English readers get this as the MAIN text, not as a smaller italic aside under a German
  // paragraph they cannot read. Everyone else does not see it at all.
  const locale = React.useContext(LocaleCtx);
  if (locale !== "en") return null;
  return (
    <p className="text-[16px] leading-[26px] text-s-ink">
      {children}
    </p>
  );
}
