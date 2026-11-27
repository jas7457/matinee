"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteAccount, saveSettings } from "@/app/account-actions";
import { langName, todayUS } from "@/lib/format";
import { formatReleased, parseReleased, releasedPresets, RELEASED_MIN_YEAR, resolveReleased } from "@/lib/movie-filters";
import { LIMITS } from "@/lib/limits";
import type { FilterOptions } from "@/lib/movies-query";
import { BRAND_ON, brandStyle, tickColor } from "../filters/brand";
import { CheckRow, Segmented } from "../filters/popover-parts";
import { Check, Search } from "../icons";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "../score-icons";
import { ServiceLogo } from "../service-logo";
import { HandleField } from "./handle-field";
import { Section } from "./settings-section";
import { MoreToggle } from "./show-more";

export type SettingsValues = {
  name: string;
  handle: string;
  services: string[];
  /** [] = any language. */
  languages: string[];
  /** Default "Released" range: "2025-", "2000-", "2000-2010", "2015". */
  released: string;
  minCritics: number;
  minAudience: number;
  minVotes: number;
  shelvesVisibility: Vis;
  friendsVisibility: Vis;
  defaultReviewVisibility: Vis;
};

type Vis = "private" | "friends" | "public";
const VIS: Vis[] = ["private", "friends", "public"];
const VIS_OPTIONS = [
  { value: 0, label: "Only me" },
  { value: 1, label: "Friends" },
  { value: 2, label: "Everyone" },
];

const TRUST = [
  { key: "minCritics", label: "Critic reviews", icon: <TomatoIcon fresh />, opts: [0, 5, 10, 20, 50, 100] },
  { key: "minAudience", label: "Audience ratings", icon: <PopcornIcon full />, opts: [0, 100, 250, 500, 1000, 2500] },
  { key: "minVotes", label: "IMDb votes", icon: <ImdbIcon className="h-[15px] w-[30px]" />, opts: [0, 500, 1000, 5000, 10000] },
] as const;
/** Languages shown first (when the catalogue has them); anything ticked is always shown too. */
const COMMON_LANGS = ["en", "es", "fr", "de", "it", "pt", "ja", "ko", "hi", "zh"];
const SERVICES_FIRST = 12;
const LANGS_FIRST = 10;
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

export function SettingsForm({ initial, options, email, blocked, extra }: { initial: SettingsValues; options: FilterOptions; email: string; blocked?: React.ReactNode; /** More <Section>s, shown between Privacy and Blocked users. */ extra?: React.ReactNode }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [q, setQ] = useState("");
  const [allServices, setAllServices] = useState(false);
  const [lq, setLq] = useState("");
  const [allLangs, setAllLangs] = useState(false);
  // Everything ticked this visit stays put, so a row doesn't vanish when you untick it.
  const [touched, setTouched] = useState<Set<string>>(() => new Set([...initial.services, ...initial.languages]));
  const [saved, setSaved] = useState<"idle" | "saved" | "error">("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const change = (patch: Partial<SettingsValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
    setSaved("idle");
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
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await saveSettings(v);
            if (r.ok) {
              setErrors({});
              setSaved("saved");
              router.refresh();
            } else {
              setErrors("errors" in r ? r.errors : { form: r.error });
              setSaved("error");
            }
          } catch {
            setErrors({ form: "Couldn’t save. Please try again." });
            setSaved("error");
          }
        });
      }}
    >
      <Section title="Profile" hint={`Signed in as ${email}.`}>
        <div className="grid gap-4 min-[701px]:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-fg-3">Display name</span>
            <input
              value={v.name}
              onChange={(e) => change({ name: e.target.value })}
              maxLength={LIMITS.displayName}
              required
              autoComplete="name"
              aria-invalid={!!errors.name}
              className="h-11 w-full rounded-xl border border-line-2 bg-bg px-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
            />
            {errors.name && <span role="alert" className="mt-1.5 block text-[13px] text-[#ff8a8a]">{errors.name}</span>}
          </label>
          <HandleField
            label="Username (friends find you by it)"
            value={v.handle}
            current={initial.handle}
            onChange={(handle) => {
              change({ handle });
              setErrors(({ handle: _drop, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
            }}
            serverError={errors.handle}
          />
        </div>
      </Section>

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
            className="h-[38px] w-full rounded-[11px] border border-line-2 bg-bg pl-[34px] pr-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
        </label>
        <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 min-[1000px]:grid-cols-3">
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
              className="h-[38px] w-full rounded-[11px] border border-line-2 bg-bg pl-[34px] pr-3 text-sm text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
            />
          </label>
        )}
        <div className="grid grid-cols-1 gap-x-2 gap-y-0.5 min-[560px]:grid-cols-2 min-[1000px]:grid-cols-3">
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

      <Section title="Only trust scores with at least" hint="Scores with fewer reviews are dimmed, and skipped when you filter or sort by score.">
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

      <Section title="Privacy" hint="Friends are people who accepted your request. “Everyone” means any signed-in Matinee user, never the public web. Private items are only ever visible to you.">
        <div className="grid max-w-[560px] gap-5">
          <div className="grid gap-1.5">
            <span className="text-[13px] text-fg-2">Who can see my shelves and ratings</span>
            <Segmented label="Who can see my shelves and ratings" value={VIS.indexOf(v.shelvesVisibility)} onChange={(n) => change({ shelvesVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
          <div className="grid gap-1.5">
            <span className="text-[13px] text-fg-2">Who can see my friends list</span>
            <Segmented label="Who can see my friends list" value={VIS.indexOf(v.friendsVisibility)} onChange={(n) => change({ friendsVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
          <div className="grid gap-1.5">
            <span className="text-[13px] text-fg-2">Who can read my new reviews (you can change it on each review)</span>
            <Segmented label="Default review visibility" value={VIS.indexOf(v.defaultReviewVisibility)} onChange={(n) => change({ defaultReviewVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
        </div>
      </Section>

      {extra}

      {blocked}

      <div className="above-bottom-bar sticky z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-[rgb(9_13_32/0.86)] py-3.5 backdrop-blur-[16px]">
        <button type="submit" disabled={pending} className="btn btn-primary min-w-[140px] disabled:opacity-60">
          {pending ? "Saving…" : "Save changes"}
        </button>
        {saved === "saved" && <span role="status" className="text-sm text-fg-2">Saved. These are your starting filters now.</span>}
        {saved === "error" && <span role="alert" className="text-sm text-[#ff8a8a]">{errors.form ?? "Fix the highlighted fields and save again."}</span>}
      </div>

      <Section title="Delete account" hint="Removes your account, settings, shelves, ratings, reviews, friendships and notifications. This can’t be undone.">
        {confirming ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-sm text-fg-2">Delete everything for good?</span>
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  const r = await deleteAccount();
                  if (!r.ok) throw new Error(r.error);
                  router.replace("/");
                  router.refresh();
                } catch {
                  setDeleting(false);
                  setErrors({ form: "Couldn’t delete the account. Please try again." });
                  setSaved("error");
                }
              }}
              className="h-10 rounded-full bg-[#ff5d5d] px-5 text-sm font-semibold text-[#2a0606] transition-colors hover:bg-[#ff7a7a] disabled:opacity-60"
            >
              {deleting ? "Deleting…" : "Yes, delete my account"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="btn btn-text h-10">
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="h-10 rounded-full border border-line-3 px-5 text-sm font-medium text-fg-2 transition-colors hover:border-[#ff5d5d] hover:text-[#ff8a8a]">
            Delete account…
          </button>
        )}
      </Section>
    </form>
  );
}
