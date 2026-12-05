// Subtle boutique architectural diamond & arch emblem for BUTIK HOTEL brand surfaces.
export default function HotelCrest({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="hotel-crest-svg"
      aria-hidden="true"
    >
      <path
        d="M12 2.5L21.5 12L12 21.5L2.5 12L12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M12 7L17 12L12 17L7 12L12 7Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle cx="12" cy="12" r="1.75" fill="currentColor" />
    </svg>
  );
}
