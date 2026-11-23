"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DEFAULT_THRESHOLDS, SORTS, WATCH_TYPES } from "@/lib/movie-filters";
import type { FilterOptions } from "@/lib/movies-query";
import { parsePrefs, PREF_KEYS, PREFS_COOKIE, writePrefs, type Prefs } from "@/lib/prefs";

type ThresholdKey = "critics" | "audience" | "votes";

const DEFAULTS: Record<ThresholdKey, number> = {
  critics: DEFAULT_THRESHOLDS.minCritics,
  audience: DEFAULT_THRESHOLDS.minAudience,
  votes: DEFAULT_THRESHOLDS.minVotes,
};

function readPrefs(): Prefs {
  const m = document.cookie.match(new RegExp(`(?:^|; )${PREFS_COOKIE}=([^;]*)`));
  try {
    return parsePrefs(m ? decodeURIComponent(m[1]) : undefined);
  } catch {
    return {};
  }
}

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-xs transition-colors ${
    on
      ? "border-amber bg-amber text-ink font-medium"
      : "border-line bg-surface text-cream/80 hover:border-dim"
  }`;

function Select({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  className?: string;
}) {
  const opts = options.some((o) => o.value === value) ? options : [...options, { value, label: value }];
  return (
    <label className={`flex items-center gap-2 text-xs text-dim ${className}`}>
      <span className="whitespace-nowrap">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-cream focus:border-amber focus:outline-none"
      >
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const minOpts = (vals: number[], unit = "") => [
  { value: "", label: "Any" },
  ...vals.map((v) => ({ value: String(v), label: `${v}${unit}+` })),
];
const countOpts = (vals: number[]) => vals.map((v) => ({ value: String(v), label: new Intl.NumberFormat("en-US").format(v) }));

/** `params` = the effective filters (URL params on top of saved prefs), computed on the server. */
export function Controls({ options, params }: { options: FilterOptions; params: Record<string, string> }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = new URLSearchParams(params);
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [allServices, setAllServices] = useState(false);

  const csv = (k: string) => (sp.get(k) ? sp.get(k)!.split(",").filter(Boolean) : []);
  const services = csv("services");
  const types = csv("types");
  const genres = csv("genres");
  // No `lang` = English only (default); "all" = any language.
  const langParam = sp.get("lang");
  const languages = langParam === null ? ["en"] : langParam === "all" || langParam === "" ? [] : langParam.split(",").filter(Boolean);
  const [allLangs, setAllLangs] = useState(false);
  const langName = (code: string) => {
    try {
      return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
    } catch {
      return code;
    }
  };
  const TOP_LANGS = 8;
  const langOpts = allLangs
    ? options.languages
    : options.languages.filter((l, i) => i < TOP_LANGS || languages.includes(l.code));
  function toggleLang(code: string) {
    const next = languages.includes(code) ? languages.filter((c) => c !== code) : [...languages, code];
    set("lang", next.length === 0 ? "all" : next.join(","));
  }
  // Featured + the most common services + anything selected; the long tail behind "+ N more".
  const TOP_SERVICES = 18;
  // Selected keys that no longer exist (renamed service, old link/cookie) still filter, so show them to allow removal.
  const known = new Set(options.services.map((s) => s.key));
  const unknownSelected = services.filter((k) => !known.has(k)).map((k) => ({ key: k, name: k, logoPath: null, isFeatured: false, movieCount: 0 }));
  const collapsed = [...unknownSelected, ...options.services].filter((s, i) => s.isFeatured || i < TOP_SERVICES || services.includes(s.key));
  const visibleServices = allServices ? [...unknownSelected, ...options.services] : collapsed;
  const hiddenCount = options.services.length + unknownSelected.length - collapsed.length;
  const th = (k: ThresholdKey) => sp.get(k) ?? String(DEFAULTS[k]);

  function navigate(next: URLSearchParams) {
    const qs = next.toString();
    const target = qs ? `${pathname}?${qs}` : pathname;
    // Same URL (e.g. only a cookie pref changed): replace() may not refetch, so refresh the server render.
    const same = target === window.location.pathname + window.location.search;
    startTransition(() => (same ? router.refresh() : router.replace(target, { scroll: false })));
  }

  function set(key: string, value: string | null) {
    const next = new URLSearchParams(sp.toString());
    if (value === null || value === "" || (key === "lang" && value === "en")) next.delete(key);
    else next.set(key, value);

    // Remember services + thresholds in this browser (cookie, so the server applies them next visit).
    if ((PREF_KEYS as readonly string[]).includes(key)) {
      const prefs = readPrefs();
      const isDefault =
        key === "lang" ? value === "en" : key !== "services" && Number(value) === DEFAULTS[key as ThresholdKey];
      if (value && !isDefault) prefs[key as keyof Prefs] = value;
      else delete prefs[key as keyof Prefs];
      writePrefs(prefs);
    }
    navigate(next);
  }

  const toggle = (key: string, current: string[], v: string) =>
    set(key, (current.includes(v) ? current.filter((x) => x !== v) : [...current, v]).join(","));

  function reset() {
    writePrefs({});
    navigate(new URLSearchParams());
  }

  const activeCount =
    services.length +
    types.length +
    genres.length +
    (langParam !== null ? 1 : 0) +
    (["rt", "pop", "imdb"] as const).filter((k) => sp.get(k)).length;

  return (
    <section aria-label="Filters" className="space-y-4">
      {pending && <div className="skeleton fixed inset-x-0 top-0 z-[60] h-0.5" />}

      <div className="flex flex-wrap items-center gap-3">
        <Select
          label="Sort by"
          value={sp.get("sort") ?? "newest"}
          options={SORTS.map((s) => ({ value: s.key, label: s.label }))}
          onChange={(v) => set("sort", v === "newest" ? null : v)}
        />
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={`rounded-md border px-3 py-1.5 text-xs ${open ? "border-amber text-amber" : "border-line bg-raised"}`}
        >
          {open ? "Hide filters" : "Filters"}{activeCount > 0 && ` (${activeCount})`}
        </button>
        {(activeCount > 0 || sp.toString()) && (
          <button onClick={reset} className="text-xs text-dim underline underline-offset-4 hover:text-cream">
            Reset all
          </button>
        )}
        <span className={`ml-auto font-mono text-[10px] uppercase tracking-widest text-amber ${pending ? "" : "invisible"}`}>
          Updating…
        </span>
      </div>

      <div className={`${open ? "block" : "hidden"} space-y-4`}>
        <div>
          <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-dim">
            My services <span className="normal-case tracking-normal text-dim/70">· remembered in this browser</span>
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {visibleServices.map((s) => (
              <button key={s.key} onClick={() => toggle("services", services, s.key)} aria-pressed={services.includes(s.key)} className={chip(services.includes(s.key))}>
                {s.name}
              </button>
            ))}
            {hiddenCount > 0 && (
              <button onClick={() => setAllServices((v) => !v)} className="rounded-full px-3 py-1 text-xs text-amber underline-offset-2 hover:underline">
                {allServices ? "Fewer services" : `+ ${hiddenCount} more`}
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[auto_1fr]">
          <div>
            <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-dim">How you watch</h3>
            <div className="flex flex-wrap gap-1.5">
              {WATCH_TYPES.map((t) => (
                <button key={t.key} onClick={() => toggle("types", types, t.key)} aria-pressed={types.includes(t.key)} className={chip(types.includes(t.key))}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-dim">Genres · any of</h3>
            <div className="flex flex-wrap gap-1.5">
              {options.genres.map((g) => {
                const on = genres.includes(String(g.id));
                return (
                  <button key={g.id} onClick={() => toggle("genres", genres, String(g.id))} aria-pressed={on} className={chip(on)}>
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div>
          <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-dim">
            Language <span className="normal-case tracking-normal text-dim/70">· original language</span>
          </h3>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => set("lang", "all")} aria-pressed={languages.length === 0} className={chip(languages.length === 0)}>
              Any language
            </button>
            {langOpts.map((l) => {
              const on = languages.includes(l.code);
              return (
                <button key={l.code} onClick={() => toggleLang(l.code)} aria-pressed={on} className={chip(on)}>
                  {langName(l.code)} <span className="opacity-60">{l.count}</span>
                </button>
              );
            })}
            {options.languages.length > TOP_LANGS && (
              <button onClick={() => setAllLangs((v) => !v)} className="rounded-full px-3 py-1 text-xs text-amber underline-offset-2 hover:underline">
                {allLangs ? "Fewer" : `+ ${options.languages.length - langOpts.length} more`}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Select label="Min Tomatometer" value={sp.get("rt") ?? ""} options={minOpts([50, 60, 70, 80, 90], "%")} onChange={(v) => set("rt", v)} />
          <Select label="Min Popcornmeter" value={sp.get("pop") ?? ""} options={minOpts([50, 60, 70, 80, 90], "%")} onChange={(v) => set("pop", v)} />
          <Select label="Min IMDb" value={sp.get("imdb") ?? ""} options={minOpts([5, 6, 6.5, 7, 7.5, 8])} onChange={(v) => set("imdb", v)} />
        </div>
      </div>

      {/* Review-count thresholds: always visible. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-dashed border-line bg-surface/60 px-3 py-2.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-dim">Only trust scores with at least</span>
        <Select label="critic reviews" value={th("critics")} options={countOpts([0, 5, 10, 20, 50, 100])} onChange={(v) => set("critics", v)} />
        <Select label="audience ratings" value={th("audience")} options={countOpts([0, 100, 250, 500, 1000, 5000])} onChange={(v) => set("audience", v)} />
        <Select label="IMDb votes" value={th("votes")} options={countOpts([0, 100, 500, 1000, 5000, 10000])} onChange={(v) => set("votes", v)} />
      </div>
    </section>
  );
}
