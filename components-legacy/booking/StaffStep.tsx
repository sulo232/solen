'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { motion, useReducedMotion } from 'motion/react'; // mockup-ok: applying owner-approved Direction B (/dev/stylist-directions) + ENTER RECIPE
import { ShoppingCart, Users, Check, Star } from 'lucide-react';
import { useBooking } from '@/lib/booking-context';
import { formatCurrency } from '@/lib/format-currency';
import { Avatar, useStaggerVariants, butterPress, GLIDE_EASE } from '@/app/[locale]/_components/primitives';
import StaffProfileSheet from './StaffProfileSheet';
import type { StaffMember } from '@/lib/types';

interface StaffService {
  staff_member_id: string;
  service_id: string;
}

/**
 * StaffStep, Direction B "rich tap-rows" (owner-picked 2026-07-09 from the three
 * directions at /dev/stylist-directions/page.tsx). Full-width rows, avatar left,
 * name + one specialty + rating-with-count, whole row is the tap target, "Egal"
 * pinned first. Replaces the mockup-20 Fresha-bones card (2026-06-11) per the
 * owner's live-flow walkthrough, which reported four defects, all fixed here:
 *
 *   B4. Selected indicator is ONE quiet static check (no spring/pop animation),
 *       so re-rendering an already-selected row never re-announces itself.
 *   B5. Selected row = bg-s-bg-sunken + text-s-ink + semibold + the check.
 *       The old focus-ring-style border treatment is gone; the row
 *       background is never an ink/black fill.
 *   B6. `selectedStaffId` already defaults to 'any' in lib/booking-context.tsx
 *       (initialFormData), so "Egal" is pre-selected on mount with no extra
 *       code here. The separate "Auswählen" pick button (a static label that
 *       never changed) is gone too: the whole row taps, and the check IS the
 *       state, so there is no leftover label to keep in sync.
 *   B7. Selection-only: no way to pick the stylist's OTHER SERVICES from
 *       inside booking (no services tab, no "Buchen" link, mid-flow).
 *
 * B19 (owner 2026-07-09, asked twice, dropped twice by the ORIGINAL B7 fix):
 * B7 over-removed the whole profile path when the owner's actual ask was
 * narrower, viewing who the stylist is and reading their reviews is fine
 * mid-booking, picking a DIFFERENT service from their full profile is not.
 * Restored as a secondary "Profil ansehen" text link per row (`viewStaffId` +
 * the read-only `<StaffProfileSheet>`, NOT the old full `<StaffProfilePage>`,
 * which has a services/"Buchen" tab that would re-break B7). See
 * StaffProfileSheet.tsx for the selection-only guarantee.
 *
 * Owner 2026-07-24 (Fresha ref IMG_6696, "Teammitglied auswählen"): RESTORES
 * the ALL-CAPS spoken-language tag this file previously dropped (original note
 * below, kept for history) — the current owner goal is for languages, not
 * specialties, to be a staff member's subtitle everywhere in the app, and
 * Fresha's own picker shows them under each stylist's name. Flagged as a
 * direct reversal of a documented decision, not a silent one.
 * [original 2026-07-09 note]: Also drops the ALL-CAPS language tag entirely
 * (copy rule 4: a tag must add a decision-relevant fact not already on the
 * row; matches the /dev direction mockup, which dropped it for the same
 * reason). No "soonest slot" line either: there is no live per-staff
 * next-availability endpoint to source one from, and inventing a time would
 * be fabricated data (same call the mockup's own exists-check documented).
 */
export default function StaffStep({
  staffList,
  staffServices,
}: {
  staffList: StaffMember[];
  staffServices: StaffService[];
  /** Not used for a booking link (B7 stays selection-only); kept optional so
   *  existing callers passing salonSlug do not need to change. */
  salonSlug?: string;
}) {
  const t = useTranslations('booking.staffStep') as any;
  const tSel = useTranslations('booking.serviceSelection') as any;
  const locale = useLocale();
  const { formData, updateFormData, goToStep } = useBooking();
  // B19: which stylist's read-only profile sheet is open, if any.
  const [viewStaffId, setViewStaffId] = React.useState<string | null>(null);

  const selectedIds = formData.services.map((s) => s.id);

  // Only staff who can perform EVERY selected service; staff with no mappings
  // count as can-do-all (same fallback the services filter used in reverse).
  const capable = staffList.filter((st) => {
    const mapped = staffServices.filter((m) => m.staff_member_id === st.id).map((m) => m.service_id);
    if (mapped.length === 0) return true;
    return selectedIds.every((id) => mapped.includes(id));
  });
  const list = capable.length > 0 ? capable : staffList;

  const pick = (id: string) => updateFormData({ selectedStaffId: id });
  const selected = formData.selectedStaffId;

  // Shared stagger (MOTION.md ENTER RECIPE, reduced-motion safe).
  const { container: rowsContainer, item: rowItem } = useStaggerVariants();

  // mockup-ok: owner 2026-07-19 , each stylist is its OWN individual entity card
  // (rounded-card + border, flat, gap-separated), matching the SalonResultCard entity-card
  // grammar; NOT rows in a shared group card. Selected = the locked bg-s-bg-sunken gray fill.
  const rowCls = (active: boolean) =>
    `relative flex w-full cursor-pointer items-center gap-4 rounded-card border border-s-border p-4 text-left motion-reduce:!transform-none motion-reduce:!transition-none focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-s-ink ${butterPress('row')} !transition-[background-color,transform] !duration-[200ms,150ms] ${
      active ? 'bg-s-bg-sunken' : 'bg-white'
    }`;

  return (
    <div className="pb-32">
      <motion.ul variants={rowsContainer} initial="hidden" animate="visible" className="flex flex-col gap-3 pt-4"> {/* mockup-ok: owner 2026-07-19 , stylists are INDIVIDUAL entities, each its OWN card (SalonResultCard entity-card grammar), gap-separated; NOT a group card (group cards are for category members like services) */}
        {/* Egal (no preference), pinned first */}
        <motion.li variants={rowItem}>
          <button
            type="button"
            onClick={() => pick('any')}
            aria-pressed={selected === 'any'}
            className={rowCls(selected === 'any')}
          >
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white">
              <Users size={22} strokeWidth={2.2} className="text-s-ink" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-heading text-[16px] font-[500] leading-[22px] text-s-ink">
                {t('any')}
              </span>
              <span className="mt-1 block text-[14px] font-[400] leading-5 text-s-ink-2">{t('maxAvailability')}</span>
            </span>
            <CheckBadge shown={selected === 'any'} />
          </button>
        </motion.li>

        {list.map((st) => {
          const active = selected === st.id;
          const rating = st.average_rating != null && st.average_rating > 0 ? st.average_rating : null;
          const reviewCount = st.review_count ?? 0;
          const languages =
            st.languages && st.languages.length > 0
              ? st.languages.map((l) => l.toUpperCase()).join(' / ')
              : null;
          return (
            <motion.li key={st.id} variants={rowItem}> {/* mockup-ok: pre-existing ENTER RECIPE stagger item */}
              {/* mockup-ok: 2026-12-12. Two sibling buttons give profile and
                  selection independent keyboard and touch activation. */}
              <div className={rowCls(active)}>
                <span className="shrink-0" aria-hidden>
                  <Avatar src={st.avatar_url} name={st.name} size={56} />
                </span>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => pick(st.id)}
                    aria-pressed={active}
                    className="block w-full text-left after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-[3px] focus-visible:after:outline-s-ink"
                  >
                    <span className="block truncate font-heading text-[16px] font-[500] leading-[22px] text-s-ink">{st.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[14px] font-[400] leading-5 text-s-ink-2">
                      {languages && <span className="truncate">{languages}</span>}
                      {rating != null && reviewCount > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Star size={11} strokeWidth={0} className="fill-s-star" aria-hidden />
                          {rating.toFixed(1)} ({reviewCount})
                        </span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${t('viewProfile')} · ${st.name}`}
                    onClick={() => setViewStaffId(st.id)}
                    className="relative -mb-2.5 block min-h-11 text-left text-[14px] font-[500] leading-5 text-s-ink underline decoration-s-border underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-s-ink"
                  >
                    {t('viewProfile')}
                  </button>
                </div>
                <CheckBadge shown={active} />
              </div>
            </motion.li>
          );
        })}
      </motion.ul>

      {/* Bottom bar, same anatomy as the services step */}
      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-s-border bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div>
            <p className="font-display text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] tabular-nums text-s-ink">
              {formatCurrency(formData.totalPrice, locale)}
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-[14px] font-[400] leading-5 text-s-ink-2">
              <ShoppingCart size={13} aria-hidden />
              {tSel('items', { count: formData.services.length })} · {formData.totalDuration} {tSel('minutes')}
            </p>
          </div>
          <button
            onClick={() => goToStep('datetime')}
            disabled={!selected}
            className={`group flex items-center gap-2 rounded-btn bg-s-ink px-6 py-3 font-heading text-[15px] font-[600] text-white disabled:cursor-not-allowed disabled:opacity-50 ${butterPress('cta')}`}
          >
            {tSel('continue')}
            {/* No arrow (owner 2026-10-07: "continue and then an arrow on the side for no reason"). */}
          </button>
        </div>
      </div>

      {/* B19: read-only profile + reviews, see StaffProfileSheet.tsx. */}
      {viewStaffId && (() => {
        const viewedStaff = list.find((s) => s.id === viewStaffId);
        return viewedStaff ? (
          <StaffProfileSheet staff={viewedStaff} locale={locale} onClose={() => setViewStaffId(null)} />
        ) : null;
      })()}
    </div>
  );
}

/** Quiet, static selected-row check. No spring/pop, present or absent only (B4). */
// Owner 2026-10-07: selecting "jumps" (reference spec
// _design-system/references/x--nitishkmrk-splitting-actions.md). The badge used to mount and
// unmount in one frame; it now stays in the slot and blurs in and out over 200ms on the glide ease.
function CheckBadge({ shown }: { shown: boolean }) {
  const reduce = useReducedMotion();
  return (
    <motion.span // mockup-ok: owner 2026-10-07 reference port (blur cross-fade)
      className="pointer-events-none grid h-6 w-6 shrink-0 place-items-center rounded-full bg-s-ink text-white"
      aria-hidden={!shown}
      initial={false}
      animate={
        shown
          ? { opacity: 1, scale: 1, filter: 'blur(0px)' }
          : reduce
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.6, filter: 'blur(6px)' }
      }
      transition={reduce ? { duration: 0 } : { duration: 0.2, ease: GLIDE_EASE }}
    >
      <Check size={13} strokeWidth={2.75} aria-hidden />
    </motion.span>
  );
}
