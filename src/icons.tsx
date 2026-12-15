/**
 * Decorative icons drawn inline, so they render the same on every system (font glyphs such as
 * ⌖ are missing from many fonts). They inherit the text colour and are hidden from assistive
 * technology; the control around them carries the name.
 */
function Icon({ path, size = 20 }: { path: string; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} />
    </svg>
  );
}

export function SearchIcon() {
  return <Icon path="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20" />;
}
export function LocateIcon() {
  return (
    <Icon path="M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 2v3M12 19v3M2 12h3M19 12h3" />
  );
}
export function CloseIcon() {
  return <Icon path="M6 6l12 12M18 6 6 18" />;
}
export function ChevronIcon() {
  return <Icon path="m9 6 6 6-6 6" size={16} />;
}
export function LeafIcon() {
  return <Icon path="M5 19c0-8 5-13 14-14-1 9-6 14-14 14ZM5 19l7-7" size={16} />;
}
