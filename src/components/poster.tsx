const IMG = "https://image.tmdb.org/t/p";

function hue(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** A movie's poster at full size of its box; a typographic placeholder when TMDB has none. */
export function Poster({ title, posterPath, size = "w342", priority = false }: { title: string; posterPath: string | null; size?: "w185" | "w342" | "w500"; priority?: boolean }) {
  if (posterPath) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`${IMG}/${size}${posterPath}`} alt={`${title} poster`} loading={priority ? "eager" : "lazy"} decoding="async" className="size-full object-cover" />
    );
  }
  const h = hue(title);
  return (
    <div className="flex size-full flex-col justify-between p-4" style={{ background: `linear-gradient(160deg, hsl(${h} 35% 24%), hsl(${(h + 40) % 360} 40% 11%))` }}>
      <span className="text-[10px] font-medium text-fg/40">No poster</span>
      <span className="font-serif text-7xl leading-none text-fg/25">{title.replace(/^(the|a|an) /i, "")[0]}</span>
    </div>
  );
}
