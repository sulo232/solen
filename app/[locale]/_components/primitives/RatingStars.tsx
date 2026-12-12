import * as React from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/format";
import { motion, useReducedMotion, useAnimationControls } from "motion/react";

// Owner-supplied star, 2026-10-07 (his ~/Downloads/star.svg, handed over in chat with a screenshot
// of "4.7 ★ (15)": "change the color of this ... to this yellow, and then put that in there").
// His literal instruction overrides the Lucide-only icon rule for the display star. The path is
// copied unchanged; only his hard black was swapped for currentColor so the s-star / s-border text
// colour paints it. The original was moved to ~/Downloads/Archive afterwards.
function OwnerStar({ size, className }: { size: number | string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="currentColor"
        d="M20.0193 8.5795L15.9193 7.9885C15.6873 7.9595 15.4853 7.8145 15.3783 7.6005L13.5503 3.9405C13.5473 3.9365 13.5453 3.9325 13.5433 3.9275C13.3753 3.6165 13.1143 3.3555 12.7993 3.1885C11.9523 2.7575 10.9013 3.0895 10.4543 3.9405L8.62434 7.5995C8.51634 7.8135 8.31234 7.9595 8.07134 7.9895L3.98034 8.5795C3.58434 8.6385 3.23734 8.8145 2.97934 9.0865C2.66134 9.4155 2.49134 9.8495 2.50034 10.3075C2.50934 10.7655 2.69634 11.1905 3.02434 11.5045L5.99134 14.3605C6.15634 14.5145 6.23334 14.7495 6.19334 14.9785L5.49234 18.9965C5.43234 19.3715 5.49634 19.7585 5.67034 20.0785C5.88834 20.4885 6.25134 20.7875 6.69334 20.9235C6.86034 20.9745 7.03134 20.9995 7.20034 20.9995C7.47834 20.9995 7.75334 20.9315 8.00234 20.7985L11.6623 18.9065C11.8743 18.7935 12.1293 18.7935 12.3463 18.9085L15.9883 20.7925C16.3153 20.9725 16.6883 21.0375 17.0813 20.9775C18.0203 20.8235 18.6633 19.9335 18.5103 18.9885L17.8103 14.9785C17.7693 14.7425 17.8453 14.5115 18.0183 14.3455L20.9763 11.5045C21.2533 11.2375 21.4353 10.8805 21.4853 10.4995C21.6083 9.5675 20.9493 8.7055 20.0193 8.5795Z"
      />
    </svg>
  );
}

/**
 * RatingStars - the canonical rating display and interactive input (CONTRADICTIONS.md §4).
 * Layer 3 (semantic): the star is yellow because rating IS the message
 * (s-star #FFC32B per the universal-colour table); NOT part of the 3% accent budget.
 *
 * Replaces ~14 hand-rolled `<Star className="fill-s-star" /> {value}` blocks +
 * 5 raw `<svg><polygon>` five-star renders. Three modes cover every site:
 *   compact     - one star + value (+ optional count), e.g. salon cards, PDP header
 *   five        - N stars filled to value, e.g. an individual review row
 *   interactive - tappable star input (role="radiogroup"), e.g. review-write form
 */
export type RatingStarsSize = "sm" | "md" | "lg";

export interface RatingStarsProps {
  /** Rating value, e.g. 4.8. Integer for interactive mode. */
  value: number;
  /** Optional review count, rendered as "(16)" in muted ink. compact mode only. */
  count?: number;
  /**
   * `compact` (default) = one star + value.
   * `five` = `max` stars filled to value.
   * `interactive` = tappable star input (role="radiogroup").
   */
  mode?: "compact" | "five" | "interactive";
  size?: RatingStarsSize;
  /** Star count for `five` and `interactive` modes. Default 5. */
  max?: number;
  className?: string;
  /**
   * interactive mode only. Called with the chosen star value (1..max).
   */
  onChange?: (v: number) => void;
  /**
   * Override the star pixel size.
   *   interactive: default 32px at size="md"; the review form uses 42px.
   *   five: opt-in override of STAR_PX, for the one site that needs a display-scale star row
   *     rather than a meta-scale one (the PDP reviews summary, owner 2026-08-15 "the stars to
   *     be more big"). Additive: every existing `five` caller passes no starPx and keeps
   *     STAR_PX exactly.
   *   compact: ignored. That mode sizes its star against the numeral beside it (A7), so a
   *     free-floating override would break the measured ink-to-cap-height ratio.
   */
  starPx?: number;
  /** compact only: "★ 4.8", star before the number (Fresha's card, owner 2026-10-22). */
  starFirst?: boolean;
}

// `size` controls the STAR only. Text (value + count) inherits the caller's
// font-size / weight / colour, so RatingStars drops into any meta context
// (grey-regular on cards, darker on the PDP header) without overrides.
const STAR_PX: Record<RatingStarsSize, number> = { sm: 11, md: 13, lg: 16 };

// compact mode, owner 2026-10-07 (screenshot "4.7 ★ (15)", measured: digit 24px tall, star ink
// 31px wide, 5px number-to-star, 10px star-to-bracket). Order is number, star, count. The star
// box is sized in em so it tracks whatever numeral size the caller sets: his star's ink is 19/24
// of its box wide, so 31px of ink over a 24px digit (cap ~0.73em) gives a ~1.2em box, and the
// box's own 2.5/24 side margins already make the 5px and most of the 10px gaps (hence no gap on
// the left and 0.18em before the count). `size` no longer changes the compact star.

// Interactive star default sizes (larger than display stars).
const INTERACTIVE_STAR_PX: Record<RatingStarsSize, number> = { sm: 24, md: 32, lg: 40 };

// Single interactive star: pops exactly once when it transitions from
// unfilled to filled. Imperative controls mean framer-motion never
// re-triggers the animation on hover or unrelated re-renders.
function InteractiveStar({
  starNum,
  filled,
  px,
  reduced,
  delay,
  onTap,
}: {
  starNum: number;
  filled: boolean;
  px: number;
  reduced: boolean;
  delay: number;
  onTap: () => void;
}) {
  const controls = useAnimationControls();
  const prevFilledRef = React.useRef(filled);

  React.useEffect(() => {
    if (!reduced && filled && !prevFilledRef.current) {
      controls.start({
        scale: [1, 1.38, 1],
        transition: { delay, duration: 0.45, ease: [0.34, 1.56, 0.64, 1] },
      });
    }
    prevFilledRef.current = filled;
  }, [filled, reduced, delay, controls]);

  return (
    <motion.button
      type="button"
      role="radio"
      aria-checked={filled}
      aria-label={`${starNum} star${starNum > 1 ? "s" : ""}`}
      onClick={onTap}
      className="p-1 rounded focus-visible:bg-s-bg-sunken"
      whileTap={reduced ? {} : { scale: 0.85 }}
      animate={controls}
    >
      <Star
        size={px}
        strokeWidth={1.2}
        className={filled ? "fill-s-star text-s-star" : "fill-transparent text-s-border"}
      />
    </motion.button>
  );
}

// Inner component for interactive mode - needs access to useReducedMotion hook.
function InteractiveStars({
  value,
  max,
  px,
  onChange,
  className,
}: {
  value: number;
  max: number;
  px: number;
  onChange?: (v: number) => void;
  className?: string;
}) {
  const reduced = useReducedMotion() ?? false;

  return (
    <div
      role="radiogroup"
      aria-label="Rating"
      className={cn("flex gap-1", className)}
    >
      {Array.from({ length: max }).map((_, i) => {
        const starNum = i + 1;
        const filled = value >= starNum;
        return (
          <InteractiveStar
            key={i}
            starNum={starNum}
            filled={filled}
            px={px}
            reduced={reduced}
            delay={i * 0.07}
            onTap={() => onChange?.(value === starNum ? 0 : starNum)}
          />
        );
      })}
    </div>
  );
}

export function RatingStars({
  value,
  count,
  mode = "compact",
  size = "md",
  max = 5,
  className,
  onChange,
  starPx,
  starFirst,
}: RatingStarsProps) {
  const px = STAR_PX[size];

  if (mode === "interactive") {
    const interactivePx = starPx ?? INTERACTIVE_STAR_PX[size];
    return (
      <InteractiveStars
        value={value}
        max={max}
        px={interactivePx}
        onChange={onChange}
        className={className}
      />
    );
  }

  if (mode === "five") {
    const filled = Math.round(value);
    // mockup-ok: starPx honoured here as of 2026-08-15 so one caller can render a display-scale
    // star row. No appearance change for anyone who does not pass it.
    const fivePx = starPx ?? px;
    return (
      <span
        className={cn("inline-flex items-center gap-[2px]", className)}
        aria-label={`${value} / ${max}`}
      >
        {Array.from({ length: max }).map((_, i) => (
          <OwnerStar key={i} size={fivePx} className={i < filled ? "text-s-star" : "text-s-border"} />
        ))}
      </span>
    );
  }

  return (
    <span
      className={cn("inline-flex items-center", className)}
      aria-label={count != null ? `${value}, ${count} reviews` : `${value}`}
    >
      {starFirst && <OwnerStar size="1.2em" className="mr-[0.2em] shrink-0 text-s-star" />}
      <span className="text-s-ink">{value.toFixed(1)}</span>
      {!starFirst && <OwnerStar size="1.2em" className="shrink-0 text-s-star" />}
      {count != null && <span className="ml-[0.18em] font-normal text-s-ink-2">{formatCount(count)}</span>}
    </span>
  );
}
