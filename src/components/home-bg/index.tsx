import { isRiff, pickAuroraColors, wallPosters, type HomeBgVariant } from "@/lib/home-bg";
import { AuroraBg } from "./aurora";
import { LobbyBg } from "./lobby";
import { RiffBg } from "./riffs";
import { WallBg } from "./wall";

type Poster = { tmdbId: number; posterPath: string | null; posterColor: string | null; posterAccent?: string | null };

/**
 * DESIGN LAB (`?bg=aurora|lobby|wall` and the aurora riffs `?bg=aurora-soft|aurora-spotlight|aurora-edges|aurora-band|aurora-grain`, off by default): the page background of the browse pages. Rendered inside the page's results
 * (`<main>`), as fixed / absolute layers BEHIND the content (`.hbg*` in globals.css; the body's own background is made transparent
 * while one is present, the html's navy stays under it). See src/lib/home-bg.ts for the rules.
 */
export function HomeBg({ variant, items, lobby }: { variant: HomeBgVariant; items: Poster[]; lobby: { backdropPath: string } | null }) {
  if (isRiff(variant)) return <RiffBg variant={variant} />;
  if (variant === "aurora") {
    // First paint: the first row's posters (about what is on screen on load); the client takes over as you scroll.
    const initial = pickAuroraColors(items.slice(0, 6).map((it) => ({ id: String(it.tmdbId), ratio: 1, dominant: it.posterColor, accent: it.posterAccent })));
    return <AuroraBg initial={initial} />;
  }
  if (variant === "lobby") return lobby ? <LobbyBg backdropPath={lobby.backdropPath} /> : null;
  return <WallBg posters={wallPosters(items, 18)} />;
}
