"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SignInButtons } from "@/components/account/sign-in-buttons";
import { formatClock, iosVersions, LAB_TESTS, matchingDisplayModes, parseLog, pushLog, TIER_URL, type LabLogEntry, type LabTest } from "@/lib/link-lab";

/**
 * /debug/pwa, the link lab. For the owner's iPhone, where navigating from the installed app to a site with no native app fails
 * ("Safari cannot open the page because the address is invalid"). One screen: the tests first (each a different way of navigating, plus a few
 * destinations), then what happened (a log that survives the page being left), then facts about this app, images and network probes.
 * Deliberately plain markup (no .press / .hit / next/link) so nothing of ours sits between the tap and the navigation. No secrets, no sign-in.
 */

const LOG_KEY = "matinee:link-lab-log";
const pill = "inline-flex h-10 min-w-[84px] items-center justify-center rounded-full border border-line-3 px-4 text-[14px] font-medium text-fg active:opacity-70";
const h2 = "mb-2 mt-8 text-[13px] font-semibold uppercase tracking-[0.08em] text-fg-3";

type Env = {
  modes: string[];
  navStandalone: string;
  ua: string;
  osInUa: string | null;
  safari: string | null;
  origin: string;
  href: string;
  referrer: string;
  historyLength: number;
  online: boolean;
  cookies: boolean;
  notification: string;
  touchPoints: number;
  manifest: string;
  sw: string;
  caches: string;
};

async function readManifest(): Promise<string> {
  try {
    const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
    if (!href) return "no <link rel=manifest> in the page";
    const res = await fetch(href, { cache: "no-store" });
    const j = (await res.json()) as Record<string, unknown>;
    return `${new URL(href).pathname} (${res.headers.get("content-type")}) · start_url ${JSON.stringify(j.start_url)} · scope ${j.scope === undefined ? "(none: whole origin)" : JSON.stringify(j.scope)} · display ${JSON.stringify(j.display)} · id ${j.id === undefined ? "(none)" : JSON.stringify(j.id)}`;
  } catch (e) {
    return `could not read: ${String(e)}`;
  }
}

async function readServiceWorker(): Promise<{ sw: string; caches: string }> {
  let sw = "not supported";
  if ("serviceWorker" in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      const parts = regs.map((r) => `${new URL(r.scope).pathname} (${r.active ? `active:${r.active.state}` : r.waiting ? "waiting" : r.installing ? "installing" : "none"})`);
      sw = `${regs.length ? parts.join(", ") : "none registered"} · controls this page: ${navigator.serviceWorker.controller ? "yes" : "no"}`;
    } catch (e) {
      sw = `error: ${String(e)}`;
    }
  }
  let cs = "n/a";
  try {
    const keys = await caches.keys();
    cs = keys.length ? keys.join(", ") : "none";
  } catch {
    /* no Cache API */
  }
  return { sw, caches: cs };
}

async function readEnv(): Promise<Env> {
  const ua = navigator.userAgent;
  const v = iosVersions(ua);
  const { sw, caches: cs } = await readServiceWorker();
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    modes: matchingDisplayModes((q) => window.matchMedia(q).matches),
    navStandalone: nav.standalone === undefined ? "undefined (not iOS Safari)" : String(nav.standalone),
    ua,
    osInUa: v.osInUa,
    safari: v.safari,
    origin: location.origin,
    href: location.pathname + location.search,
    referrer: document.referrer || "(empty)",
    historyLength: history.length,
    online: navigator.onLine,
    cookies: navigator.cookieEnabled,
    notification: "Notification" in window ? Notification.permission : "n/a",
    touchPoints: navigator.maxTouchPoints,
    manifest: await readManifest(),
    sw,
    caches: cs,
  };
}

export function LinkLab({ googleConfigured, oauthUrl }: { googleConfigured: boolean; oauthUrl: string | null }) {
  const [log, setLog] = useState<LabLogEntry[]>([]);
  const [env, setEnv] = useState<Env | null>(null);
  const [copied, setCopied] = useState("");

  /** Append to the log AND write localStorage synchronously, so the line exists even if this very tap navigates the page away. */
  const note = useCallback((msg: string) => {
    let stored: LabLogEntry[] = [];
    try {
      stored = parseLog(localStorage.getItem(LOG_KEY));
    } catch {
      /* storage blocked */
    }
    const next = pushLog(stored, msg);
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked */
    }
    setLog(next);
  }, []);

  useEffect(() => {
    const first = setTimeout(() => note("page loaded (this is a fresh load of the lab)"), 0);
    void readEnv().then(setEnv);
    const onShow = (e: PageTransitionEvent) => note(e.persisted ? "pageshow (restored from the back-forward cache)" : "pageshow");
    const onHide = () => note("pagehide (this page is being left or frozen)");
    const onVis = () => note(`page ${document.visibilityState}`);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(first);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [note]);

  const lastTap = (id: string) => {
    const e = [...log].reverse().find((l) => l.msg.startsWith(`tap #${id} `));
    return e ? formatClock(e.t) : null;
  };

  const report = [
    "MATINEE LINK LAB REPORT",
    env ? `display-mode: ${env.modes.join(", ") || "none"} · navigator.standalone: ${env.navStandalone}` : "",
    env ? `iOS in UA: ${env.osInUa ?? "?"} · Safari Version/: ${env.safari ?? "?"}` : "",
    env ? `UA: ${env.ua}` : "",
    env ? `origin ${env.origin} · manifest: ${env.manifest}` : "",
    env ? `sw: ${env.sw} · caches: ${env.caches}` : "",
    "--- log (oldest first) ---",
    ...log.map((l) => `${formatClock(l.t)} ${l.msg}`),
  ]
    .filter(Boolean)
    .join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied("Copied");
    } catch {
      setCopied("Press and hold the text above to copy it");
    }
  };

  const control = (t: LabTest) => {
    const tap = () => note(`tap #${t.id} ${t.label} → ${t.url || "(no url)"}`);
    switch (t.method) {
      case "a":
      case "a-redirect":
      case "a-x-safari":
        return (
          <a href={t.url} onClick={tap} className={pill}>
            Open
          </a>
        );
      case "a-blank":
        return (
          <a href={t.url} target="_blank" onClick={tap} className={pill}>
            Open
          </a>
        );
      case "a-blank-noopener-noreferrer":
        return (
          <a href={t.url} target="_blank" rel="noopener noreferrer" onClick={tap} className={pill}>
            Open
          </a>
        );
      case "a-noopener-noreferrer":
        return (
          <a href={t.url} rel="noopener noreferrer" onClick={tap} className={pill}>
            Open
          </a>
        );
      case "a-oauth":
        return oauthUrl ? (
          <a href={oauthUrl} onClick={tap} className={pill}>
            Open
          </a>
        ) : (
          <span className="text-[12px] text-fg-3">not configured</span>
        );
      case "real-sign-in":
        return googleConfigured ? null : <span className="text-[12px] text-fg-3">not configured</span>;
      case "location-href":
        return (
          <button
            type="button"
            className={pill}
            onClick={() => {
              tap();
              window.location.href = t.url;
            }}
          >
            Open
          </button>
        );
      case "window-open":
        return (
          <button
            type="button"
            className={pill}
            onClick={() => {
              tap();
              const w = window.open(t.url);
              note(`window.open returned ${w ? "a window" : "null"}`);
            }}
          >
            Open
          </button>
        );
    }
  };

  const row = (t: LabTest) => (
    <li key={t.id} className="border-b border-line py-2">
      <div className="flex items-center gap-3">
        <span className="num w-6 shrink-0 text-[17px] font-semibold text-accent">{t.id}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] leading-tight text-fg">{t.label}</div>
          <div className="text-[12px] leading-snug text-fg-3">{t.how}</div>
          {lastTap(t.id) && <div className="text-[12px] text-fg-2">tapped {lastTap(t.id)}, and this page is still here</div>}
        </div>
        {control(t)}
      </div>
      {t.method === "real-sign-in" && googleConfigured && (
        // The real component, as the sign-in page renders it (capture: log the tap before the link navigates).
        <div className="mt-2 pl-9" onClickCapture={() => note(`tap #${t.id} ${t.label} → ${t.url}`)}>
          <SignInButtons providers={["google"]} next="/debug/pwa" />
        </div>
      )}
    </li>
  );

  return (
    <main className="mx-auto w-full max-w-[560px] flex-1 px-4 pb-16 pt-[calc(env(safe-area-inset-top)+16px)]">
      <Link href="/" className="text-[14px] text-fg-3">
        ← Matinee
      </Link>
      <h1 className="mt-3 text-[24px] font-semibold leading-tight tracking-[-0.02em]">Link lab</h1>
      <p className="mt-1 text-[14px] leading-snug text-fg-2">
        Tap each Open. Then, for each number, note what happened (A to L): <b className="text-fg">S</b> opened inside the app (a sheet with ✕ or Done),{" "}
        <b className="text-fg">B</b> switched to Safari or Chrome, <b className="text-fg">E</b> an error page, <b className="text-fg">A</b> opened an app, <b className="text-fg">N</b> nothing. Example reply: &quot;A S, C E, J B, L A&quot;.
      </p>

      <h2 className={h2}>Tests (A to G, J, K all go to real sites: TMDB, Letterboxd)</h2>
      <ul>{LAB_TESTS.map(row)}</ul>

      <h2 className={h2}>What happened (survives leaving this page)</h2>
      <ol className="space-y-0.5 text-[12px] leading-snug text-fg-2">
        {log.length === 0 && <li>Nothing yet.</li>}
        {[...log].reverse().map((l, i) => (
          <li key={`${l.t}-${i}`}>
            <span className="num text-fg-3">{formatClock(l.t)}</span> {l.msg}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className={pill} onClick={() => void copy()}>
          Copy report
        </button>
        <button
          type="button"
          className={pill}
          onClick={() => {
            try {
              localStorage.removeItem(LOG_KEY);
            } catch {
              /* blocked */
            }
            setLog([]);
          }}
        >
          Clear log
        </button>
        <span className="text-[12px] text-fg-3">{copied}</span>
      </div>
      <textarea readOnly value={report} rows={6} className="mt-2 w-full rounded-lg border border-line bg-transparent p-2 font-mono text-[11px] leading-snug text-fg-2" aria-label="Report" />

      <h2 className={h2}>This app</h2>
      {env ? (
        <dl className="space-y-1.5 text-[13px] leading-snug">
          <Fact k="Running as" v={env.modes.includes("standalone") || env.navStandalone === "true" ? "INSTALLED APP (standalone)" : "a normal browser tab"} strong />
          <Fact k="display-mode" v={env.modes.join(", ") || "none matched"} />
          <Fact k="navigator.standalone" v={env.navStandalone} />
          <Fact k="iOS" v={`UA says ${env.osInUa ?? "?"} (frozen at 18.x on newer iOS); Safari Version/${env.safari ?? "?"}`} />
          <Fact k="Origin" v={`${env.origin}${env.href}`} />
          <Fact k="Scope / manifest" v={env.manifest} />
          <Fact k="Opened from" v={`referrer ${env.referrer}; history length ${env.historyLength}`} />
          <Fact k="Online / cookies / push" v={`${env.online} / ${env.cookies} / ${env.notification}`} />
          <Fact k="Service worker" v={env.sw} />
          <Fact k="Caches" v={env.caches} />
          <Fact k="User agent" v={env.ua} small />
        </dl>
      ) : (
        <p className="text-[13px] text-fg-3">Reading…</p>
      )}
      <button
        type="button"
        className={`${pill} mt-3`}
        onClick={async () => {
          try {
            const regs = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistrations() : [];
            await Promise.all(regs.map((r) => r.unregister()));
            await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
            note(`unregistered ${regs.length} service worker(s) and cleared the caches`);
          } catch (e) {
            note(`unregister failed: ${String(e)}`);
          }
          setEnv(await readEnv());
        }}
      >
        Unregister service worker + clear caches
      </button>

      <h2 className={h2}>Images (the broken &quot;?&quot; ones)</h2>
      <ImageProbes />

      <h2 className={h2}>Network from this app</h2>
      <NetworkProbes />

      <p className="mt-8 text-[12px] leading-snug text-fg-3">
        Tier&apos;s address, for comparison: {TIER_URL}. This page is unlisted and shows no secrets.
      </p>
    </main>
  );
}

function Fact({ k, v, strong, small }: { k: string; v: string; strong?: boolean; small?: boolean }) {
  return (
    <div>
      <dt className="text-[12px] text-fg-3">{k}</dt>
      <dd className={`break-words ${strong ? "font-semibold text-accent" : "text-fg-2"} ${small ? "text-[11px]" : ""}`}>{v}</dd>
    </div>
  );
}

type ImgState = "loading" | string;
// One random value per page load, only read on the client (null on the server, so the markup matches).
const NONCE = Math.random().toString(36).slice(2, 8);
const noopSubscribe = () => () => {};

/** Pictures from several hosts, each with a real load result. The "fresh" ones add a random query so they are fetched, not served from a cache. */
function ImageProbes() {
  const nonce = useSyncExternalStore(noopSubscribe, () => NONCE, () => null);
  if (!nonce) return null;
  const tmdb = "https://image.tmdb.org/t/p/w154/rK1KljqmbvO9HQa1PBFLILWah72.png";
  const items: { label: string; src: string; referrerPolicy?: "no-referrer" }[] = [
    { label: "our own icon (same origin)", src: `/icons/icon-192.png?lab=${nonce}` },
    { label: "TMDB, fresh", src: `${tmdb}?lab=${nonce}` },
    { label: "TMDB, fresh, no referrer", src: `${tmdb}?lab=${nonce}x`, referrerPolicy: "no-referrer" },
    { label: "TMDB, as on the site (may be cached)", src: tmdb },
    { label: "google.com favicon", src: `https://www.google.com/favicon.ico?lab=${nonce}` },
    { label: "Tier's icon (music-tier.vercel.app)", src: `https://music-tier.vercel.app/icon-192.png?lab=${nonce}` },
  ];
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-3">
      {items.map((it) => (
        <ProbeImage key={it.src} {...it} />
      ))}
    </ul>
  );
}

function ProbeImage({ label, src, referrerPolicy }: { label: string; src: string; referrerPolicy?: "no-referrer" }) {
  const [state, setState] = useState<ImgState>("loading");
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el?.complete) setState(el.naturalWidth > 0 ? `OK ${el.naturalWidth}×${el.naturalHeight}` : "BROKEN");
  }, []);
  const bad = state === "BROKEN";
  return (
    <li className="flex items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={src}
        alt=""
        referrerPolicy={referrerPolicy}
        onLoad={(e) => setState(`OK ${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
        onError={() => setState("BROKEN")}
        className="size-10 shrink-0 rounded bg-white/10 object-contain"
      />
      <div className="min-w-0 text-[12px] leading-snug">
        <div className="text-fg-2">{label}</div>
        <div className={bad ? "font-semibold text-accent" : "text-fg-3"}>{state}</div>
      </div>
    </li>
  );
}

const PROBES: { label: string; url: string; cors?: boolean }[] = [
  { label: "image.tmdb.org", url: "https://image.tmdb.org/t/p/w154/rK1KljqmbvO9HQa1PBFLILWah72.png" },
  { label: "www.themoviedb.org", url: "https://www.themoviedb.org/" },
  { label: "accounts.google.com", url: "https://accounts.google.com/" },
  { label: "Tier site", url: TIER_URL },
  { label: "Tier manifest (CORS, readable)", url: "https://music-tier.vercel.app/manifest.json", cors: true },
];

/** fetch() to other sites from this page: "ok" means the request reached the server (no-cors answers are opaque, which is enough). */
function NetworkProbes() {
  const [res, setRes] = useState<Record<string, string>>({});
  const run = useCallback(() => {
    setRes({});
    for (const p of PROBES) {
      const t0 = performance.now();
      const done = (s: string) => setRes((r) => ({ ...r, [p.label]: `${s} (${Math.round(performance.now() - t0)} ms)` }));
      fetch(p.url, { mode: p.cors ? "cors" : "no-cors", cache: "no-store", credentials: "omit" })
        .then(async (r) => done(p.cors ? `ok ${r.status}, name ${JSON.stringify(((await r.json()) as { name?: string }).name)}` : "ok (reached the server)"))
        .catch((e) => done(`FAILED: ${String(e)}`));
    }
  }, []);
  useEffect(() => {
    const id = setTimeout(run, 0);
    return () => clearTimeout(id);
  }, [run]);
  return (
    <div>
      <ul className="space-y-1 text-[12px] leading-snug">
        {PROBES.map((p) => (
          <li key={p.label}>
            <span className="text-fg-2">{p.label}:</span> <span className={res[p.label]?.startsWith("FAILED") ? "font-semibold text-accent" : "text-fg-3"}>{res[p.label] ?? "…"}</span>
          </li>
        ))}
      </ul>
      <button type="button" className={`${pill} mt-2`} onClick={run}>
        Run again
      </button>
    </div>
  );
}
