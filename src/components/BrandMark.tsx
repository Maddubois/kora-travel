export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      aria-hidden="true"
      style={{ borderRadius: Math.round(size * 0.24), flexShrink: 0 }}
    >
      <rect width="512" height="512" rx="112" fill="#14665c" />
      <circle cx="256" cy="256" r="144" fill="none" stroke="#faf7f2" strokeOpacity="0.24" strokeWidth="12" />
      <path d="M128 318 C178 242, 232 276, 286 218 C324 176, 358 214, 384 318 Z" fill="#faf7f2" fillOpacity="0.18" />
      <path d="M256 106 L290 222 L406 256 L290 290 L256 406 L222 290 L106 256 L222 222 Z" fill="#faf7f2" />
      <path d="M256 106 L290 222 L256 256 L222 222 Z" fill="#e06236" />
      <circle cx="256" cy="256" r="24" fill="#14665c" />
      <circle cx="256" cy="256" r="10" fill="#faf7f2" />
    </svg>
  );
}
