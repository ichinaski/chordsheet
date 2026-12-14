// Same glyph as public/favicon.svg (start repeat sign). The bars take currentColor so they follow the toolbar text colour.
export function BrandIcon({ size = 16 }: { size?: number }) {
  return (
    <svg className="brand-icon" width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="3" y="2" width="6.5" height="28" rx="2" fill="currentColor" />
      <rect x="12.5" y="2" width="3.5" height="28" rx="1.75" fill="currentColor" />
      <circle cx="23.5" cy="11" r="3.6" fill="#2F6BF0" />
      <circle cx="23.5" cy="21" r="3.6" fill="#2F6BF0" />
    </svg>
  );
}
