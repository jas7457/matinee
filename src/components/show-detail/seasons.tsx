"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Sheet, usePhone } from "../sheet";
import { consumePendingFromUrl } from "@/lib/pending-action";
import { loadSeasonAction, markEpisodeAction, markSeasonAction, rateEpisodeAction, rateSeasonAction, reviewEpisodeAction, reviewSeasonAction } from "@/app/tv-actions";
import type { Shelf } from "@/lib/shelves";
import { titleKey } from "@/lib/title-key";
import {
  applyEpisode,
  applyEpisodeTake,
  applyRating,
  applySeason,
  applySeasonTake,
  earlierPrompt,
  episodeControl,
  episodeCount,
  introHeadline,
  parsePendingSeasonAction,
  progressHeadline,
  reconcile,
  reviewCountText,
  seasonLabel,
  seasonStat,
  toTrackingData,
  watchedTotal,
  type EpisodeUI,
  type ReviewVisibility,
  type SeasonUI,
  type Tracking,
  type TrackingData,
} from "@/lib/tv-ui";
import { fmtShort } from "@/lib/format";
import { fmtStars } from "@/lib/limits";
import { Check, ChevronRight, Close, Eye, Pencil, StarFilled, StarOutline } from "../icons";
import { StarInput } from "../star-rating";
import { useTitles } from "../titles-provider";
import { REVIEWS_HIDDEN_TEXT } from "@/lib/hide-ratings";
import { EpisodeImdb, SeasonImdbAvg } from "./imdb-rating";
import { TakePanel } from "./take-panel";

const IMG = "https://image.tmdb.org/t/p";

/** The show page sets its per-poster palette as CSS variables on a wrapper; a portaled sheet is outside it, so it carries them over. */
const THEME_VARS = ["--bg", "--pop", "--s1", "--s2", "--s3", "--line", "--line-2", "--line-3", "--accent", "--accent-hi", "--on-accent", "--heading", "--fg", "--fg-2", "--fg-3"];

type Prompt = { season: number; episode: number; text: string };
/** The rating / review editor that is open (one at a time): a season (`episode: null`) or an episode; `edit` = opened to write. */
type Panel = { season: number; episode: number | null; edit: boolean };

/**
 * The show page's "Seasons" section: overall progress, one row per season (progress, your rating, "Mark watched"), and the season's
 * episodes with a check-off each. Everything is optimistic (the check flips at once; the server's answer replaces the numbers and moves the
 * hero's shelf button when the shelf changed) and reverts with a message if the server refuses. Signed out the controls are all there:
 * using one goes to sign-in and finishes the action afterwards (`?do=ep.2.5`). The season being looked at lives in the URL (`?season=2`);
 * on a phone it opens as a bottom sheet.
 */
export function SeasonsSection({ initial, initialSeason, initialEpisodes, defaultVisibility = "friends" }: { initial: TrackingData; initialSeason: number | null; initialEpisodes: Record<number, EpisodeUI[]>; defaultVisibility?: ReviewVisibility }) {
  const titles = useTitles();
  const router = useRouter();
  const phone = usePhone();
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
  const [panel, setPanel] = useState<Panel | null>(null);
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
    async (optimistic: (t: Tracking) => Tracking, call: () => Promise<Awaited<ReturnType<typeof markEpisodeAction>>>): Promise<boolean> => {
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
      return res.ok;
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

  /** Rate an episode (quarter stars) or clear it. Rating marks it watched. */
  const rateEp = useCallback(
    (season: number, episode: number, q: number | null) => {
      if (!signedIn) return signIn(q ? `rate-ep.${season}.${episode}.${q}` : `review-ep.${season}.${episode}`);
      const cur = trRef.current;
      const optimistic = (t: Tracking) => applyEpisodeTake(q === null ? t : applyEpisode(noLongerAssumed(t), { season, episode, watched: true }), season, episode, { rating: q });
      void commit(optimistic, q === null ? () => rateEpisodeAction({ showId, season, episode, rating: q }) : withMaterialize(cur.data, () => rateEpisodeAction({ showId, season, episode, rating: q })));
    },
    [signedIn, signIn, commit, withMaterialize, showId],
  );

  /** Save (or, empty, delete) the review of an episode; writing one marks it watched. Resolves true when saved. */
  const reviewEp = useCallback(
    (season: number, episode: number, text: string, visibility: ReviewVisibility): Promise<boolean> => {
      const cur = trRef.current;
      const clean = text.trim();
      const optimistic = (t: Tracking) => applyEpisodeTake(clean ? applyEpisode(noLongerAssumed(t), { season, episode, watched: true }) : t, season, episode, { review: clean || null, reviewVisibility: visibility });
      const call = () => reviewEpisodeAction({ showId, season, episode, text, visibility });
      return commit(optimistic, clean ? withMaterialize(cur.data, call) : call);
    },
    [commit, withMaterialize, showId],
  );

  /** Save (or, empty, delete) the review of a season. */
  const reviewSeasonFn = useCallback(
    async (season: number, text: string, visibility: ReviewVisibility): Promise<boolean> => {
      const before = trRef.current;
      const clean = text.trim();
      put((t) => applySeasonTake(t, season, { review: clean || null, reviewVisibility: visibility }));
      const r = await reviewSeasonAction({ showId, season, text, visibility }).catch(() => null);
      if (r?.ok) return true;
      put((t) => applySeasonTake(t, season, { review: before.data.seasons.concat(before.data.specials ?? []).find((x) => x.season === season)?.review ?? null }));
      setToast(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
      return false;
    },
    [put, showId],
  );

  /** Open the rating / review editor of a season or an episode (a second click closes it). */
  const togglePanel = (season: number, episode: number | null, edit: boolean) => setPanel((p) => (p && p.season === season && p.episode === episode && p.edit === edit ? null : { season, episode, edit }));

  // Back from sign-in: finish what the visitor clicked (once), then clean the URL.
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !signedIn) return;
    const { ours, action: p } = consumePendingFromUrl(parsePendingSeasonAction);
    if (!ours) return;
    done.current = true;
    if (!p) return;
    void (async () => {
      setOpen(p.season);
      setSeasonParam(p.season);
      await loadSeason(p.season);
      if (p.verb === "ep") setEpisode(p.season, p.episode, true);
      else if (p.verb === "season") setSeason(p.season, true);
      else if (p.verb === "rate-ep") rateEp(p.season, p.episode, p.rating);
      else if (p.verb === "review-ep") setPanel({ season: p.season, episode: p.episode, edit: true });
      else if (p.verb === "review-season") setPanel({ season: p.season, episode: null, edit: true });
      else void rate(p.season, p.rating);
    })();
  }, [signedIn, loadSeason, setEpisode, setSeason, rate, rateEp, setSeasonParam]);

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

  const upNext = signedIn && pending === 0 ? d.upNext : null;
  const listFor = (s: SeasonUI) => (
    <EpisodeList
      season={s}
      episodes={tr.episodes[s.season]}
      state={loading[s.season]}
      prompt={prompt?.season === s.season ? prompt : null}
      upNext={upNext}
      showId={showId}
      defaultVisibility={defaultVisibility}
      panel={panel?.season === s.season && panel.episode !== null ? { episode: panel.episode, edit: panel.edit } : null}
      onRetry={() => void loadSeason(s.season)}
      onToggle={(e) => setEpisode(s.season, e.episode, !e.watched)}
      onAlso={(p) => {
        setPrompt(null);
        setEpisode(p.season, p.episode, true, true);
      }}
      onDismiss={() => setPrompt(null)}
      onRate={(e, q) => rateEp(s.season, e.episode, q)}
      onPanel={(e, edit) => {
        if (!signedIn && edit) return signIn(`review-ep.${s.season}.${e.episode}`);
        togglePanel(s.season, e.episode, edit);
      }}
      onReview={(e, text, vis) => reviewEp(s.season, e.episode, text, vis)}
    />
  );

  /** The season's own rating / review editor (and what others wrote). */
  const seasonPanel = (s: SeasonUI) =>
    panel?.season === s.season && panel.episode === null ? (
      <TakePanel
        key={`s${s.season}-${panel.edit}`}
        what={seasonLabel(s.season)}
        showId={showId}
        season={s.season}
        review={s.review ?? null}
        visibility={s.reviewVisibility}
        defaultVisibility={defaultVisibility}
        othersCount={s.reviews?.total ?? 0}
        startEditing={panel.edit}
        onSave={(text, vis) => reviewSeasonFn(s.season, text, vis)}
        onClose={() => setPanel(null)}
      />
    ) : null;
  const openSeasonPanel = (s: SeasonUI) => {
    if (!signedIn) return signIn(`review-season.${s.season}`);
    togglePanel(s.season, null, !(s.reviews?.total) );
  };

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
            <SeasonRow season={s} open={open === s.season} phone={phone} tracking={tracking} onOpen={() => toggleOpen(s.season)} onMark={(w) => setSeason(s.season, w)} onRate={(q) => void rate(s.season, q)} onReviews={() => openSeasonPanel(s)} />
            {!phone && seasonPanel(s) && <div className="pb-3 min-[701px]:pl-7">{seasonPanel(s)}</div>}
            {open === s.season && !phone && <div className="pb-4 pl-0 min-[701px]:pl-7">{listFor(s)}</div>}
          </li>
        ))}
      </ul>
      {titles?.hideRatings && <p className="mt-3 text-[13px] text-fg-3">{REVIEWS_HIDDEN_TEXT}</p>}
      {phone && openSeason && (
        <Sheet
          label={seasonLabel(openSeason.season)}
          onClose={() => toggleOpen(openSeason.season)}
          style={theme}
          bodyClassName="px-[18px]"
          header={
            <>
              <div className="flex items-center gap-3 px-[18px] pb-2 pt-1">
                <div className="min-w-0 flex-1">
                  <b className="block text-[17px] font-semibold">{seasonLabel(openSeason.season)}</b>
                  <SeasonStatLine season={openSeason} tracking={tracking} friends={false} className="block text-[13px] leading-snug text-fg-3" />
                </div>
                <MarkButton season={openSeason} short onMark={(w) => setSeason(openSeason.season, w)} />
                <button type="button" aria-label="Close" onClick={() => toggleOpen(openSeason.season)} className="btn btn-circle -mr-2 size-11 text-fg-2">
                  <Close className="size-5" />
                </button>
              </div>
              {!openSeason.upcoming && openSeason.season > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-[18px] pb-2">
                  <span className="text-[13px] text-fg-3">Your rating</span>
                  <StarInput value={openSeason.rating} onChange={(q) => void rate(openSeason.season, q)} size={24} label={`Your rating of ${seasonLabel(openSeason.season)}`} />
                  {openSeason.rating ? <span className="num text-[14px] font-semibold">{fmtStars(openSeason.rating)}</span> : null}
                  <ReviewButton season={openSeason} onClick={() => openSeasonPanel(openSeason)} />
                </div>
              )}
            </>
          }
        >
          {seasonPanel(openSeason) && <div className="pb-3">{seasonPanel(openSeason)}</div>}
          {listFor(openSeason)}
        </Sheet>
      )}
      {toast && (
        <div role="alert" className="fixed inset-x-0 bottom-6 z-[80] mx-auto w-fit max-w-[calc(100%-32px)] rounded-full border border-line-3 bg-pop px-5 py-3 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)] max-[700px]:bottom-[calc(var(--tabbar-h)+12px)]">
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

/** "Mark season watched" / "✓ Season watched": a labeled pill (`short`: "Mark watched" / "✓ Watched", inside the phone sheet where the season is already named). */
function MarkButton({ season, onMark, short = false }: { season: SeasonUI; onMark: (watched: boolean) => void; short?: boolean }) {
  if (season.upcoming) return null;
  const word = short ? "" : "season ";
  return (
    <button
      type="button"
      aria-pressed={season.complete}
      aria-label={season.complete ? `${seasonLabel(season.season)} watched. Mark as not watched` : `Mark ${seasonLabel(season.season)} watched`}
      onClick={() => onMark(!season.complete)}
      className={`hit press inline-flex h-8 max-[700px]:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors ${season.complete ? "border-accent/70 bg-accent/[0.16] text-fg" : "border-line-2 text-fg-2 hover:border-line-3 hover:bg-white/[0.06] hover:text-fg"}`}
    >
      {season.complete ? <Check className="size-3.5 text-accent" /> : <Eye className="size-3.5" />}
      {season.complete ? `${short ? "Watched" : "Season watched"}` : `Mark ${word}watched`}
    </button>
  );
}

/** "✎ Review" / "✎ Your review" / "✎ 2 friend reviews": opens the editor + what others wrote. */
function ReviewButton({ season, onClick }: { season: SeasonUI; onClick: () => void }) {
  const text = season.reviews?.total ? reviewCountText(season.reviews) : season.review ? "Your review" : "Review";
  return (
    <button type="button" onClick={onClick} className="hit press inline-flex h-8 max-[700px]:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] text-fg-3 transition-colors hover:bg-white/[0.08] hover:text-fg">
      <Pencil className="size-3.5" />
      {text}
    </button>
  );
}

/** The small line under a season's name: "4 of 10 watched · 3 to air · Friends’ average 4★ · [IMDb] avg 8.6" (only the parts that apply; nothing when none do). */
function SeasonStatLine({ season: s, tracking, friends = true, className }: { season: SeasonUI; tracking: boolean; friends?: boolean; className: string }) {
  const parts: React.ReactNode[] = [];
  if (tracking || s.upcoming) parts.push(seasonStat(s));
  if (friends && s.friendAvg) parts.push(`Friends’ average ${s.friendAvg.stars}★`);
  if (!s.upcoming && s.imdbAvg) parts.push(<SeasonImdbAvg key="imdb" avg={s.imdbAvg} />);
  if (!parts.length) return null;
  return (
    <span className={className}>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {p}
        </span>
      ))}
    </span>
  );
}

function SeasonRow({ season: s, open, phone, tracking, onOpen, onMark, onRate, onReviews }: { season: SeasonUI; open: boolean; phone: boolean; tracking: boolean; onOpen: () => void; onMark: (watched: boolean) => void; onRate: (q: number | null) => void; onReviews: () => void }) {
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
          <SeasonStatLine season={s} tracking={tracking} className="num block text-[13px] leading-snug text-fg-3" />
        </span>
      </button>
      <div className="flex items-center gap-x-3.5 max-[700px]:contents min-[701px]:ml-auto min-[701px]:shrink-0">
        {tracking && !s.upcoming && <ProgressBar pct={s.pct} className="hidden w-20 min-[1180px]:block" />}
        {/* Fixed slots so the bars, stars and buttons line up from row to row. */}
        <span className="hidden w-[118px] items-center gap-2 min-[701px]:flex">
          {rateable && !phone && (
            <>
              <StarInput value={s.rating} onChange={onRate} size={15} label={`Your rating of ${seasonLabel(s.season)}`} />
              <span className="num w-[3ch] text-[13px] font-semibold text-fg-2">{s.rating ? fmtStars(s.rating) : ""}</span>
            </>
          )}
        </span>
        {rateable && !phone && (
          <span className="hidden w-[132px] min-[701px]:block">
            <ReviewButton season={s} onClick={onReviews} />
          </span>
        )}
        <span className="flex min-[701px]:w-[158px] min-[701px]:justify-end">
          <MarkButton season={s} onMark={onMark} />
        </span>
      </div>
      {tracking && !s.upcoming && <ProgressBar pct={s.pct} className="w-full min-[701px]:hidden" />}
      {rateable && phone && (
        <span className="w-full min-[701px]:hidden">
          <ReviewButton season={s} onClick={onReviews} />
        </span>
      )}
    </div>
  );
}

/* ───────────────────────── episodes ───────────────────────── */

type EpisodeApi = {
  season: SeasonUI;
  episodes: EpisodeUI[] | undefined;
  state: "loading" | "error" | undefined;
  prompt: Prompt | null;
  /** The next unwatched aired episode (the server's answer; null while a change is waiting). */
  upNext: { season: number; episode: number } | null;
  showId: number;
  defaultVisibility: ReviewVisibility;
  /** The open rating / review editor of this season's episodes. */
  panel: { episode: number; edit: boolean } | null;
  onRetry: () => void;
  onToggle: (e: EpisodeUI) => void;
  onAlso: (p: Prompt) => void;
  onDismiss: () => void;
  onRate: (e: EpisodeUI, q: number | null) => void;
  onPanel: (e: EpisodeUI, edit: boolean) => void;
  onReview: (e: EpisodeUI, text: string, vis: ReviewVisibility) => Promise<boolean>;
};

/** The quiet text buttons next to the watched pill ("★ Rate", "✎ Review", "2 friend reviews"). */
const QUIET = "hit press inline-flex h-8 max-[700px]:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] text-fg-3 transition-colors hover:bg-white/[0.08] hover:text-fg";

/** "Mark watched" (outlined) / "✓ Watched" (filled accent; hover or focus offers "Unmark"). */
function WatchedPill({ e, onToggle }: { e: EpisodeUI; onToggle: () => void }) {
  const watched = e.watched;
  return (
    <button
      type="button"
      aria-pressed={watched}
      aria-label={watched ? `Episode ${e.episode} watched. Unmark` : `Mark episode ${e.episode} watched`}
      onClick={onToggle}
      className={`hit press group inline-flex h-8 max-[700px]:h-9 min-w-[128px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition-colors ${watched ? "border-accent bg-accent text-on-accent hover:bg-accent-hi" : "border-line-3 text-fg-2 hover:border-fg-3 hover:bg-white/[0.08] hover:text-fg"}`}
    >
      {watched ? (
        <>
          <Check className="size-3.5" />
          <span className="group-hover:hidden group-focus-visible:hidden">Watched</span>
          <span className="hidden group-hover:inline group-focus-visible:inline">Unmark</span>
        </>
      ) : (
        <>
          <Eye className="size-3.5" />
          Mark watched
        </>
      )}
    </button>
  );
}

function EpisodeList(api: EpisodeApi) {
  const { season, episodes, state, prompt, upNext, panel } = api;
  if (!episodes) {
    return state === "error" ? (
      <p className="py-3 text-sm text-fg-3">
        Couldn’t load the episodes.{" "}
        <button type="button" onClick={api.onRetry} className="underline decoration-line-3 underline-offset-[3px] hover:text-fg">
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
      {episodes.map((e) => {
        const control = episodeControl(e);
        const isNext = upNext?.season === e.season && upNext.episode === e.episode;
        const mine = e.rating ?? null;
        const others = e.reviews?.total ?? 0;
        const open = panel?.episode === e.episode ? panel : null;
        const what = `${e.season === 0 ? "Special" : `S${e.season}`} E${e.episode}`;
        return (
          <li key={e.episode} id={`ep-${e.season}-${e.episode}`} data-watched={e.watched ? "" : undefined} className="py-3.5 first:pt-1">
            <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3.5 gap-y-2.5 min-[701px]:grid-cols-[148px_minmax(0,1fr)]">
              <div className="relative aspect-video overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
                {e.stillPath && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`${IMG}/w300${e.stillPath}`} alt="" loading="lazy" decoding="async" className={`size-full object-cover transition-opacity ${e.watched ? "opacity-60" : ""}`} />
                )}
                {e.watched && (
                  <span aria-hidden className="absolute bottom-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-accent text-on-accent shadow-[0_1px_6px_rgb(0_0_0/0.5)]">
                    <Check className="size-3" />
                  </span>
                )}
              </div>
              <div className={`min-w-0 ${e.watched ? "opacity-75" : ""}`}>
                <p className="text-[15px] font-semibold leading-snug">
                  <span className="num mr-1.5 font-medium text-fg-3">{e.episode}</span>
                  {e.name || `Episode ${e.episode}`}
                  {isNext && <span className="ml-2 inline-block rounded-full border border-accent/50 px-2 py-0.5 align-[2px] text-[11px] font-medium leading-none text-accent">Up next</span>}
                </p>
                <p className="num mt-0.5 text-[13px] text-fg-3">
                  {control.kind === "unaired" ? control.text : e.airDate ? fmtShort(e.airDate) : "Date to be announced"}
                  {e.runtime ? ` · ${e.runtime} min` : ""}
                  {e.imdbRating ? (
                    <>
                      {" · "}
                      <EpisodeImdb rating={e.imdbRating} imdbId={e.imdbId} label={what} />
                    </>
                  ) : null}
                </p>
                {e.overview && <p className="mt-1.5 line-clamp-2 text-[14px] leading-snug text-fg-2">{e.overview}</p>}
              </div>
              {control.kind !== "unaired" && (
                <div className="col-span-2 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 min-[701px]:col-span-1 min-[701px]:col-start-2">
                  <WatchedPill e={e} onToggle={() => api.onToggle(e)} />
                  <button type="button" aria-expanded={!!open && !open.edit} onClick={() => api.onPanel(e, false)} className={QUIET} aria-label={mine ? `Your rating of ${what}: ${fmtStars(mine)} stars` : `Rate ${what}`}>
                    {mine ? <StarFilled className="size-3.5 text-[#ffc233]" /> : <StarOutline className="size-3.5" />}
                    {mine ? <span className="num font-semibold text-fg-2">{fmtStars(mine)}</span> : "Rate"}
                  </button>
                  <button type="button" aria-expanded={!!open?.edit} onClick={() => api.onPanel(e, true)} className={QUIET} aria-label={e.review ? `Edit your review of ${what}` : `Review ${what}`}>
                    <Pencil className="size-3.5" />
                    {e.review ? "Your review" : "Review"}
                  </button>
                  {e.reviews && others > 0 && (
                    <button type="button" onClick={() => api.onPanel(e, false)} className={QUIET}>
                      {reviewCountText(e.reviews)}
                    </button>
                  )}
                </div>
              )}
            </div>
            {prompt?.episode === e.episode && (
              <p role="status" className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-fg-2">
                <span>{prompt.text}</span>
                <button type="button" onClick={() => api.onAlso(prompt)} className="font-semibold text-fg underline decoration-line-3 underline-offset-[3px] hover:decoration-fg">
                  Mark them
                </button>
                <button type="button" onClick={api.onDismiss} className="text-fg-3 hover:text-fg">
                  Not now
                </button>
              </p>
            )}
            {open && (
              <div className="min-[701px]:ml-[162px]">
                <TakePanel
                  key={`${e.episode}-${open.edit}`}
                  what={what}
                  showId={api.showId}
                  season={e.season}
                  episode={e.episode}
                  rating={{ value: mine, onChange: (q) => api.onRate(e, q) }}
                  review={e.review ?? null}
                  visibility={e.reviewVisibility}
                  defaultVisibility={api.defaultVisibility}
                  othersCount={others}
                  startEditing={open.edit}
                  onSave={(text, vis) => api.onReview(e, text, vis)}
                  onClose={() => api.onPanel(e, open.edit)}
                />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
