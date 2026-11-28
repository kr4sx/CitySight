export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return <img src="/brand/citysight-mark.svg" alt="" width={size} height={size} className={className} />;
}

export function Wordmark({ tone = "dark" }: { tone?: "dark" | "light" }) {
  return (
    <img
      src={tone === "light" ? "/brand/citysight-logo-light.svg" : "/brand/citysight-logo.svg"}
      alt="CitySight"
      width={158}
      height={34}
      className="cs-wordmark"
    />
  );
}

/** Decorative elevation contours. No relationship to the analytical map. */
export function CitySketch({ className = "", stroke = "currentColor" }: { className?: string; stroke?: string }) {
  return (
    <svg viewBox="0 0 230 78" className={className} fill="none" stroke={stroke} strokeWidth=".9" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <path key={i} transform={`translate(0 ${i * 5})`} d="M-12 18C25 31 38 15 64 8S97 6 118 24s35 17 51 4 34-20 72-9" />
      ))}
    </svg>
  );
}
