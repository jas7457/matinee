const IMG = "https://image.tmdb.org/t/p";

function hue(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** A service's logo tile (TMDB logo, or its initials on a stable color when TMDB has none). `className` sets the size and radius. */
export function ServiceLogo({ name, logoPath, className = "size-[21px] rounded-md", w = "w92" }: { name: string; logoPath: string | null; className?: string; w?: "w92" | "w154" }) {
  if (logoPath) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`${IMG}/${w}${logoPath}`} alt={name} loading="lazy" className={`shrink-0 object-cover ring-1 ring-white/10 ${className}`} />
    );
  }
  const initials = name
    .split(/[\s+]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-label={name}
      className={`grid shrink-0 place-items-center text-[9px] font-semibold text-black/80 ring-1 ring-white/10 ${className}`}
      style={{ background: `hsl(${hue(name)} 45% 68%)` }}
    >
      {initials}
    </span>
  );
}
