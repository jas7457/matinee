"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { loadSeasonAction, markEpisodeAction, markSeasonAction, rateSeasonAction } from "@/app/tv-actions";
import type { Shelf } from "@/lib/shelves";
import { titleKey } from "@/lib/title-key";
import {
  applyEpisode,
  applyRating,
  applySeason,
  earlierPrompt,
  episodeCount,
  fmtWeekdayDate,
  introHeadline,
  parsePendingTv,
  progressHeadline,
  reconcile,
  seasonLabel,
  seasonStat,
  toTrackingData,
  watchedTotal,
  type EpisodeUI,
  type SeasonUI,
  type Tracking,
  type TrackingData,
} from "@/lib/tv-ui";
import { fmtShort } from "@/lib/format";
import { fmtStars } from "@/lib/limits";
import { Check, ChevronRight, Close } from "../icons";
import { StarInput } from "../star-rating";
import { useTitles } from "../titles-provider";

const IMG = "https://image.tmdb.org/t/p";

/** The show page sets its per-poster palette as CSS variables on a wrapper; a portaled sheet is outside it, so it carries them over. */
const THEME_VARS = ["--bg", "--pop", "--s1", "--s2", "--s3", "--line", "--line-2", "--line-3", "--accent", "--accent-hi", "--on-accent", "--heading", "--fg", "--fg-2", "--fg-3"];

const noop = () => () => {};
const usePhone = () => useSyncExternalStore((cb) => {
  const m = window.matchMedia("(max-width: 700px)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}, () => window.matchMedia("(max-width: 700px)").matches, () => false);
const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

type Prompt = { season: number; episode: number; text: string };

/**
 * The show page's "Seasons" section: overall progress, one row per season (progress, your rating, "Mark watched"), and the season's
 * episodes with a check-off each. Everything is optimistic (the check flips at once; the server's answer replaces the numbers and moves the
 * hero's shelf button when the shelf changed) and reverts with a message if the server refuses. Signed out the controls are all there:
 * using one goes to sign-in and finishes the action afterwards (`?do=ep.2.5`). The season being looked at lives in the URL (`?season=2`);
 * on a phone it opens as a bottom sheet.
 */
export function SeasonsSection({ initial, initialSeason, initialEpisodes }: { initial: TrackingData; initialSeason: number | null; initialEpisodes: Record<number, EpisodeUI[]> }) {
  const titles = useTitles();
  const router = useRouter();
  const phone = usePhone();
  const isClient = useIsClient();
  const signedIn = !!titles?.signedIn;
  const showId = initial.showId;
  const key = titleKey("tv", showId);

  const section = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<React.CSSProperties>({});
  const [tr, setTr] = useState<Tracking>({ data: initial, episodes: initialEpisodes });
  const trRef = useRef(tr);
  const [open, setOpen] = useState<number | null>(initialSeason);
  const [pending, setPending] = useState(0);
  const pendingRef = useRef(0);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [loading, setLoading] = useState<Record<number, "loading" | "error">>({});
  const [toast, setToast] = useState<string | null>(null);
  const [base, setBase] = useState(initial);
  // A fresh render from the server (after a refresh) brings new data: start from it.
  if (base !== initial) {
    setBase(initial);
    setTr((t) => ({ data: initial, episodes: t.episodes }));
  }

  useEffect(() => {
    trRef.current = tr;
  });
  const put = useCallback((next: Tracking | ((t: Tracking) => Tracking)) => {
    const n = typeof next === "function" ? next(trRef.current) : next;
    trRef.current = n;
    setTr(n);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const signIn = useCallback(
    (action: string) => {
      if (titles) titles.signInFor(action);
      else router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
    },
    [titles, router],
  );

  /** Show a season in the URL (`?season=2`, no history entry) so a link or a refresh lands on it. */
  const setSeasonParam = useCallback((n: number | null) => {
    const url = new URL(window.location.href);
    if (n === null) url.searchParams.delete("season");
    else url.searchParams.set("season", String(n));
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  const loadSeason = useCallback(
    async (season: number) => {
      if (trRef.current.episodes[season]) return;
      setLoading((l) => ({ ...l, [season]: "loading" }));
      const r = await loadSeasonAction({ showId, season }).catch(() => null);
      if (!r || !r.ok) {
        setLoading((l) => ({ ...l, [season]: "error" }));
        return;
      }
      setLoading((l) => {
        const { [season]: _drop, ...rest } = l; // eslint-disable-line @typescript-eslint/no-unused-vars
        return rest;
      });
      put((t) => ({ ...t, episodes: { ...t.episodes, [season]: r.episodes } }));
    },
    [showId, put],
  );

  const toggleOpen = (season: number) => {
    const next = open === season ? null : season;
    setOpen(next);
    setSeasonParam(next);
    setPrompt(null);
    if (next !== null) void loadSeason(next);
  };

  // A season in the URL on arrival: its episodes may not have come with the page (a phone link, a refresh).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from the network, once, on arrival
    if (initialSeason !== null && !initialEpisodes[initialSeason]) void loadSeason(initialSeason);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Run one change: apply it at once, ask the server, then take the server's numbers (when nothing newer is waiting) and its shelf.
   * A refusal puts back what was there (and says why).
   */
  /** After overlapping changes where one failed, nothing local can be trusted: take the server's numbers and re-read the opened seasons. */
  const dirty = useRef(false);
  const resync = useCallback(async () => {
    router.refresh();
    for (const season of Object.keys(trRef.current.episodes).map(Number)) {
      const r = await loadSeasonAction({ showId, season }).catch(() => null);
      if (r?.ok) put((t) => ({ ...t, episodes: { ...t.episodes, [season]: r.episodes } }));
    }
  }, [router, showId, put]);

  const commit = useCallback(
    async (optimistic: (t: Tracking) => Tracking, call: () => Promise<Awaited<ReturnType<typeof markEpisodeAction>>>) => {
      const before = trRef.current;
      put(optimistic(before));
      pendingRef.current += 1;
      setPending(pendingRef.current);
      let res: Awaited<ReturnType<typeof markEpisodeAction>>;
      try {
        res = await call();
      } catch {
        res = { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
      }
      pendingRef.current -= 1;
      setPending(pendingRef.current);
      if (res.ok) {
        const server = toTrackingData(res.progress);
        if (pendingRef.current === 0 && !dirty.current) put((t) => reconcile(t, server));
        if (res.shelf && titles) titles.sync(key, { status: res.shelf as Shelf, episodes: watchedTotal(server) });
      } else {
        setToast(res.error);
        // Alone: put back what was there. With others in flight `before` is stale: re-read everything once they are done.
        if (pendingRef.current === 0 && !dirty.current) put(before);
        else dirty.current = true;
      }
      if (pendingRef.current === 0 && dirty.current) {
        dirty.current = false;
        void resync();
      }
    },
    [put, titles, key, resync],
  );

  /** Watched shelf without episode watches reads as all watched: before the first uncheck, really mark every season. */
  const withMaterialize = useCallback(
    (data: TrackingData, then: () => ReturnType<typeof markEpisodeAction>) => async () => {
      if (data.assumed) {
        for (const s of data.seasons) {
          if (s.aired === 0) continue;
          const r = await markSeasonAction({ showId, season: s.season, watched: true });
          // Half-materialized is worse than not at all: stop here, the caller reverts and says why.
          if (!r.ok) return r;
        }
      }
      return then();
    },
    [showId],
  );
  const noLongerAssumed = (t: Tracking): Tracking => (t.data.assumed ? { ...t, data: { ...t.data, assumed: false } } : t);

  const setEpisode = useCallback(
    (season: number, episode: number, watched: boolean, includeEarlier = false) => {
      const cur = trRef.current;
      if (!signedIn) return signIn(`ep.${season}.${episode}`);
      setPrompt(null);
      if (watched && !includeEarlier) {
        const ask = earlierPrompt(cur, season, episode);
        if (ask) setPrompt({ season, episode, text: ask.text });
      }
      const optimistic = (t: Tracking) => (watched ? applyEpisode(t, { season, episode, watched, includeEarlier }) : applyEpisode(noLongerAssumed(t), { season, episode, watched }));
      const call = () => markEpisodeAction({ showId, season, episode, watched, includeEarlier });
      void commit(optimistic, watched ? call : withMaterialize(cur.data, call));
    },
    [signedIn, signIn, commit, withMaterialize, showId],
  );

  const setSeason = useCallback(
    (season: number, watched: boolean) => {
      if (!signedIn) return signIn(`season.${season}`);
      const cur = trRef.current;
      setPrompt(null);
      const call = () => markSeasonAction({ showId, season, watched });
      void commit((t) => applySeason(watched ? t : noLongerAssumed(t), { season, watched }), watched ? call : withMaterialize(cur.data, call));
    },
    [signedIn, signIn, commit, withMaterialize, showId],
  );

  const rate = useCallback(
    async (season: number, rating: number | null) => {
      if (!signedIn) return signIn(rating ? `rate-season.${season}.${rating}` : `season.${season}`);
      const before = trRef.current;
      put((t) => applyRating(t, season, rating));
      const r = await rateSeasonAction({ showId, season, rating }).catch(() => null);
      if (r?.ok) return;
      put((t) => applyRating(t, season, before.data.seasons.concat(before.data.specials ?? []).find((s) => s.season === season)?.rating ?? null));
      setToast(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
    },
    [signedIn, signIn, put, showId],
  );

  // Back from sign-in: finish what the visitor clicked (once), then clean the URL.
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !signedIn) return;
    const url = new URL(window.location.href);
    const p = parsePendingTv(url.searchParams.get("do"));
    if (!p || p.verb === "notify") return;
    done.current = true;
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    void (async () => {
      setOpen(p.season);
      setSeasonParam(p.season);
      await loadSeason(p.season);
      if (p.verb === "ep") setEpisode(p.season, p.episode, true);
      else if (p.verb === "season") setSeason(p.season, true);
      else void rate(p.season, p.rating);
    })();
  }, [signedIn, loadSeason, setEpisode, setSeason, rate, setSeasonParam]);

  // A season in the URL on arrival: bring the section into view.
  useEffect(() => {
    if (initialSeason !== null) document.getElementById("seasons")?.scrollIntoView({ block: "start" });
  }, [initialSeason]);

  const sheetOpen = phone && open !== null;
  useEffect(() => {
    if (!sheetOpen || !section.current) return;
    const cs = getComputedStyle(section.current);
    setTheme(Object.fromEntries(THEME_VARS.map((v) => [v, cs.getPropertyValue(v)]).filter(([, val]) => val)));
  }, [sheetOpen]);

  const d = tr.data;
  if (!d.hasEpisodes) return null;
  const all = [...d.seasons, ...(d.specials ? [d.specials] : [])];
  // Progress only means something once somebody signed in has marked something: otherwise neutral facts, no "0 of 9", no empty bars.
  const tracking = signedIn && d.started;
  const headline = tracking ? progressHeadline(d, { pending: pending > 0 }) : introHeadline(d, { start: signedIn });
  const openSeason = open === null ? null : all.find((s) => s.season === open) ?? null;

  const listFor = (s: SeasonUI) => (
    <EpisodeList
      season={s}
      episodes={tr.episodes[s.season]}
      state={loading[s.season]}
      prompt={prompt?.season === s.season ? prompt : null}
      onRetry={() => void loadSeason(s.season)}
      onToggle={(e) => setEpisode(s.season, e.episode, !e.watched)}
      onAlso={(p) => {
        setPrompt(null);
        setEpisode(p.season, p.episode, true, true);
      }}
      onDismiss={() => setPrompt(null)}
    />
  );

  return (
    <section ref={section} id="seasons" aria-label="Seasons" className="scroll-mt-24">
      <h2 className="mb-1.5 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">Seasons</h2>
      {headline && (
        <p aria-live="polite" className="mb-3 text-[15px] leading-snug text-fg-2">
          {headline}
        </p>
      )}
      <ul className="border-t border-line">
        {all.map((s) => (
          <li key={s.season} className={`border-b border-line ${s.season === 0 ? "opacity-90" : ""}`}>
            <SeasonRow season={s} open={open === s.season} phone={phone} tracking={tracking} onOpen={() => toggleOpen(s.season)} onMark={(w) => setSeason(s.season, w)} onRate={(q) => void rate(s.season, q)} />
            {open === s.season && !phone && <div className="pb-4 pl-0 min-[701px]:pl-7">{listFor(s)}</div>}
          </li>
        ))}
      </ul>
      {isClient && phone && openSeason &&
        createPortal(
          <>
            <div onClick={() => toggleOpen(openSeason.season)} className="fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)]" />
            <div role="dialog" aria-label={seasonLabel(openSeason.season)} style={theme} className="fixed inset-x-0 bottom-0 z-[60] flex max-h-[88vh] flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]">
              <div className="mx-auto mt-2.5 h-1 w-[38px] flex-none rounded-full bg-line-3" />
              <div className="flex flex-none items-center gap-3 px-[18px] pb-2 pt-3">
                <div className="min-w-0 flex-1">
                  <b className="block text-[17px] font-semibold">{seasonLabel(openSeason.season)}</b>
                  {(tracking || openSeason.upcoming) && <span className="text-[13px] text-fg-3">{seasonStat(openSeason)}</span>}
                </div>
                <MarkButton season={openSeason} onMark={(w) => setSeason(openSeason.season, w)} />
                <button type="button" aria-label="Close" onClick={() => toggleOpen(openSeason.season)} className="btn btn-circle -mr-2 text-fg-2">
                  <Close className="size-5" />
                </button>
              </div>
              {!openSeason.upcoming && openSeason.season > 0 && (
                <div className="flex flex-none items-center gap-3 px-[18px] pb-2">
                  <span className="text-[13px] text-fg-3">Your rating</span>
                  <StarInput value={openSeason.rating} onChange={(q) => void rate(openSeason.season, q)} size={22} label={`Your rating of ${seasonLabel(openSeason.season)}`} />
                  {openSeason.rating ? <span className="num text-[14px] font-semibold">{fmtStars(openSeason.rating)}</span> : null}
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[18px] pb-[calc(18px+env(safe-area-inset-bottom))]">{listFor(openSeason)}</div>
            </div>
          </>,
          document.body,
        )}
      {toast && (
        <div role="alert" className="fixed inset-x-0 bottom-6 z-[80] mx-auto w-fit max-w-[calc(100%-32px)] rounded-full border border-line-3 bg-pop px-5 py-3 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)] max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))]">
          {toast}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── season row ───────────────────────── */

function ProgressBar({ pct, className = "" }: { pct: number; className?: string }) {
  return (
    <span role="presentation" className={`block h-[3px] overflow-hidden rounded-full bg-white/[0.12] ${className}`}>
      <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
    </span>
  );
}

/** "Mark watched" / "Watched ✓": a quiet pill, not a filled button (one filled button per view). */
function MarkButton({ season, onMark }: { season: SeasonUI; onMark: (watched: boolean) => void }) {
  if (season.upcoming) return null;
  return (
    <button
      type="button"
      aria-pressed={season.complete}
      aria-label={season.complete ? `${seasonLabel(season.season)} watched. Mark as not watched` : `Mark ${seasonLabel(season.season)} watched`}
      onClick={() => onMark(!season.complete)}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors ${season.complete ? "border-line-3 bg-white/[0.1] text-fg" : "border-line-2 text-fg-2 hover:border-line-3 hover:bg-white/[0.06] hover:text-fg"}`}
    >
      {season.complete && <Check className="size-3.5" />}
      {season.complete ? "Watched" : "Mark watched"}
    </button>
  );
}

function SeasonRow({ season: s, open, phone, tracking, onOpen, onMark, onRate }: { season: SeasonUI; open: boolean; phone: boolean; tracking: boolean; onOpen: () => void; onMark: (watched: boolean) => void; onRate: (q: number | null) => void }) {
  const year = s.airDate?.slice(0, 4);
  const rateable = !s.upcoming && s.season > 0;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
      <button type="button" aria-expanded={open} onClick={onOpen} className="flex min-w-0 flex-1 basis-[200px] items-center gap-3 rounded-lg text-left outline-offset-4">
        <ChevronRight className={`size-4 shrink-0 text-fg-3 transition-transform ${open && !phone ? "rotate-90" : ""}`} />
        <span className="min-w-0">
          <span className="block text-[16px] leading-snug">
            <b className="font-semibold">{seasonLabel(s.season)}</b>
            <span className="text-fg-3">
              {year && <span className="whitespace-nowrap"> · {year}</span>}
              {s.total > 0 && <span className="whitespace-nowrap"> · {episodeCount(s.total)}</span>}
            </span>
          </span>
          {(tracking || s.upcoming) && <span className="num block text-[13px] leading-snug text-fg-3">{seasonStat(s)}</span>}
        </span>
      </button>
      {tracking && !s.upcoming && <ProgressBar pct={s.pct} className="hidden w-28 min-[701px]:block" />}
      {/* Fixed slots so the bars, stars and buttons line up from row to row. */}
      <span className="hidden w-[118px] items-center gap-2 min-[701px]:flex">
        {rateable && !phone && (
          <>
            <StarInput value={s.rating} onChange={onRate} size={15} label={`Your rating of ${seasonLabel(s.season)}`} />
            <span className="num w-[3ch] text-[13px] font-semibold text-fg-2">{s.rating ? fmtStars(s.rating) : ""}</span>
          </>
        )}
      </span>
      <span className="flex w-[116px] justify-end max-[700px]:w-auto">
        <MarkButton season={s} onMark={onMark} />
      </span>
      {tracking && !s.upcoming && <ProgressBar pct={s.pct} className="w-full min-[701px]:hidden" />}
    </div>
  );
}

/* ───────────────────────── episodes ───────────────────────── */

function EpisodeList({
  season,
  episodes,
  state,
  prompt,
  onRetry,
  onToggle,
  onAlso,
  onDismiss,
}: {
  season: SeasonUI;
  episodes: EpisodeUI[] | undefined;
  state: "loading" | "error" | undefined;
  prompt: Prompt | null;
  onRetry: () => void;
  onToggle: (e: EpisodeUI) => void;
  onAlso: (p: Prompt) => void;
  onDismiss: () => void;
}) {
  if (!episodes) {
    return state === "error" ? (
      <p className="py-3 text-sm text-fg-3">
        Couldn’t load the episodes.{" "}
        <button type="button" onClick={onRetry} className="underline decoration-line-3 underline-offset-[3px] hover:text-fg">
          Try again
        </button>
      </p>
    ) : (
      <div className="space-y-3 py-2" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-[72px] rounded-xl" />
        ))}
      </div>
    );
  }
  if (!episodes.length) return <p className="py-3 text-sm text-fg-3">{season.airDate ? `Episodes will be listed closer to ${fmtShort(season.airDate)}.` : "No episodes are listed yet."}</p>;
  return (
    <ol className="divide-y divide-line">
      {episodes.map((e) => (
        <li key={e.episode} className="py-3.5 first:pt-1">
          <div className="flex items-start gap-3.5">
            <div className="relative aspect-video w-[104px] shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10 min-[701px]:w-[148px]">
              {e.stillPath && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${IMG}/w300${e.stillPath}`} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-snug">
                <span className="num mr-1.5 font-medium text-fg-3">{e.episode}</span>
                {e.name || `Episode ${e.episode}`}
              </p>
              <p className="num mt-0.5 text-[13px] text-fg-3">
                {e.airDate ? (e.aired ? fmtShort(e.airDate) : `Airs ${fmtWeekdayDate(e.airDate)}`) : "Date to be announced"}
                {e.runtime ? ` · ${e.runtime} min` : ""}
              </p>
              {e.overview && <p className="mt-1.5 line-clamp-2 text-[14px] leading-snug text-fg-2">{e.overview}</p>}
            </div>
            <button
              type="button"
              disabled={!e.aired}
              aria-pressed={e.watched}
              aria-label={e.aired ? (e.watched ? `Episode ${e.episode} watched. Mark as not watched` : `Mark episode ${e.episode} watched`) : `Episode ${e.episode} hasn’t aired yet`}
              title={e.aired ? undefined : "Not aired yet"}
              onClick={() => onToggle(e)}
              className={`grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] transition-colors ${e.watched ? "border-accent bg-accent text-on-accent" : "border-line-3 text-transparent hover:border-fg-2 hover:text-fg-3"} disabled:cursor-not-allowed disabled:border-dashed disabled:opacity-40 disabled:hover:border-line-3 disabled:hover:text-transparent`}
            >
              <Check className="size-4" />
            </button>
          </div>
          {prompt?.episode === e.episode && (
            <p role="status" className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-fg-2">
              <span>{prompt.text}</span>
              <button type="button" onClick={() => onAlso(prompt)} className="font-semibold text-fg underline decoration-line-3 underline-offset-[3px] hover:decoration-fg">
                Mark them
              </button>
              <button type="button" onClick={onDismiss} className="text-fg-3 hover:text-fg">
                Not now
              </button>
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
