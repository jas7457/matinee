"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DEFAULT_THRESHOLDS, SORTS, WATCH_TYPES } from "@/lib/movie-filters";
import type { FilterOptions } from "@/lib/movies-query";

const LS_SERVICES = "wt:services";
const LS_THRESHOLDS = "wt:thresholds";
const THRESHOLD_KEYS = ["critics", "audience", "votes"] as const;

const DEFAULTS: Record<(typeof THRESHOLD_KEYS)[number], number> = {
  critics: DEFAULT_THRESHOLDS.minCritics,
  audience: DEFAULT_THRESHOLDS.minAudience,
  votes: DEFAULT_THRESHOLDS.minVotes,
};

function readStored(): { services?: string; thresholds: Partial<Record<string, string>> } {
  try {
    const t = JSON.parse(localStorage.getItem(LS_THRESHOLDS) ?? "{}");
    return { services: localStorage.getItem(LS_SERVICES) ?? undefined, thresholds: t && typeof t === "object" ? t : {} };
  } catch {
    return { thresholds: {} };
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

export function Controls({ options }: { options: FilterOptions }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  const csv = (k: string) => (sp.get(k) ? sp.get(k)!.split(",").filter(Boolean) : []);
  const services = csv("services");
  const types = csv("types");
  const genres = csv("genres");
  const th = (k: (typeof THRESHOLD_KEYS)[number]) => sp.get(k) ?? String(DEFAULTS[k]);

  function navigate(next: URLSearchParams) {
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  // Apply remembered "my services" and thresholds when the URL doesn't specify them.
  const spKey = sp.toString();
  useEffect(() => {
    const stored = readStored();
    const next = new URLSearchParams(spKey);
    let changed = false;
    if (!next.has("services") && stored.services) {
      next.set("services", stored.services);
      changed = true;
    }
    for (const k of THRESHOLD_KEYS) {
      const v = stored.thresholds[k];
      if (!next.has(k) && v && Number(v) !== DEFAULTS[k]) {
        next.set(k, v);
        changed = true;
      }
    }
    if (changed) navigate(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spKey]);

  function set(key: string, value: string | null) {
    const next = new URLSearchParams(sp.toString());
    if (value === null || value === "") next.delete(key);
    else next.set(key, value);

    // Remember services + thresholds in this browser.
    try {
      if (key === "services") {
        if (value) localStorage.setItem(LS_SERVICES, value);
        else localStorage.removeItem(LS_SERVICES);
      } else if ((THRESHOLD_KEYS as readonly string[]).includes(key)) {
        const t = readStored().thresholds;
        if (value && Number(value) !== DEFAULTS[key as (typeof THRESHOLD_KEYS)[number]]) t[key] = value;
        else delete t[key];
        localStorage.setItem(LS_THRESHOLDS, JSON.stringify(t));
      }
    } catch {}
    navigate(next);
  }

  const toggle = (key: string, current: string[], v: string) =>
    set(key, (current.includes(v) ? current.filter((x) => x !== v) : [...current, v]).join(","));

  function reset() {
    try {
      localStorage.removeItem(LS_SERVICES);
      localStorage.removeItem(LS_THRESHOLDS);
    } catch {}
    navigate(new URLSearchParams());
  }

  const activeCount =
    services.length + types.length + genres.length + (["rt", "pop", "imdb"] as const).filter((k) => sp.get(k)).length;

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
            {options.services.map((s) => (
              <button key={s.key} onClick={() => toggle("services", services, s.key)} aria-pressed={services.includes(s.key)} className={chip(services.includes(s.key))}>
                {s.name}
              </button>
            ))}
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
