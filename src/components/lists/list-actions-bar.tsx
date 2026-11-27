"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  addToListAction,
  deleteListAction,
  duplicateListAction,
  joinListAction,
  leaveListAction,
  regenerateLinkAction,
  removeCollaboratorAction,
  updateListAction,
} from "@/app/list-actions";
import { listPath, shareInfo, type ListVisibility } from "@/lib/list-access";
import { addTitleHits, type AddHit } from "@/lib/search";
import { Avatar } from "../account/account-menu";
import { Check, Close, Copy, Pencil, Plus, PlusBare, Search, Share } from "../icons";
import { useTypeahead } from "../search/use-typeahead";
import { BLANK_LIST, ListForm } from "./list-form";

type Person = { handle: string | null; name: string; image: string | null };
export type ListBarProps = {
  slug: string;
  name: string;
  description: string;
  ranked: boolean;
  visibility: ListVisibility;
  collaborative: boolean;
  hasCover: boolean;
  signedIn: boolean;
  role: "owner" | "collaborator" | "viewer";
  canAdd: boolean;
  canEditDetails: boolean;
  canJoin: boolean;
  canLeave: boolean;
  canDuplicate: boolean;
  canRegenerateLink: boolean;
  /** The list's share token (only members get it) or the valid `k` from the URL (viewers). */
  token: string | null;
  collaborators: Person[];
};

type Panel = "share" | "edit" | "add" | null;
const outlined = "inline-flex h-10 items-center gap-2 rounded-full border border-line-3 px-4 text-sm font-medium text-fg transition-colors hover:border-fg-3";

const here = () => window.location.pathname + window.location.search;
const signInThen = (extra = "") => `/sign-in?next=${encodeURIComponent(here() + extra)}`;

/** The buttons under a list's title and the panels they open: add movies, share, edit, copy, join, leave. */
export function ListActionsBar(p: ListBarProps) {
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = (x: Exclude<Panel, null>) => setPanel((cur) => (cur === x ? null : x));
  const fail = (r: { ok: false; signedIn: boolean; error: string }) => {
    if (!r.signedIn) router.push(signInThen());
    else setError(r.error);
  };

  const join = async () => {
    if (!p.signedIn) return router.push(signInThen(`${window.location.search ? "&" : "?"}do=join`));
    if (!p.token) return;
    setBusy("join");
    setError(null);
    const r = await joinListAction({ slug: p.slug, token: p.token });
    setBusy(null);
    if (!r.ok) return fail(r);
    router.replace(`/l/${p.slug}`);
    router.refresh();
  };

  // Back from sign-in after "Join to add movies": join now, then clean the URL.
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !p.signedIn || !p.canJoin) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("do") !== "join") return;
    ran.current = true;
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url.pathname + url.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- finishing what the visitor clicked before signing in, once
    void join();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.signedIn, p.canJoin]);

  const showJoin = p.canJoin || (!p.signedIn && p.collaborative && !!p.token);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        {showJoin && (
          <button type="button" onClick={join} disabled={busy === "join"} className="btn btn-primary">
            <PlusBare className="size-4" />
            Join to add movies
          </button>
        )}
        {p.canAdd && (
          <button type="button" onClick={() => toggle("add")} aria-expanded={panel === "add"} className={panel === "edit" ? outlined : "btn btn-primary"}>
            <PlusBare className="size-4" />
            Add titles
          </button>
        )}
        <button type="button" onClick={() => toggle("share")} aria-expanded={panel === "share"} className={outlined}>
          <Share className="size-4" />
          Share
        </button>
        {p.canEditDetails && (
          <button type="button" onClick={() => toggle("edit")} aria-expanded={panel === "edit"} className={outlined}>
            <Pencil className="size-4" />
            Edit
          </button>
        )}
        {(p.canDuplicate || !p.signedIn) && (
          <button
            type="button"
            disabled={busy === "dup"}
            onClick={async () => {
              if (!p.signedIn) return router.push(signInThen());
              setBusy("dup");
              setError(null);
              const r = await duplicateListAction({ slug: p.slug, token: p.token ?? undefined });
              setBusy(null);
              if (!r.ok) return fail(r);
              router.push(`/l/${r.slug}`);
            }}
            className={outlined}
          >
            <Copy className="size-4" />
            Duplicate
          </button>
        )}
        {p.canLeave && (
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm("Leave this list? You can join again with the link.")) return;
              const r = await leaveListAction({ slug: p.slug });
              if (!r.ok) return fail(r);
              router.push("/library#lists");
            }}
            className="h-10 px-2 text-sm font-medium text-fg-2 hover:text-fg"
          >
            Leave
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
      {panel && (
        <div className="mt-5 border-t border-line pt-5">
          {panel === "share" && <SharePanel {...p} />}
          {panel === "edit" && <EditPanel {...p} onDone={() => setPanel(null)} />}
          {panel === "add" && <AddPanel slug={p.slug} token={p.token} onClose={() => setPanel(null)} />}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── share ───────────────────────── */

function SharePanel(p: ListBarProps) {
  const router = useRouter();
  const info = shareInfo(p);
  const [token, setToken] = useState(p.token);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // The share URL needs the browser's origin; rendered after mount so server and client agree.
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the origin only exists in the browser
    setOrigin(window.location.origin);
  }, []);
  const url = origin + listPath(p.slug, info.needsToken ? token : null);
  const usable = p.visibility !== "private" || p.collaborative;

  return (
    <div className="max-w-[640px]">
      <h2 className="text-[15px] font-semibold text-[var(--heading)]">Share this list</h2>
      <p className="mt-1 text-[14px] leading-snug text-fg-2">{info.who}</p>
      {usable && (
        <div className="mt-3 flex items-center gap-2">
          <input ref={input} readOnly value={url} aria-label="Link to this list" onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 rounded-xl border border-line-2 bg-bg px-3.5 text-[14px] text-fg-2 shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none" />
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
              } catch {
                input.current?.select();
                document.execCommand("copy");
              }
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line-3 px-5 text-sm font-semibold text-fg transition-colors hover:border-fg-3"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      )}
      {p.canRegenerateLink && info.needsToken && (
        <div className="mt-4 text-[14px] text-fg-2">
          {confirm ? (
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Old links stop working for anyone who hasn’t joined yet. People already on the list stay.</span>
              <button
                type="button"
                onClick={async () => {
                  const r = await regenerateLinkAction({ slug: p.slug });
                  setConfirm(false);
                  if (!r.ok) return setMsg(r.error);
                  setToken(r.token);
                  setMsg("New link ready. Copy it above.");
                  router.refresh();
                }}
                className="font-semibold text-fg hover:underline"
              >
                Make a new link
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="text-fg-3 hover:text-fg">
                Cancel
              </button>
            </p>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="text-fg-3 hover:text-fg">
              Make a new link…
            </button>
          )}
          {msg && <span className="ml-3 text-fg-3">{msg}</span>}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── edit ───────────────────────── */

function EditPanel(p: ListBarProps & { onDone: () => void }) {
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="space-y-9">
      <ListForm
        initial={{ ...BLANK_LIST, name: p.name, description: p.description, ranked: p.ranked, visibility: p.visibility, collaborative: p.collaborative }}
        submitLabel="Save changes"
        onCancel={p.onDone}
        onSubmit={async (v) => {
          const r = await updateListAction({ slug: p.slug, ...v });
          if (!r.ok) return r.error;
          p.onDone();
          router.refresh();
          return null;
        }}
      />
      {p.hasCover && (
        <div>
          <p className="text-[14px] text-fg-2">This list uses a movie’s backdrop as its cover.</p>
          <button
            type="button"
            onClick={async () => {
              const r = await updateListAction({ slug: p.slug, coverMovieId: null });
              if (r.ok) router.refresh();
              else setErr(r.error);
            }}
            className="mt-1.5 text-sm font-medium text-fg hover:underline"
          >
            Use the automatic collage again
          </button>
        </div>
      )}
      {p.collaborators.length > 0 && (
        <div className="max-w-[560px]">
          <h2 className="mb-1 text-[15px] font-semibold text-[var(--heading)]">Collaborators</h2>
          <ul className="divide-y divide-line border-y border-line">
            {p.collaborators.map((c) => (
              <li key={c.handle ?? c.name} className="flex items-center gap-3 py-2.5">
                <Avatar name={c.name} image={c.image} className="size-8 text-xs" />
                <span className="min-w-0 flex-1 truncate text-[15px]">
                  {c.name} {c.handle && <span className="text-fg-3">@{c.handle}</span>}
                </span>
                {c.handle && (
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await removeCollaboratorAction({ slug: p.slug, handle: c.handle });
                      if (r.ok) router.refresh();
                      else setErr(r.error);
                    }}
                    className="text-sm text-fg-2 hover:text-[#ff8a8a]"
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        {confirmDelete ? (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-fg-2">
            <span>Delete this list and everything on it? This can’t be undone.</span>
            <button
              type="button"
              onClick={async () => {
                const r = await deleteListAction({ slug: p.slug });
                if (!r.ok) return setErr(r.error);
                router.push("/library#lists");
              }}
              className="font-semibold text-[#ff8a8a] hover:text-[#ffb0b0]"
            >
              Delete list
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="text-fg-3 hover:text-fg">
              Cancel
            </button>
          </p>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="text-sm text-fg-3 hover:text-[#ff8a8a]">
            Delete list…
          </button>
        )}
        {err && (
          <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">
            {err}
          </p>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── add movies ───────────────────────── */

const IMG = "https://image.tmdb.org/t/p";

/** Search for movies and TV shows (our own /api/search) and add them: one tap each. Titles we don't know yet are fetched on the server. */
function AddPanel({ slug, token, onClose }: { slug: string; token: string | null; onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTypeahead(text);
  const movies = addTitleHits(t.data);
  const add = async (m: AddHit) => {
    setPending(m.key);
    setError(null);
    const r = await addToListAction({ slug, tmdbIds: [m.id], mediaType: m.media, token: token ?? undefined });
    setPending(null);
    if (!r.ok) {
      if (!r.signedIn) router.push(signInThen());
      else setError(r.error);
      return;
    }
    setAdded((s) => new Set(s).add(m.key));
    router.refresh();
  };
  return (
    <div className="max-w-[640px]">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
            aria-label="Search for a movie or show to add"
            placeholder="Search for a movie or show…"
            maxLength={80}
            className="h-11 w-full rounded-xl border border-line-2 bg-bg pl-10 pr-3 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
          />
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="btn-circle btn grid size-9 place-items-center text-fg-2">
          <Close className="size-4" />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
      {t.error && <p className="mt-3 text-sm text-fg-3">{t.error}</p>}
      {t.loading && <p className="mt-3 text-sm text-fg-3">Searching…</p>}
      {t.data && movies.length === 0 && <p className="mt-3 text-sm text-fg-3">No movies or shows found.</p>}
      {movies.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {movies.map((m) => (
            <li key={m.key} className="flex items-center gap-3.5 py-2.5">
              <span className="relative h-[60px] w-10 shrink-0 overflow-hidden rounded-md bg-s2 ring-1 ring-white/10">
                {m.posterPath && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`${IMG}/w92${m.posterPath}`} alt="" loading="lazy" className="size-full object-cover" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <Link href={`/${m.media === "tv" ? "tv" : "movie"}/${m.id}`} className="block truncate text-[15px] font-medium hover:underline">
                  {m.title}
                </Link>
                <span className="block truncate text-[13px] text-fg-3">{[m.year, m.label].filter(Boolean).join(" · ")}</span>
              </span>
              {added.has(m.key) ? (
                <span className="inline-flex items-center gap-1.5 text-sm text-fg-2">
                  <Check className="size-3.5" /> Added
                </span>
              ) : (
                <button type="button" disabled={pending === m.key} onClick={() => add(m)} className="hit press inline-flex h-9 items-center gap-1.5 rounded-full border border-line-3 px-4 text-sm font-medium text-fg transition-colors hover:border-fg-3 disabled:opacity-50">
                  <Plus className="size-3.5" />
                  Add
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
