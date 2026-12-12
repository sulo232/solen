// Booking notification email templates
// Used by confirm/cancel routes for customer + salon notification.

import { escapeHtml, type EmailLocale } from "@/lib/email";

interface BookingVars {
  service: string;
  salon: string;
  date: string;
  time?: string;
}

/** Salon cancels → email to customer with reason */
export function salonCancelledBooking(
  to: string,
  vars: BookingVars & { reason?: string },
  locale: EmailLocale = "de"
) {
  const subjects: Record<EmailLocale, string> = {
    de: `Leider wurde Ihr Termin bei ${vars.salon} abgesagt`,
    en: `Unfortunately your appointment at ${vars.salon} was cancelled`,
    fr: `Malheureusement votre rendez-vous chez ${vars.salon} a été annulé`,
    it: `Purtroppo il Suo appuntamento da ${vars.salon} è stato cancellato`,
  };
  const reasonLine: Record<EmailLocale, string> = vars.reason
    ? { de: `<p><strong>Grund:</strong> ${escapeHtml(vars.reason)}</p>`, en: `<p><strong>Reason:</strong> ${escapeHtml(vars.reason)}</p>`, fr: `<p><strong>Raison :</strong> ${escapeHtml(vars.reason)}</p>`, it: `<p><strong>Motivo:</strong> ${escapeHtml(vars.reason)}</p>` }
    : { de: "", en: "", fr: "", it: "" };
  const bodies: Record<EmailLocale, string> = {
    de: `<p>Hallo,</p><p>Leider wurde Ihr Termin für <strong>${escapeHtml(vars.service)}</strong> bei <strong>${escapeHtml(vars.salon)}</strong> am ${escapeHtml(vars.date)} abgesagt.</p>${reasonLine.de}<p>Sie können jederzeit einen neuen Termin buchen.</p><p><a href="https://solen.ch/de">Neuen Termin buchen →</a></p>`,
    en: `<p>Hello,</p><p>Unfortunately, your appointment for <strong>${escapeHtml(vars.service)}</strong> at <strong>${escapeHtml(vars.salon)}</strong> on ${escapeHtml(vars.date)} has been cancelled.</p>${reasonLine.en}<p>You can book a new appointment anytime.</p><p><a href="https://solen.ch/en">Book new appointment →</a></p>`,
    fr: `<p>Bonjour,</p><p>Votre rendez-vous pour <strong>${escapeHtml(vars.service)}</strong> chez <strong>${escapeHtml(vars.salon)}</strong> le ${escapeHtml(vars.date)} a été annulé.</p>${reasonLine.fr}<p><a href="https://solen.ch/fr">Prendre un nouveau rendez-vous →</a></p>`,
    it: `<p>Buongiorno,</p><p>Purtroppo il Suo appuntamento per <strong>${escapeHtml(vars.service)}</strong> da <strong>${escapeHtml(vars.salon)}</strong> il ${escapeHtml(vars.date)} è stato cancellato.</p>${reasonLine.it}<p><a href="https://solen.ch/it">Prenota un nuovo appuntamento →</a></p>`,
  };
  return { to, subject: subjects[locale], html: bodies[locale] };
}

/** Payment failed → email to customer */
export function paymentFailedNotification(
  to: string,
  vars: BookingVars,
  locale: EmailLocale = "de"
) {
  const subjects: Record<EmailLocale, string> = {
    de: `Zahlung fehlgeschlagen: Termin bei ${vars.salon} nicht bestätigt`,
    en: `Payment failed: Appointment at ${vars.salon} not confirmed`,
    fr: `Paiement échoué : rendez-vous chez ${vars.salon} non confirmé`,
    it: `Pagamento fallito: appuntamento da ${vars.salon} non confermato`,
  };
  const bodies: Record<EmailLocale, string> = {
    de: `<p>Hallo,</p><p>Leider konnte die Zahlung für Ihren Termin für <strong>${escapeHtml(vars.service)}</strong> bei <strong>${escapeHtml(vars.salon)}</strong> am ${escapeHtml(vars.date)} nicht verarbeitet werden.</p><p>Ihr Termin wurde daher nicht bestätigt. Bitte versuchen Sie es erneut oder wählen Sie eine andere Zahlungsmethode.</p><p><a href="https://solen.ch/de">Erneut buchen →</a></p>`,
    en: `<p>Hello,</p><p>Unfortunately, the payment for your appointment for <strong>${escapeHtml(vars.service)}</strong> at <strong>${escapeHtml(vars.salon)}</strong> on ${escapeHtml(vars.date)} could not be processed.</p><p>Your appointment was not confirmed. Please try again or choose a different payment method.</p><p><a href="https://solen.ch/en">Book again →</a></p>`,
    fr: `<p>Bonjour,</p><p>Le paiement pour votre rendez-vous pour <strong>${escapeHtml(vars.service)}</strong> chez <strong>${escapeHtml(vars.salon)}</strong> le ${escapeHtml(vars.date)} n'a pas pu être traité.</p><p>Votre rendez-vous n'a pas été confirmé. Veuillez réessayer.</p><p><a href="https://solen.ch/fr">Réserver à nouveau →</a></p>`,
    it: `<p>Buongiorno,</p><p>Purtroppo il pagamento per il Suo appuntamento per <strong>${escapeHtml(vars.service)}</strong> da <strong>${escapeHtml(vars.salon)}</strong> il ${escapeHtml(vars.date)} non è stato elaborato.</p><p>Il Suo appuntamento non è stato confermato. Riprovi o scelga un altro metodo di pagamento.</p><p><a href="https://solen.ch/it">Prenota di nuovo →</a></p>`,
  };
  return { to, subject: subjects[locale], html: bodies[locale] };
}

/**
 * Pre-charge sweep decline → email to customer. The booking is still confirmed;
 * only the early (5-day-out) attempt to charge the saved card failed. Must NOT
 * imply the appointment itself was cancelled or unconfirmed (see
 * paymentFailedNotification above, which IS true at booking time, but is a false
 * statement here).
 */
export function preChargeDeclinedNotification(
  to: string,
  vars: { salon: string; date: string },
  locale: EmailLocale = "de"
) {
  const subjects: Record<EmailLocale, string> = {
    de: `Zahlung fehlgeschlagen: ${vars.salon}`,
    en: `Payment failed: ${vars.salon}`,
    fr: `Paiement échoué: ${vars.salon}`,
    it: `Pagamento fallito: ${vars.salon}`,
  };
  const bodies: Record<EmailLocale, string> = {
    de: `<p>Die Vorab-Belastung für Ihren Termin am ${escapeHtml(vars.date)} konnte nicht durchgeführt werden. Ihr Termin bleibt bestätigt.</p><p>Bitte aktualisieren Sie Ihre Zahlungsmethode oder kontaktieren Sie den Salon.</p>`,
    en: `<p>The advance charge for your appointment on ${escapeHtml(vars.date)} could not be processed. Your appointment is still confirmed.</p><p>Please update your payment method or contact the salon.</p>`,
    fr: `<p>Le prélèvement anticipé pour votre rendez-vous du ${escapeHtml(vars.date)} n'a pas pu être effectué. Votre rendez-vous reste confirmé.</p><p>Veuillez mettre à jour votre moyen de paiement ou contacter le salon.</p>`,
    it: `<p>L'addebito anticipato per il Suo appuntamento del ${escapeHtml(vars.date)} non è andato a buon fine. Il Suo appuntamento resta confermato.</p><p>Aggiorni il Suo metodo di pagamento o contatti il salone.</p>`,
  };
  return { to, subject: subjects[locale], html: bodies[locale] };
}

/** Customer cancels → email to salon owner */
export function customerCancelledNotification(
  to: string,
  vars: BookingVars & { customerName: string },
  locale: EmailLocale = "de"
) {
  const subjects: Record<EmailLocale, string> = {
    de: `Stornierung: ${vars.customerName} hat abgesagt`,
    en: `Cancellation: ${vars.customerName} cancelled`,
    fr: `Annulation: ${vars.customerName} a annulé`,
    it: `Cancellazione: ${vars.customerName} ha cancellato`,
  };
  const bodies: Record<EmailLocale, string> = {
    de: `<p><strong>${escapeHtml(vars.customerName)}</strong> hat den Termin für <strong>${escapeHtml(vars.service)}</strong> am ${escapeHtml(vars.date)} bei <strong>${escapeHtml(vars.salon)}</strong> storniert.</p><p>Der Slot ist jetzt wieder frei.</p><p><a href="https://solen.ch/de/dashboard/bookings">Buchungen anzeigen →</a></p>`,
    en: `<p><strong>${escapeHtml(vars.customerName)}</strong> cancelled the appointment for <strong>${escapeHtml(vars.service)}</strong> on ${escapeHtml(vars.date)} at <strong>${escapeHtml(vars.salon)}</strong>.</p><p>The slot is now available again.</p><p><a href="https://solen.ch/en/dashboard/bookings">View bookings →</a></p>`,
    fr: `<p><strong>${escapeHtml(vars.customerName)}</strong> a annulé le rendez-vous pour <strong>${escapeHtml(vars.service)}</strong> le ${escapeHtml(vars.date)} chez <strong>${escapeHtml(vars.salon)}</strong>.</p><p>Le créneau est à nouveau disponible.</p><p><a href="https://solen.ch/fr/dashboard/bookings">Voir les réservations →</a></p>`,
    it: `<p><strong>${escapeHtml(vars.customerName)}</strong> ha cancellato l'appuntamento per <strong>${escapeHtml(vars.service)}</strong> il ${escapeHtml(vars.date)} da <strong>${escapeHtml(vars.salon)}</strong>.</p><p>Lo slot è di nuovo disponibile.</p><p><a href="https://solen.ch/it/dashboard/bookings">Vedi prenotazioni →</a></p>`,
  };
  return { to, subject: subjects[locale], html: bodies[locale] };
}
