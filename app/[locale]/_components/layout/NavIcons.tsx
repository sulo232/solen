// Bottom bar icons, owner-supplied 2026-10-07 (Iconly Light set, downloaded by him and handed over
// in chat: "for the home SVG ... for the inspo page I want the search SVG ... for the heart, I want
// the bookmark SVG. And for the user, I want the user SVG"). His literal instruction overrides the
// Lucide-only icon rule for these four. Paths are copied unchanged from his files; only the hard
// black was swapped for currentColor so the active/inactive ink still works. The originals were
// moved to ~/Downloads/Archive afterwards, per his ask.

type IconProps = { size?: number; strokeWidth?: number; className?: string };

export function NavHomeIcon({ size = 24, strokeWidth = 1.5, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <g stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.9997 20.9995V10.4254C20.988 9.71706 20.6524 9.05447 20.0881 8.6254L13.8553 3.64872C12.7597 2.78376 11.2137 2.78376 10.1182 3.64872L3.91166 8.63026C3.3454 9.05739 3.00876 9.72387 3 10.4341V20.9995" />
        <path d="M15.5946 16.4975V20.0741C15.5946 20.5849 15.1801 20.9994 14.6693 20.9994H9.36572C8.85491 20.9994 8.44141 20.5849 8.44141 20.0741V16.4975C8.44141 14.5214 10.0419 12.9199 12.018 12.9199C13.9931 12.9199 15.5946 14.5214 15.5946 16.4975Z" />
      </g>
    </svg>
  );
}

export function NavSearchIcon({ size = 24, strokeWidth = 1.5, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <g transform="translate(2 2)" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9.76659044" cy="9.76659044" r="8.9885584" />
        <line x1="16.0183067" y1="16.4851259" x2="19.5423342" y2="20.0000001" />
      </g>
    </svg>
  );
}

/** A filled outline in his file (no stroke), so strokeWidth does not apply; the colour alone
 *  carries the active state. */
export function NavBookmarkIcon({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="currentColor"
        d="M5.55165 3.17585C6.49306 2.50147 7.74037 2.25 9.04039 2.25H14.957C16.3001 2.25 17.557 2.51984 18.4932 3.23665C19.4644 3.98031 19.9774 5.11691 19.9774 6.58611L19.9823 20.1114C19.9823 20.3953 19.9081 20.6712 19.7706 20.9143C19.3271 21.701 18.3307 21.9766 17.546 21.5349L17.545 21.5343L12.025 18.4163L6.45027 21.5414L6.44939 21.5418C6.2056 21.6781 5.93083 21.75 5.65055 21.75C4.74794 21.75 4.01673 21.0181 4.01807 20.1159V6.41514C4.01807 4.97354 4.56934 3.87954 5.55165 3.17585ZM6.42518 4.39526C5.88188 4.78446 5.51807 5.39802 5.51807 6.41514L5.51807 20.118C5.51792 20.1904 5.57659 20.25 5.65055 20.25C5.67371 20.25 5.69653 20.2442 5.71729 20.2326L11.6597 16.9015C11.8883 16.7733 12.1672 16.7738 12.3953 16.9027L18.2818 20.2277C18.3472 20.2644 18.4285 20.2407 18.4639 20.1777L18.4648 20.1761C18.4769 20.1548 18.4823 20.1331 18.4823 20.1118L18.4774 6.58665C18.4774 5.49317 18.1152 4.8364 17.5813 4.42762C17.0123 3.99194 16.1339 3.75 14.957 3.75H9.04039C7.89826 3.75 7.0094 3.97675 6.42518 4.39526Z"
      />
    </svg>
  );
}

export function NavUserIcon({ size = 24, strokeWidth = 1.5, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <g stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.54102 19.9996C5.54102 17.891 7.20466 15.2656 11.9998 15.2656C16.794 15.2656 18.4576 17.8719 18.4576 19.9815" />
        <path d="M16.1254 8.12567C16.1254 10.4043 14.2784 12.2513 11.9997 12.2513C9.722 12.2513 7.875 10.4043 7.875 8.12567C7.875 5.847 9.722 4 11.9997 4C14.2784 4 16.1254 5.847 16.1254 8.12567Z" />
      </g>
    </svg>
  );
}
