import { ImageResponse } from "next/og";
import { db } from "@/db";
import { SLUG_RE } from "@/lib/list-validation";
import { collagePosters, getListView } from "@/lib/lists";

const IMG = "https://image.tmdb.org/t/p/w342";
const W = 1200;
const H = 630;

/**
 * The link-preview image of a list (Open Graph). It is drawn for a SIGNED-OUT viewer holding the URL's `k`: private lists, friends
 * lists, and link lists without the right `k` get a generic card with no content at all. (`opengraph-image` files can't see `?k=`, so
 * this is a route; the page's metadata points at it, adding `k` only when it matches.)
 */
export async function GET(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const k = new URL(request.url).searchParams.get("k");
  let name: string | null = null;
  let sub = "Movie lists with where to watch, real scores and friends.";
  let posters: (string | null)[] = [];
  if (SLUG_RE.test(slug)) {
    try {
      const view = await getListView(db, null, slug, k);
      if (view) {
        name = view.list.name;
        sub = `${view.itemCount} ${view.itemCount === 1 ? "movie" : "movies"} · by ${view.owner.name}`;
        posters = await collagePosters(db, slug);
      }
    } catch (err) {
      console.error("list og image failed:", err instanceof Error ? err.message : err);
    }
  }
  const shown = posters.filter((p): p is string => !!p).slice(0, 4);
  const image = new ImageResponse(
    (
      <div style={{ display: "flex", width: W, height: H, background: "#090d20", color: "#f3f5fb", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "64px 56px 56px 72px", width: shown.length ? 640 : W }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 600, letterSpacing: -1, color: "#9aa5c4" }}>Matinee</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: (name?.length ?? 0) > 36 ? 60 : 78, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05, overflow: "hidden", maxHeight: 250 }}>{name ?? "A list on Matinee"}</div>
            <div style={{ display: "flex", marginTop: 26, fontSize: 32, color: "#9aa5c4" }}>{sub}</div>
          </div>
        </div>
        {shown.length > 0 && (
          <div style={{ display: "flex", flex: 1, gap: 12, padding: "40px 40px 40px 0", alignItems: "center", justifyContent: "flex-end" }}>
            {shown.map((p, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p} src={`${IMG}${p}`} alt="" width={shown.length > 2 ? 132 : 200} height={shown.length > 2 ? 198 : 300} style={{ borderRadius: 14, objectFit: "cover", marginTop: i % 2 ? 70 : 0, marginBottom: i % 2 ? 0 : 70 }} />
            ))}
          </div>
        )}
      </div>
    ),
    { width: W, height: H },
  );
  image.headers.set("cache-control", "public, max-age=300, s-maxage=300, stale-while-revalidate=600");
  return image;
}
