import { BRAND } from "../lib/config";

/** Mark: a sighting lens over a stem — a map pin read as a bin location. */
export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" fill="#123A32" />
      <circle cx="16" cy="14" r="6" fill="none" stroke="#DCE7DC" strokeWidth="2" />
      <circle cx="16" cy="14" r="1.6" fill="#C27A2C" />
      <path d="M16 20v6" stroke="#DCE7DC" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ tone = "dark" }: { tone?: "dark" | "light" }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={30} className={tone === "light" ? "ring-1 ring-sage/30 rounded-[8px]" : ""} />
      <span className={`font-serif text-[22px] leading-none tracking-[-0.015em] ${tone === "light" ? "text-ivory" : "text-ink"}`} style={{ fontWeight: 500 }}>
        {BRAND}
      </span>
    </span>
  );
}

/**
 * Hand-drawn line sketch: Bangkok shophouses, an elevated rail viaduct and a street basket.
 * Decorative only (aria-hidden); strokes are deliberately uneven.
 */
export function CitySketch({ className = "", stroke = "currentColor" }: { className?: string; stroke?: string }) {
  return (
    <svg viewBox="0 0 320 120" className={className} aria-hidden="true" fill="none" stroke={stroke} strokeLinecap="round" strokeLinejoin="round">
      <g strokeWidth="1.1" opacity="0.9">
        {/* viaduct */}
        <path d="M4 38.5c40-.6 120 .4 312-.8" />
        <path d="M4 44.2c60 .5 150-.4 312 .3" />
        <path d="M38 44.5l.6 70M42.5 44.3l-.3 70.4M150 44.4l.4 70M154.6 44.2v70.5M262 44.6l-.2 69.8M266.4 44.4l.3 70" />
        <path d="M84 30.2h66.5c1.2 0 2 .9 2 2v6.1M84 30.2c-1.1 0-2 .9-2 2v6.4" />
        <path d="M90 33.6h7M102 33.4h7M114 33.6h7M126 33.5h7M138 33.6h7" />
        {/* shophouses */}
        <path d="M58 114.6V68.2l14-7.6 14 7.4v46.4M86 114.5V64.9l12-6.4 13 6.6v49.6M111 114.6V70.3l15.5-8.4 14 8.1v44.5" />
        <path d="M63 76.5h8v9h-8zM76 76.4h6v9.2h-6zM91 72.6h7.4v8.6H91zM102 72.3h6v9h-6zM116 79h8v9h-8zM129 79.2h7v8.6h-7z" />
        <path d="M60 96.5c8.5-.4 17-.2 25.6.2M88 94.4c7.2-.3 14.8 0 22.4.1M113 98.4c8.8-.3 17.4 0 26.4.2" />
        <path d="M66 114.5v-12h7.6v12M93 114.6v-14h6v14M120 114.5v-11.6h8v11.6" />
        {/* tower */}
        <path d="M184 114.6V54.4c0-1 .7-1.6 1.6-1.6h22.6c.9 0 1.5.7 1.5 1.6v60.2" />
        <path d="M190 60.5h4M198 60.4h4M190 68.5h4M198 68.6h4M190 76.4h4M198 76.6h4M190 84.5h4M198 84.4h4M190 92.4h4M198 92.6h4" />
        {/* tree */}
        <path d="M232 114.6v-20.2M232 98c-9.6.6-14.2-5.4-12.2-11.3 1.6-4.8 6.4-5.4 7.8-5.2.4-5.4 5.6-8.4 10-6.6 4.6 1.8 6 6.4 5 9.6 4.8.8 7.2 5.4 5.4 9.4-1.8 4.2-7.4 4.8-10 3.8" />
        {/* street basket */}
        <path d="M286 114.4l-2.6-17.8h15.4l-2.4 17.8z" />
        <path d="M282.4 96.4c5.4-1.6 11.6-1.6 17.4.1" />
        <path d="M287.6 101.2l.9 9.6M291.2 101l.1 10M294.7 101.2l-.8 9.6" />
        {/* ground */}
        <path d="M2 114.8c50 .5 104-.6 158 .1s110-.4 158 .2" />
      </g>
    </svg>
  );
}
