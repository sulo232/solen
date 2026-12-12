import * as React from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { opticalCircleSize } from "@/lib/optical";

/**
 * Avatar — photo-or-initials circle (CONTRADICTIONS.md §4).
 * Layer 1 (chrome): avatars carry no semantic meaning per initial, so the
 * fallback palette is the B&W stone ramp (V3-D202), NOT colour-coded.
 *
 * Replaces 6+ hand-rolled photo-or-initial blocks + the 3× copy-pasted staff
 * floating-rating badge. Owns the canonical `avatarColor()` (was duplicated in
 * salon/_shared.ts — that one re-exports from here during migration).
 */
const AVATAR_PALETTE = [
  { bg: "#F5F5F4", fg: "#0A0A0A" }, // s-bg-sunken + s-ink
  { bg: "#E7E5E4", fg: "#0A0A0A" }, // s-border + s-ink
  { bg: "#D6D3D1", fg: "#0A0A0A" }, // stone-300 + s-ink
  { bg: "#A8A29E", fg: "#FFFFFF" }, // stone-400 + white (inverse for variety)
];

/** Deterministic greyscale avatar colour from a name. Stable, stores nothing. */
export function avatarColor(name: string | null | undefined): { bg: string; fg: string } {
  const ch = (name ?? "?").charCodeAt(0) || 0;
  return AVATAR_PALETTE[ch % AVATAR_PALETTE.length];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export type AvatarSize = "xs" | "sm" | "md" | "lg";

const SIZE_PX: Record<AvatarSize, number> = { xs: 28, sm: 36, md: 44, lg: 56 };
// Initials use the §T table: 13/600 small, 16/500 medium, 20/700 large.
const INITIALS_SMALL = "text-[13px] font-[600] leading-none";
const INITIALS_MEDIUM = "text-[16px] font-[500] leading-none";
const INITIALS_LARGE = "text-[20px] font-[700] leading-none";
const initialsCls = (px: number) => (px <= 36 ? INITIALS_SMALL : px <= 48 ? INITIALS_MEDIUM : INITIALS_LARGE);

export interface AvatarProps {
  /** Photo URL. Falls back to initials when null/empty. */
  src?: string | null;
  /** Person/salon name — drives initials + fallback colour + alt text. */
  name: string;
  /** Named size token, or an explicit pixel number for sizes outside the scale (e.g. 88 on staff cards, 104 hero). */
  size?: AvatarSize | number;
  /** Staff variant: floating star-rating badge at the bottom edge. */
  badge?: { rating: number };
  /** Pass true ONLY when this circle sits directly beside a same-box-height SQUARE element
   *  (a photo tile, an icon chip) in the same row, so the two need to read as equal size.
   *  Applies the owner-approved 2026-07-15 circle-next-to-square overshoot (lib/optical.ts,
   *  RATIONALE.md:144). Opt-in: most avatars have no adjacent square and must stay exact.
   *  layout-geometry-01 (2026-07-27): this prop existed with zero real call sites passing it
   *  (grep -rn opticalOvershoot app confirmed) and the previous doc-comment example named a
   *  "PayConfirmStep" component that does not exist anywhere in this codebase under that name,
   *  so it never named a real, checkable trigger. Until scripts/check-geometry.mjs gains an
   *  asymmetric-pairs check that flags a circle rendered next to an equal-box-height square with
   *  no overshoot (see the finding), the trigger condition is this: BEFORE placing an Avatar as
   *  a direct flex/grid sibling of a square photo/icon element at the same box height, check
   *  whether this prop needs to be true. Do not add it speculatively where no such sibling
   *  exists; that reintroduces the drift this note is meant to stop. */
  opticalOvershoot?: boolean;
  className?: string;
}

export function Avatar({ src, name, size = "md", badge, opticalOvershoot, className }: AvatarProps) {
  const rawPx = typeof size === "number" ? size : SIZE_PX[size];
  const px = opticalOvershoot ? opticalCircleSize(rawPx) : rawPx;
  const { bg, fg } = avatarColor(name);

  return (
    <span
      className={cn("relative inline-block shrink-0 align-middle", className)}
      style={{ width: px, height: px }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- arbitrary remote avatar src; tiny, optimisation negligible
        <img src={src} alt={name} className="h-full w-full rounded-full object-cover" />
      ) : (
        <span
          className={cn(
            "grid h-full w-full place-items-center rounded-full font-heading",
            initialsCls(rawPx),
          )}
          style={{
            background: bg,
            color: fg,
          }}
          aria-label={name}
        >
          {initials(name)}
        </span>
      )}
      {badge && (
        <span className="absolute -bottom-1 left-1/2 inline-flex -translate-x-1/2 items-center gap-[2px] whitespace-nowrap rounded-full border border-s-border bg-white px-1.5 py-px text-[13px] font-[600] leading-none shadow-elevation-1">
          <Star size={9} stroke="none" aria-hidden className="fill-s-star" />
          {badge.rating.toFixed(1)}
        </span>
      )}
    </span>
  );
}
