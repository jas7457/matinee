"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteAccount, saveSettings } from "@/app/account-actions";
import { langName } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import type { FilterOptions } from "@/lib/movies-query";
import { BRAND_ON, brandStyle, tickColor } from "../filters/brand";
import { CheckRow, Segmented } from "../filters/popover-parts";
import { Check, Search } from "../icons";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "../score-icons";
import { ServiceLogo } from "../service-logo";

export type SettingsValues = {
  name: string;
  handle: string;
  services: string[];
  /** [] = any language. */
  languages: string[];
  minCritics: number;
  minAudience: number;
  minVotes: number;
  shelvesVisibility: Vis;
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
const kfmt = (n: number) => (n >= 1000 ? `${n / 1000}K` : String(n));

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-7">
      <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">{title}</h2>
      {hint && <p className="mb-4 mt-1.5 max-w-[60ch] text-[14px] leading-snug text-fg-3">{hint}</p>}
      {!hint && <div className="mb-4" />}
      {children}
    </section>
  );
}

export function SettingsForm({ initial, options, email, blocked }: { initial: SettingsValues; options: FilterOptions; email: string; blocked?: React.ReactNode }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [q, setQ] = useState("");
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
  const shown = needle ? list.filter((s) => s.name.toLowerCase().includes(needle)) : list;
  const any = v.languages.length === 0;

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
        <div className="grid max-w-[560px] gap-4 min-[701px]:grid-cols-2">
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
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-fg-3">Handle (friends will find you by it)</span>
            <span className="relative block">
              <span aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-3">@</span>
              <input
                value={v.handle}
                onChange={(e) => change({ handle: e.target.value.toLowerCase() })}
                maxLength={20}
                required
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={!!errors.handle}
                className="h-11 w-full rounded-xl border border-line-2 bg-bg pl-8 pr-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
              />
            </span>
            {errors.handle ? <span role="alert" className="mt-1.5 block text-[13px] text-[#ff8a8a]">{errors.handle}</span> : <span className="mt-1.5 block text-[13px] text-fg-3">3–20 characters: a–z, 0–9 and _</span>}
          </label>
        </div>
      </Section>

      <Section title="My services" hint="The services you pay for. Movies on them are what you see first, every time you open Matinee. You can still change the filters on any page; this is just where you start.">
        <label className="relative mb-3 block max-w-[420px]">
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
        <div className="grid grid-cols-2 gap-2 min-[701px]:grid-cols-3 min-[1000px]:grid-cols-4">
          {shown.map((s) => {
            const on = v.services.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => change({ services: on ? v.services.filter((k) => k !== s.key) : [...v.services, s.key] })}
                style={brandStyle(s.brandColor)}
                className={`relative flex min-w-0 items-center gap-2.5 rounded-[14px] border py-2 pl-2 pr-2.5 text-left text-sm font-medium transition-colors ${on ? BRAND_ON : "border-line bg-s1 hover:border-line-2 hover:bg-s2"}`}
              >
                <ServiceLogo name={s.name} logoPath={s.logoPath} className="size-9 rounded-[10px]" />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <i style={{ color: tickColor(s.brandColor) }} className={`grid size-[18px] shrink-0 place-items-center rounded-full bg-[var(--brand)] not-italic transition-transform ${on ? "scale-100" : "scale-0"}`}>
                  <Check className="size-3" />
                </i>
              </button>
            );
          })}
        </div>
        {shown.length === 0 && <p className="py-6 text-sm text-fg-3">No service matches “{q}”.</p>}
        <p className="mt-3 text-[13px] text-fg-3">{v.services.length ? `${v.services.length} selected` : "None selected: you see movies on every service."}</p>
      </Section>

      <Section title="Original language" hint="Only movies originally made in a ticked language. English is the usual choice.">
        <div className="grid max-w-[640px] grid-cols-1 gap-x-2 gap-y-0.5 min-[701px]:grid-cols-2">
          <CheckRow on={any} onClick={() => change({ languages: any ? ["en"] : [] })} label="Any language" />
          {options.languages.map((l) => (
            <CheckRow
              key={l.code}
              on={v.languages.includes(l.code)}
              onClick={() => change({ languages: v.languages.includes(l.code) ? v.languages.filter((c) => c !== l.code) : [...v.languages, l.code] })}
              label={langName(l.code)}
              count={l.count}
              tag={l.code === "en" ? "Default" : undefined}
            />
          ))}
        </div>
      </Section>

      <Section title="Only trust scores with at least" hint="Scores with fewer reviews are dimmed, and skipped when you filter or sort by score.">
        <div className="grid max-w-[640px] gap-4">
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
            <span className="text-[13px] text-fg-2">Who can read my new reviews (you can change it on each review)</span>
            <Segmented label="Default review visibility" value={VIS.indexOf(v.defaultReviewVisibility)} onChange={(n) => change({ defaultReviewVisibility: VIS[n] })} options={VIS_OPTIONS} />
          </div>
        </div>
      </Section>

      {blocked}

      <div className="sticky bottom-0 z-20 -mx-4 flex items-center gap-4 border-t border-line bg-[rgb(9_13_32/0.86)] px-4 py-3.5 backdrop-blur-[16px] min-[701px]:-mx-8 min-[701px]:px-8">
        <button type="submit" disabled={pending} className="btn btn-primary min-w-[140px] disabled:opacity-60">
          {pending ? "Saving…" : "Save changes"}
        </button>
        {saved === "saved" && <span role="status" className="text-sm text-fg-2">Saved. These are your starting filters now.</span>}
        {saved === "error" && <span role="alert" className="text-sm text-[#ff8a8a]">{errors.form ?? "Fix the highlighted fields and save again."}</span>}
      </div>

      <section className="border-t border-line py-7">
        <h2 className="text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">Delete account</h2>
        <p className="mb-4 mt-1.5 max-w-[60ch] text-[14px] leading-snug text-fg-3">Removes your account, settings, shelves, ratings, reviews, friendships and notifications. This can’t be undone.</p>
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
      </section>
    </form>
  );
}
