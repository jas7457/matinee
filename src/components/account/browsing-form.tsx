"use client";

import { useState } from "react";
import { langName, todayUS } from "@/lib/format";
import { formatReleased, parseReleased, releasedPresets, RELEASED_MIN_YEAR, resolveReleased } from "@/lib/movie-filters";
import type { FilterOptions } from "@/lib/movies-query";
import { BRAND_ON, brandStyle, tickColor } from "../filters/brand";
import { CheckRow, Segmented } from "../filters/popover-parts";
import { Check, Search } from "../icons";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "../score-icons";
import { ServiceLogo } from "../service-logo";
import { Section } from "./settings-section";
import { Switch } from "./switch";
import { SettingsHead, useSettingsSave } from "./settings-save";
import { MoreToggle } from "./show-more";

export type BrowsingValues = {
  services: string[];
  /** [] = any language. */
  languages: string[];
  /** Default "Released" range: "2025-", "2000-", "2000-2010", "2015". */
  released: string;
  minCritics: number;
  minAudience: number;
  minVotes: number;
  /** Spoiler-free browsing: no scores, star ratings or reviews of other people anywhere. */
  hideRatings: boolean;
};

const TRUST = [
  { key: "minCritics", label: "Critic reviews", icon: <TomatoIcon fresh />, opts: [0, 5, 10, 20, 50, 100] },
  { key: "minAudience", label: "Audience ratings", icon: <PopcornIcon full />, opts: [0, 100, 250, 500, 1000, 2500] },
  { key: "minVotes", label: "IMDb votes", icon: <ImdbIcon className="h-[15px] w-[30px]" />, opts: [0, 500, 1000, 5000, 10000] },
] as const;
/** Languages shown first (when the catalogue has them); anything ticked is always shown too. */
const COMMON_LANGS = ["en", "es", "fr", "de", "it", "pt", "ja", "ko", "hi", "zh"];
const FORM_ID = "settings-browsing";
const SERVICES_FIRST = 12;
const LANGS_FIRST = 10;
/** Enter in a search box filters the list; it must not submit the form (and closes the keyboard). */
const noEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  e.currentTarget.blur(); // done typing: dismiss the phone keyboard
};
const kfmt = (n: number) => (n >= 1000 ? `${n / 1000}K` : String(n));

function ReleasedChoice({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const thisYear = Number(todayUS().slice(0, 4));
  const presets = releasedPresets(thisYear);
  const spec = parseReleased(value);
  const range = resolveReleased(spec, thisYear);
  const years = Array.from({ length: thisYear - RELEASED_MIN_YEAR + 1 }, (_, i) => thisYear - i);
  const pick = (from: number, to: number | null) => onChange(formatReleased(parseReleased(formatReleased({ kind: "range", from, to }))));
  const selectCls = "h-11 w-full rounded-xl border border-line-2 bg-bg px-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none";
  return (
    <div className="grid max-w-[560px] gap-4">
      <Segmented
        label="Released"
        value={spec.kind}
        onChange={(kind) => {
          if (kind === "range") onChange(formatReleased({ kind: "range", from: range.from ?? thisYear - 4, to: range.to }));
          else onChange(kind);
        }}
        options={[
          { value: "all", label: "Any year" },
          ...presets.map((p) => ({ value: p.key as string, label: p.label })),
          { value: "range", label: "Custom range" },
        ]}
      />
      {spec.kind === "range" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-fg-3">From year</span>
            <select aria-label="Released from year" value={range.from ?? RELEASED_MIN_YEAR} onChange={(e) => pick(Number(e.target.value), range.to)} className={selectCls}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-fg-3">To year</span>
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
      )}
      {spec.kind === "this-year" && <p className="text-[13px] text-fg-3">Movies first released in {thisYear}. It rolls over on January 1.</p>}
      {spec.kind === "last-5" && <p className="text-[13px] text-fg-3">{thisYear - 4} to {thisYear}. It moves forward each January.</p>}
    </div>
  );
}

/** Settings → Browsing: where every browse page starts (services, original language, released, score trust). Saves only these fields. */
export function BrowsingForm({ title, initial, options, top }: { title: string; initial: BrowsingValues; options: FilterOptions; /** A section above the services that saves on its own (the Country choice). */ top?: React.ReactNode }) {
  const [v, setV] = useState(initial);
  const [q, setQ] = useState("");
  const [allServices, setAllServices] = useState(false);
  const [lq, setLq] = useState("");
  const [allLangs, setAllLangs] = useState(false);
  // Everything ticked this visit stays put, so a row doesn't vanish when you untick it.
  const [touched, setTouched] = useState<Set<string>>(() => new Set([...initial.services, ...initial.languages]));
  const save = useSettingsSave(v);

  const change = (patch: Partial<BrowsingValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
  };

  // Services you picked that no longer exist still show, so they can be removed.
  const known = new Set(options.services.map((s) => s.key));
  const list = [
    ...v.services.filter((k) => !known.has(k)).map((k) => ({ key: k, name: k, logoPath: null, isFeatured: false, brandColor: null })),
    ...options.services,
  ];
  const needle = q.trim().toLowerCase();
  const pinned = (s: (typeof list)[number]) => s.isFeatured || touched.has(s.key) || v.services.includes(s.key);
  const firstServices = (() => {
    // Featured + ticked, topped up with the next services so there are always about a dozen.
    let room = SERVICES_FIRST - list.filter(pinned).length;
    return list.filter((s) => pinned(s) || room-- > 0);
  })();
  const collapsible = !needle && list.length > Math.max(SERVICES_FIRST, firstServices.length);
  const shown = needle ? list.filter((s) => s.name.toLowerCase().includes(needle)) : collapsible && !allServices ? firstServices : list;
  const any = v.languages.length === 0;

  const langs = options.languages.map((l) => ({ ...l, name: langName(l.code) }));
  const lneedle = lq.trim().toLowerCase();
  const langPinned = (l: (typeof langs)[number]) => COMMON_LANGS.includes(l.code) || touched.has(l.code) || v.languages.includes(l.code);
  const langCollapsible = !lneedle && langs.length > LANGS_FIRST && langs.filter(langPinned).length < langs.length;
  const shownLangs = lneedle ? langs.filter((l) => l.name.toLowerCase().includes(lneedle) || l.code === lneedle) : langCollapsible && !allLangs ? langs.filter(langPinned) : langs;
  const toggleService = (key: string) => {
    setTouched((t) => new Set(t).add(key));
    change({ services: v.services.includes(key) ? v.services.filter((k) => k !== key) : [...v.services, key] });
  };
  const toggleLang = (code: string) => {
    setTouched((t) => new Set(t).add(code));
    change({ languages: v.languages.includes(code) ? v.languages.filter((c) => c !== code) : [...v.languages, code] });
  };

  return (
    <>
    <SettingsHead title={title} formId={FORM_ID} save={save} />
    {top}
    <form id={FORM_ID} onSubmit={save.onSubmit}>
      <Section title="My services" hint="The services you pay for. Movies on them are what you see first, every time you open Matinee. You can still change the filters on any page; this is just where you start.">
        <label className="relative mb-3 block max-w-[380px]">
          <Search className="absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-fg-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${list.length} services`}
            aria-label="Search services"
            autoComplete="off"
            onKeyDown={noEnter}
            className="h-[38px] w-full rounded-[11px] border border-line-2 bg-bg pl-[34px] pr-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
        </label>
        <div className="grid grid-cols-1 gap-2 @min-[480px]:grid-cols-2 @min-[720px]:grid-cols-3">
          {shown.map((s) => {
            const on = v.services.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleService(s.key)}
                style={brandStyle(s.brandColor)}
                className={`relative flex min-w-0 items-center gap-2.5 rounded-[14px] border py-2 pl-2 pr-2.5 text-left text-sm font-medium transition-colors ${on ? BRAND_ON : "border-line bg-s1 hover:border-line-2 hover:bg-s2"}`}
              >
                <ServiceLogo name={s.name} logoPath={s.logoPath} className="size-9 rounded-[10px]" />
                <span className="min-w-0 flex-1 break-words leading-tight">{s.name}</span>
                <i style={{ color: tickColor(s.brandColor) }} className={`grid size-[18px] shrink-0 place-items-center rounded-full bg-[var(--brand)] not-italic transition-transform ${on ? "scale-100" : "scale-0"}`}>
                  <Check className="size-3" />
                </i>
              </button>
            );
          })}
        </div>
        {shown.length === 0 && <p className="py-6 text-sm text-fg-3">No service matches “{q}”.</p>}
        {collapsible && <MoreToggle open={allServices} onToggle={() => setAllServices((o) => !o)} total={list.length} noun="services" />}
        <p className="mt-3 text-[13px] text-fg-3">{v.services.length ? `${v.services.length} selected` : "None selected: you see movies on every service."}</p>
      </Section>

      <Section title="Original language" hint="Only movies originally made in a ticked language. English is the usual choice.">
        {langs.length > LANGS_FIRST && (
          <label className="relative mb-3 block max-w-[380px]">
            <Search className="absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-fg-3" />
            <input
              type="search"
              value={lq}
              onChange={(e) => setLq(e.target.value)}
              placeholder={`Search ${langs.length} languages`}
              aria-label="Search languages"
              autoComplete="off"
              onKeyDown={noEnter}
              className="h-[38px] w-full rounded-[11px] border border-line-2 bg-bg pl-[34px] pr-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
            />
          </label>
        )}
        <div className="grid grid-cols-1 gap-x-2 gap-y-0.5 @min-[480px]:grid-cols-2 @min-[720px]:grid-cols-3">
          {!lneedle && <CheckRow on={any} onClick={() => change({ languages: any ? ["en"] : [] })} label="Any language" />}
          {shownLangs.map((l) => (
            <CheckRow key={l.code} on={v.languages.includes(l.code)} onClick={() => toggleLang(l.code)} label={l.name} count={l.count} tag={l.code === "en" ? "Default" : undefined} />
          ))}
        </div>
        {shownLangs.length === 0 && <p className="py-6 text-sm text-fg-3">No language matches “{lq}”.</p>}
        {langCollapsible && <MoreToggle open={allLangs} onToggle={() => setAllLangs((o) => !o)} total={langs.length} noun="languages" />}
      </Section>

      <Section title="Released" hint="Which release years you start on. Matinee’s catalog goes back to 2000; “Any year” shows it all, newest arrivals first. You can change it on the page any time.">
        <ReleasedChoice value={v.released} onChange={(released) => change({ released })} />
      </Section>

      {!v.hideRatings && (
      <Section title="Hide titles with fewer reviews than" hint="Titles where no score has this many reviews are hidden from browse pages. Thinner scores are also dimmed and ignored when you filter or sort by score.">
        <div className="grid max-w-[560px] gap-5">
          {TRUST.map((t) => (
            <div key={t.key} className="grid gap-1.5">
              <span className="inline-flex items-center gap-[9px] text-[13px] text-fg-2 [&_svg]:size-5">
                {t.icon}
                {t.label}
              </span>
              <Segmented label={`${t.label} minimum`} value={v[t.key]} onChange={(n) => change({ [t.key]: n })} options={t.opts.map((n) => ({ value: n, label: n === 0 ? "Any" : kfmt(n) }))} />
            </div>
          ))}
        </div>
      </Section>
      )}

      <Section title="Hide ratings and reviews" hint="For spoiler-free browsing: no scores, star ratings or reviews anywhere. Your own ratings still save.">
        <div className="flex max-w-[560px] items-center justify-between gap-4">
          <label htmlFor="hide-ratings" className="min-w-0 text-[15px] text-fg-2">
            {v.hideRatings ? "On: scores, stars and reviews are hidden" : "Off: scores, stars and reviews are shown"}
          </label>
          <Switch id="hide-ratings" on={v.hideRatings} busy={false} label="Hide ratings and reviews" onChange={(hideRatings) => change({ hideRatings })} />
        </div>
      </Section>
    </form>
    </>
  );
}
