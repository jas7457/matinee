// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildFilmography, toRows } from "@/lib/person";
import { Filmography } from "./filmography";
import { KnownFor } from "./known-for";

const f = buildFilmography(
  [
    { id: 5, media_type: "movie", title: "A Movie", release_date: "2015-01-01", poster_path: "/m.jpg", vote_count: 100, order: 0, character: "Lead" },
    { id: 5, media_type: "tv", name: "A Show", first_air_date: "2022-02-17", poster_path: "/t.jpg", vote_count: 100, episode_count: 19, character: "Mark" },
  ],
  [],
);

describe("person page rendering with TV", () => {
  it("Known for links shows to /tv/<id> with a TV chip and movies to /movie/<id>", () => {
    const html = renderToStaticMarkup(<KnownFor entries={f} years={{ 5: "2022–present" }} />);
    expect(html).toContain('href="/tv/5"');
    expect(html).toContain('href="/movie/5"');
    expect(html.match(/>TV</g)).toHaveLength(1);
    expect(html).toContain("2022–present");
  });
  it("Filmography rows: show row has TV tag, /tv link, role + episodes, the run; the media switch appears when both exist", () => {
    const rows = toRows(f, new Map(), 400, new Map([[5, { years: "2022–present", scores: {} }]]));
    const html = renderToStaticMarkup(<Filmography rows={rows} department="Acting" initialMedia="all" today="2026-06-01" />);
    expect(html).toContain('href="/tv/5"');
    expect(html).toContain("Mark · 19 episodes");
    expect(html).toContain("2022–present");
    expect(html).toContain("2 titles");
    expect(html).toContain('aria-label="Movies or TV"');
    const tv = renderToStaticMarkup(<Filmography rows={rows} department="Acting" initialMedia="tv" today="2026-06-01" />);
    expect(tv).toContain("1 show");
    expect(tv).not.toContain('href="/movie/5"');
  });
  it("no switch for a movies-only person", () => {
    const rows = toRows(f.filter((e) => e.media === "movie"));
    const html = renderToStaticMarkup(<Filmography rows={rows} department="Acting" initialMedia="all" today="2026-06-01" />);
    expect(html).not.toContain('aria-label="Movies or TV"');
    expect(html).toContain("1 movie");
  });
});
