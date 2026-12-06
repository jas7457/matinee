"use client";

import { useState } from "react";
import { SHOW_LENGTH_PRESETS, SHOW_STATUSES, showSortsFor } from "@/lib/show-filters";
import { LEN_MAX, LEN_MIN, LENGTH_PRESETS, lengthLabel, parseLen, formatReleased, parseReleased, releasedPresets, RELEASED_MIN_YEAR, resolveReleased, sortsFor, WATCH_TYPES } from "@/lib/movie-filters";
import { langName, todayUS } from "@/lib/format";
import { Check, CheckMark, Search } from "../icons";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "../score-icons";
import { ServiceLogo } from "../service-logo";
import { type ThresholdKey, useFilters } from "../filters-provider";
import { BRAND_ON, brandStyle, tickColor } from "./brand";
import { CheckRow, MinSlider, PopBody, PopHead, Segmented } from "./popover-parts";

export type MenuName = "services" | "status" | "more" | "genre" | "language" | "released" | "length" | "scores" | "how" | "sort" | "save";

export function MoreServices() {
  const { options, csv, toggle, set } = useFilters();
  const [q, setQ] = useState("");
  const selected = csv("services");
  const others = options.services.filter((s) => !s.isFeatured);
  // Selected services that no longer exist (renamed, old link) still filter: show them so they can be removed.
  const known = new Set(options.services.map((s) => s.key));
  const unknown = selected.filter((k) => !known.has(k)).map((k) => ({ key: k, name: k, logoPath: null, isFeatured: false, brandColor: null, matchCount: 0 }));
  const list = [...unknown, ...others];
  const needle = q.trim().toLowerCase();
  const shown = needle ? list.filter((s) => s.name.toLowerCase().includes(needle)) : list;
  const featured = new Set(options.services.filter((s) => s.isFeatured).map((s) => s.key));
  const anyOther = selected.some((k) => !featured.has(k));
  return (
    <>
      <PopHead title="More services" onClear={anyOther ? () => set("services", selected.filter((k) => featured.has(k)).join(",")) : undefined} />
      <PopBody>
        <label className="relative mb-3 mt-0.5 block">
          <Search className="absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-fg-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${list.length} services`}
            aria-label="Search services"
            autoComplete="off"
            className="h-[38px] w-full rounded-[11px] border border-line-2 bg-bg pl-[34px] pr-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          {shown.map((s) => {
            const on = selected.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggle("services", selected, s.key)}
                style={brandStyle(s.brandColor)}
                className={`relative flex min-w-0 items-center gap-2.5 rounded-[13px] border py-[7px] pl-[7px] pr-2.5 text-left text-sm font-medium transition-colors ${on ? BRAND_ON : "border-line bg-s2 hover:border-line-2 hover:bg-s3"}`}
              >
                <ServiceLogo name={s.name} logoPath={s.logoPath} className="size-8 rounded-[9px]" />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <i style={{ color: tickColor(s.brandColor) }} className={`grid size-[18px] shrink-0 place-items-center rounded-full bg-[var(--brand)] transition-transform ${on ? "scale-100" : "scale-0"}`}>
                  <Check className="size-3" />
                </i>
              </button>
            );
          })}
        </div>
        {shown.length === 0 && <p className="py-6 text-center text-sm text-fg-3">No service matches “{q}”.</p>}
      </PopBody>
    </>
  );
}

/**
 * The compact Services filter (signed in with saved services): my saved services checked at the top, an "All services" option,
 * then every other service (featured first, searchable) that can be added for this view only. Changes go to the URL as before;
 * "Save as default" (in the filter bar) keeps them.
 */
export function ServicesPop() {
  const { options, csv, toggle, set, savedServices } = useFilters();
  const [q, setQ] = useState("");
  const selected = csv("services");
  const savedSet = new Set(savedServices);
  const byKey = new Map(options.services.map((s) => [s.key, s]));
  const unknown = (k: string) => ({ key: k, name: k, logoPath: null, isFeatured: false, brandColor: null, matchCount: 0 });
  const mine = savedServices.map((k) => byKey.get(k) ?? unknown(k));
  // Services picked for this view that are neither saved nor in the catalog (an old link) stay visible so they can be removed.
  const stray = selected.filter((k) => !savedSet.has(k) && !byKey.has(k)).map(unknown);
  const others = [...stray, ...options.services.filter((s) => !savedSet.has(s.key)).sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured))];
  const needle = q.trim().toLowerCase();
  const match = <T extends { name: string }>(list: T[]) => (needle ? list.filter((s) => s.name.toLowerCase().includes(needle)) : list);
  const shownMine = match(mine);
  const shownOthers = match(others);
  const sameAsSaved = selected.length === savedServices.length && selected.every((k) => savedSet.has(k));
  const tile = (s: (typeof mine)[number]) => {
    const on = selected.includes(s.key);
    return (
      <button
        key={s.key}
        type="button"
        aria-pressed={on}
        onClick={() => toggle("services", selected, s.key)}
        style={brandStyle(s.brandColor)}
        className={`relative flex min-w-0 items-center gap-2.5 rounded-[13px] border py-[7px] pl-[7px] pr-2.5 text-left text-sm font-medium transition-colors ${on ? BRAND_ON : "border-line bg-s2 hover:border-line-2 hover:bg-s3"}`}
      >
        <ServiceLogo name={s.name} logoPath={s.logoPath} className="size-8 rounded-[9px]" />
        <span className="min-w-0 flex-1 truncate">{s.name}</span>
        <i style={{ color: tickColor(s.brandColor) }} className={`grid size-[18px] shrink-0 place-items-center rounded-full bg-[var(--brand)] transition-transform ${on ? "scale-100" : "scale-0"}`}>
          <Check className="size-3" />
        </i>
      </button>
    );
  };
  return (
    <>
      <PopHead title="Services" clearLabel="Reset" onClear={!sameAsSaved ? () => set("services", savedServices.join(",")) : undefined} />
      <PopBody>
        <p className="mb-3 text-[13px] leading-snug text-fg-3">For this view only. “Save as default” in the filter bar keeps your choice.</p>
        <div className="grid gap-0.5">
          <CheckRow on={selected.length === 0} onClick={() => set("services", null)} label="All services" hint="Everything, whatever you pay for" />
        </div>
        {shownMine.length > 0 && (
          <>
            <h3 className="mb-2 mt-4 text-[13px] font-semibold text-fg-2">My services</h3>
            <div className="grid grid-cols-2 gap-2">{shownMine.map(tile)}</div>
          </>
        )}
        <h3 className="mb-2 mt-4 text-[13px] font-semibold text-fg-2">Add for now</h3>
        <label className="relative mb-3 block">
          <Search className="absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-fg-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${options.services.length} services`}
            aria-label="Search services"
            autoComplete="off"
            className="h-[38px] w-full rounded-[11px] border border-line-2 bg-bg pl-[34px] pr-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">{shownOthers.map(tile)}</div>
        {shownMine.length === 0 && shownOthers.length === 0 && <p className="py-6 text-center text-sm text-fg-3">No service matches “{q}”.</p>}
      </PopBody>
    </>
  );
}

export function GenrePop() {
  const { options, csv, toggle, set, scope } = useFilters();
  const genres = csv("genres");
  return (
    <>
      <PopHead title="Genre" onClear={genres.length ? () => set("genres", null) : undefined} />
      <PopBody>
        <p className="mb-3 text-[13px] leading-snug text-fg-3">{scope === "tv" ? "Shows" : "Movies"} with any of the genres you pick.</p>
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
          {options.genres.map((g) => (
            <CheckRow key={g.id} on={genres.includes(String(g.id))} onClick={() => toggle("genres", genres, String(g.id))} label={g.name} count={g.movieCount} />
          ))}
        </div>
      </PopBody>
    </>
  );
}

export function LanguagePop() {
  const { options, languages, toggleLang, set, clear, scope } = useFilters();
  const isDefault = languages.length === 1 && languages[0] === "en";
  return (
    <>
      <PopHead title="Original language" clearLabel="Reset" onClear={!isDefault ? () => clear(["lang"]) : undefined} />
      <PopBody>
        <p className="mb-3 text-[13px] leading-snug text-fg-3">Only {scope === "tv" ? "shows" : "movies"} originally made in a ticked language are shown. English is on by default.</p>
        <div className="grid gap-0.5">
          <CheckRow on={languages.length === 0} onClick={() => set("lang", "all")} label="Any language" />
          {options.languages.map((l) => (
            <CheckRow key={l.code} on={languages.includes(l.code)} onClick={() => toggleLang(l.code)} label={langName(l.code)} count={l.count} tag={l.code === "en" ? "Default" : undefined} />
          ))}
        </div>
      </PopBody>
    </>
  );
}

/** "Released": the year of a movie's first US release. Any year, presets (This year, Last 5 years) and a custom range (from / to year). */
export function ReleasedPop() {
  const { params, set, clear, changed, scope } = useFilters();
  const thisYear = Number(todayUS().slice(0, 4));
  const spec = parseReleased(params.released);
  const range = resolveReleased(spec, thisYear);
  const presets = releasedPresets(thisYear);
  const years = Array.from({ length: thisYear - RELEASED_MIN_YEAR + 1 }, (_, i) => thisYear - i);
  const pick = (from: number, to: number | null) => set("released", formatReleased(parseReleased(formatReleased({ kind: "range", from, to }))));
  const selectCls = "h-[38px] w-full rounded-[11px] border border-line-2 bg-bg px-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none";
  const rows = [{ key: "all", label: "Any year", value: "all", hint: `The whole catalog, back to ${RELEASED_MIN_YEAR}` }, ...presets];
  return (
    <>
      <PopHead title="Released" clearLabel="Reset" onClear={changed("released") ? () => clear(["released"]) : undefined} />
      <PopBody>
        <p className="mb-2.5 text-[13px] leading-snug text-fg-3">{scope === "tv" ? "The year a show first aired." : "The year of a movie’s first release in your country (in theaters, or digital / physical when it skipped theaters)."}</p>
        <div role="radiogroup" aria-label="Released" className="grid gap-0.5">
          {rows.map((p) => {
            const on = spec.kind === p.key;
            return (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("released", p.value)}
                className={`flex items-center gap-2.5 rounded-[11px] px-3 py-2.5 text-left transition-colors hover:bg-s3 ${on ? "bg-s3" : ""}`}
              >
                <span className="min-w-0 flex-1">
                  <span className={`block text-[15px] ${on ? "font-semibold" : ""}`}>{p.label}</span>
                  <span className="block text-xs text-fg-3">{p.hint}</span>
                </span>
                {on && <CheckMark className="size-4 text-fg" />}
              </button>
            );
          })}
        </div>
        <div className={`mt-3 rounded-[13px] border p-3 ${spec.kind === "range" ? "border-accent/55 bg-accent/10" : "border-line"}`}>
          <b className="mb-2 block text-sm font-semibold">Custom range</b>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="mb-1 block text-xs text-fg-3">From</span>
              <select aria-label="Released from year" value={range.from ?? RELEASED_MIN_YEAR} onChange={(e) => pick(Number(e.target.value), range.to)} className={selectCls}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fg-3">To</span>
              <select aria-label="Released to year" value={range.to ?? ""} onChange={(e) => pick(range.from ?? RELEASED_MIN_YEAR, e.target.value ? Number(e.target.value) : null)} className={selectCls}>
                <option value="">Now</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </PopBody>
    </>
  );
}

/** "Length": the longest runtime you have time for. Presets plus a custom maximum in minutes. */
export function LengthPop() {
  const { params, set, scope } = useFilters();
  const tv = scope === "tv";
  const presets: readonly number[] = tv ? SHOW_LENGTH_PRESETS : LENGTH_PRESETS;
  const max = parseLen(params.len);
  const custom = max !== null && !presets.includes(max);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = parseLen(draft);
    set("len", n === null ? null : String(n));
    setDraft(null);
  };
  return (
    <>
      <PopHead title="Length" onClear={max !== null ? () => set("len", null) : undefined} />
      <PopBody>
        <p className="mb-2.5 text-[13px] leading-snug text-fg-3">{tv ? "Only shows whose episodes fit in the time you have. Shows with no known episode length are left out while a length is set." : "Only movies that fit in the time you have. Movies with no known runtime are left out while a length is set."}</p>
        <div role="radiogroup" aria-label="Length" className="grid gap-0.5">
          {presets.map((m) => {
            const on = max === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("len", on ? null : String(m))}
                className={`flex items-center gap-2.5 rounded-[11px] px-3 py-2.5 text-left text-[15px] transition-colors hover:bg-s3 ${on ? "bg-s3 font-semibold" : ""}`}
              >
                <span className="flex-1">{tv ? `${m} min or less` : lengthLabel(m)}</span>
                {on && <CheckMark className="size-4 text-fg" />}
              </button>
            );
          })}
        </div>
        <div className={`mt-3 rounded-[13px] border p-3 ${custom ? "border-accent/55 bg-accent/10" : "border-line"}`}>
          <label className="block">
            <b className="mb-2 block text-sm font-semibold">Custom maximum</b>
            <span className="flex items-center gap-2.5">
              <input
                type="number"
                inputMode="numeric"
                min={LEN_MIN}
                max={LEN_MAX}
                step={5}
                placeholder="e.g. 100"
                aria-label="Longest runtime in minutes"
                value={draft ?? (custom ? String(max) : "")}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                className="h-[38px] w-28 rounded-[11px] border border-line-2 bg-bg px-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
              />
              <span className="text-sm text-fg-3">minutes</span>
            </span>
          </label>
        </div>
      </PopBody>
    </>
  );
}

const SLIDERS = [
  { param: "rt", label: "Tomatometer", max: 95, step: 5, icon: <TomatoIcon fresh /> },
  { param: "pop", label: "Popcornmeter", max: 95, step: 5, icon: <PopcornIcon full /> },
  { param: "imdb", label: "IMDb rating", max: 9, step: 0.5, icon: <ImdbIcon className="h-[15px] w-[30px]" /> },
] as const;

const TRUST: { key: ThresholdKey; label: string; icon: React.ReactNode; opts: number[] }[] = [
  { key: "critics", label: "Critic reviews", icon: <TomatoIcon fresh />, opts: [0, 5, 10, 20, 50, 100] },
  { key: "audience", label: "Audience ratings", icon: <PopcornIcon full />, opts: [0, 100, 250, 500, 1000, 2500] },
  { key: "votes", label: "IMDb votes", icon: <ImdbIcon className="h-[15px] w-[30px]" />, opts: [0, 500, 1000, 5000, 10000] },
];
const kfmt = (n: number) => (n >= 1000 ? `${n / 1000}K` : String(n));

export function ScoresPop() {
  const { params, set, threshold, defaultThreshold, changed, clear, when } = useFilters();
  const val = (k: string) => (params[k] && Number.isFinite(Number(params[k])) ? Number(params[k]) : 0);
  // Reset = score minimums off, review-count minimums back to MY defaults (not the built-in ones).
  const active = SLIDERS.some((s) => val(s.param) > 0) || TRUST.some((t) => changed(t.key));
  return (
    <>
      <PopHead title="Minimum scores" clearLabel="Reset" onClear={active ? () => clear(["rt", "pop", "imdb", "critics", "audience", "votes"]) : undefined} />
      <PopBody>
        {SLIDERS.map((s) => (
          <MinSlider
            key={s.param}
            label={s.label}
            icon={s.icon}
            value={val(s.param)}
            max={s.max}
            step={s.step}
            format={(v) => (s.param === "imdb" ? v.toFixed(1) : `${v}%`) + "+"}
            onCommit={(v) => set(s.param, v ? String(v) : null)}
          />
        ))}
        <div className="mt-4 border-t border-line pt-3.5">
          <p className="mb-3">
            {/* Coming soon has no reviews to count, so there the minimums only dim and skip thin scores. */}
            <b className="block text-sm font-semibold">{when === "soon" ? "Only trust scores with at least" : "Hide titles with fewer reviews than"}</b>
            <span className="mt-[3px] block text-[13px] leading-snug text-fg-3">
              {when === "soon" ? "Thinner scores are dimmed, and skipped when filtering or sorting." : "Hidden when no score has this many reviews. Thinner scores are also dimmed and skipped when filtering or sorting."}
            </span>
          </p>
          {TRUST.map((t) => (
            <div key={t.key} className="mb-3 grid gap-1.5">
              <span className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-[9px] text-[13px] text-fg-2 [&_svg]:size-5">{t.icon}{t.label}</span>
                {changed(t.key) && (
                  <button type="button" onClick={() => clear([t.key])} className="-mr-1 rounded-md px-1 text-[12px] text-accent transition-colors hover:text-fg">
                    Changed · default {defaultThreshold(t.key) === 0 ? "Any" : kfmt(defaultThreshold(t.key))}
                  </button>
                )}
              </span>
              <Segmented label={`${t.label} minimum`} value={threshold(t.key)} onChange={(v) => set(t.key, String(v))} options={t.opts.map((n) => ({ value: n, label: n === 0 ? "Any" : kfmt(n) }))} />
            </div>
          ))}
        </div>
      </PopBody>
    </>
  );
}

export function HowPop() {
  const { csv, toggle, set, when, scope } = useFilters();
  const types = csv("types");
  // Coming soon: the kind of arrival (a streaming premiere, or a digital release to rent or buy).
  const hints: Record<string, string> = when === "soon"
    ? {
        subscription: "A premiere on a streaming service",
        free: "A premiere on a free service",
        rent: "A digital release, pay per title",
        buy: "A digital release, pay once",
      }
    : {
        subscription: "Included with a subscription",
        free: "Free, with or without ads",
        rent: "Pay per title, 48 hours",
        buy: "Pay once, keep it",
      };
  return (
    <>
      <PopHead title="How you watch" onClear={types.length ? () => set("types", null) : undefined} />
      <PopBody>
        <p className="mb-3 text-[13px] leading-snug text-fg-3">{when === "soon" ? "Narrow to the kind of arrival. Combines with your services." : `Narrow to ${scope === "tv" ? "shows" : "movies"} available a certain way. Combines with your services.`}</p>
        <div className="grid gap-0.5">
          {WATCH_TYPES.map((t) => (
            <CheckRow key={t.key} on={types.includes(t.key)} onClick={() => toggle("types", types, t.key)} label={t.label} hint={hints[t.key]} />
          ))}
        </div>
      </PopBody>
    </>
  );
}

export function SortPop({ onPick }: { onPick: () => void }) {
  const { params, set, scope, when, hideRatings } = useFilters();
  const current = params.sort ?? "newest";
  return (
    <PopBody className="!p-2">
      <div role="radiogroup" className="grid gap-0.5">
        {(scope === "tv" ? showSortsFor(when, hideRatings) : sortsFor(scope, when, hideRatings)).map((s) => (
          <button
            key={s.key}
            type="button"
            role="radio"
            aria-checked={current === s.key}
            onClick={() => {
              set("sort", s.key === "newest" ? null : s.key);
              onPick();
            }}
            className={`flex items-center gap-2.5 rounded-[11px] px-3 py-2.5 text-left text-[15px] transition-colors hover:bg-s3 max-[700px]:py-3.5 ${current === s.key ? "bg-s3 font-semibold" : ""}`}
          >
            <span className="flex-1">{s.label}</span>
            {current === s.key && <CheckMark className="size-4 text-fg" />}
          </button>
        ))}
      </div>
    </PopBody>
  );
}

/** TV: "Status": returning (still going) or ended. Both or none = any. */
export function StatusPop() {
  const { csv, toggle, set } = useFilters();
  const status = csv("status");
  const hints: Record<string, string> = { returning: "Still going, or on the way back", ended: "Finished or canceled" };
  return (
    <>
      <PopHead title="Status" onClear={status.length ? () => set("status", null) : undefined} />
      <PopBody>
        <div className="grid gap-0.5">
          {SHOW_STATUSES.map((s) => (
            <CheckRow key={s.key} on={status.includes(s.key)} onClick={() => toggle("status", status, s.key)} label={s.label} hint={hints[s.key]} />
          ))}
        </div>
      </PopBody>
    </>
  );
}
