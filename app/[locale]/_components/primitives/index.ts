/**
 * Solen V3 form primitives — Phase 0 §F.1 (V2-D14 spec lock, V2-D16 mockup lock).
 *
 * Six primitives + two shared helpers + two layout containers. Composed against:
 * - V3 brand-teal `#043338` for focus/checked/on states
 * - White substrate; #FFF4E8 active-typing tint; #FAF7F3 sunken disabled bg
 * - ITC Avant Garde Gothic Std body + Cooper BT display (display reserved for h1/h2)
 * - V2-D15-4 flat-pill discipline (no gradients, no inset gloss, no italic)
 *
 * Visual reference: `public/solen-v2-primitives.html` (locked V2-D16 2026-05-08).
 * Spec: `_tasks/archive/SOLEN_LIVE_TRUTH.md` §F.1 (ARCHIVED pre-B&W-pivot spec; current token law: `_design-system/LOCKFILE.md`).
 *
 * Composition pattern: each form field uses
 *   <FieldLabel> + <{Primitive}> + <FieldHelper>
 *
 * @example a complete email field with live validation
 * <FieldLabel htmlFor="email" required>E-Mail-Adresse</FieldLabel>
 * <TextInput
 *   id="email"
 *   type="email"
 *   autoComplete="email"
 *   tone={tone}
 *   loading={isChecking}
 * />
 * {tone === "error" && <FieldHelper tone="error">Diese E-Mail-Adresse ist nicht gültig.</FieldHelper>}
 */

export { FieldLabel } from "./FieldLabel";
export { FieldHelper, type FieldHelperTone } from "./FieldHelper";

export {
  TextInput,
  type TextInputProps,
  type TextInputTone,
  type TextInputSize,
} from "./TextInput";

export {
  Textarea,
  TextareaCounter,
  type TextareaProps,
  type TextareaTone,
} from "./Textarea";

export {
  Select,
  type SelectProps,
  type SelectTone,
  type SelectSize,
} from "./Select";

// Card text-hierarchy primitives — LOCKFILE §2.5 rule A13 (V3-D346 / V3-D348).
// One ink anchor (CardName) + recessive grey meta (CardMeta) per card.
export { CardName, CardMeta } from "./CardText";

export { Checkbox, type CheckboxProps } from "./Checkbox";

export { Radio, RadioGroup, type RadioProps } from "./Radio";

export { Switch, type SwitchProps } from "./Switch";

export {
  PillToggle,
  PillGroup,
  type PillToggleProps,
} from "./PillToggle";

export {
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  type ModalProps,
  type ModalSize,
} from "./Modal";

export {
  Sheet,
  SheetHeader,
  SheetBody,
  SheetCTARow,
  useResponsiveOverlay,
  type SheetProps,
  type SheetHeight,
} from "./Sheet";

export {
  // V3-D195 (2026-05-26): new singleton API + portal.
  toast,
  Toaster,
  // Back-compat: ToastProvider + useToast remain for legacy callers.
  ToastProvider,
  useToast,
  type ToastTone,
  type ToastOptions,
  type ToastAction,
} from "./Toast";

export { Skeleton, type SkeletonProps } from "./Skeleton";

export { SkeletonCard, SkeletonSearchBand, SkeletonChipRow, SkeletonRail, type SkeletonCardProps } from "./SkeletonCard";

export { ComingSoon, type ComingSoonProps } from "./ComingSoon";

export {
  Logo,
  type LogoProps,
  type LogoSize,
  type LogoTone,
} from "./Logo";

export {
  DateTimePicker,
  type DateTimePickerProps,
  type DateTimeValue,
  type TimeSlot,
} from "./DateTimePicker";

export { SkipLink } from "./SkipLink";

// The ONE tap-to-expand service row (booking service step + salon PDP service list).
// Owner decision 10, 2026-08-09: "short n if its too long tap to expand yk".
export {
  ServiceDisclosureRow,
  type ServiceDisclosureRowProps,
} from "./ServiceDisclosureRow";

export {
  CookieConsentProvider,
  useCookieConsent,
  type CookieCategory,
  type CookieConsentState,
  type CookieConsentContextValue,
} from "./CookieConsent";

// Consolidation primitives (CONTRADICTIONS.md §4) — collapse hand-rolled duplicates.
export { SectionErrorBoundary } from "./SectionErrorBoundary";
export { RatingStars, type RatingStarsProps, type RatingStarsSize } from "./RatingStars";
export { Avatar, avatarColor, type AvatarProps, type AvatarSize } from "./Avatar";
export { PriceFrom, type PriceFromProps } from "./PriceFrom";
export { BackButton, type BackButtonProps, type BackButtonVariant } from "./BackButton";
export { SeeAllButton, type SeeAllButtonProps, type SeeAllButtonVariant } from "./SeeAllButton";

// Shared enter-motion recipe (MOTION.md "THE ENTER RECIPE, LOCKED", owner-approved
// 2026-07-09). Never hand-roll `initial={{opacity:0}} animate={{opacity:1}}` again.
export {
  GLIDE_EASE,
  ENTER_DURATION,
  ENTER_RECIPE,
  useEnterMotion,
  enterVariants,
  STAGGER_STEP,
  enterStaggerContainer,
  enterStaggerItem,
  useStaggerVariants,
  butterPress,
  type PressTier,
  useStepSwapMotion,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  useLowMotionCapability,
} from "./motion";
