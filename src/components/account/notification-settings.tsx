"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { setFeedFriendReviewsAction } from "@/app/friend-actions";
import { setNotificationPrefAction, setTitleNotifyAction } from "@/app/tv-actions";
import type { NotificationSettings } from "@/lib/notification-prefs";
import { NOTIFY_MODES } from "@/lib/tv-ui";
import { Section } from "./settings-section";

type Group = NotificationSettings["groups"][number];
type Item = Group["items"][number];

/** A switch: a real button (type="button", so it never submits the settings form around it), announced as a switch. */
function Switch({ id, on, busy, label, onChange }: { id: string; on: boolean; busy: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-[42px] shrink-0 rounded-full border transition-colors disabled:opacity-60 ${on ? "border-accent bg-accent" : "border-line-3 bg-white/[0.08]"}`}
    >
      <i aria-hidden className={`absolute top-1/2 size-[18px] -translate-y-1/2 rounded-full shadow-[0_1px_3px_rgb(0_0_0/0.5)] transition-[left,background-color] ${on ? "left-[21px] bg-on-accent" : "left-[2px] bg-fg-2"}`} />
    </button>
  );
}

/**
 * Settings → Notifications: one switch per notification type, grouped TV / Movies / Friends and lists, each saved the moment it is
 * flipped (not with the page's "Save changes"), plus "Per-show settings": the shows where you chose a notification mode of your own,
 * each with a Reset back to what its shelf does.
 */
export function NotificationsSettings({ settings }: { settings: NotificationSettings }) {
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(settings.groups.flatMap((g) => g.items.map((i) => [i.type, i.enabled]))));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [titles, setTitles] = useState(settings.titles);
  const [feed, setFeed] = useState(settings.feedFriendReviews);

  // `/settings#notifications` (from a show's bell): the page streams in, so the browser's own jump may come too early.
  useEffect(() => {
    if (window.location.hash === "#notifications") document.getElementById("notifications")?.scrollIntoView({ block: "start" });
  }, []);

  const toggle = async (item: Item, enabled: boolean) => {
    setError(null);
    setBusy(item.type);
    setOn((s) => ({ ...s, [item.type]: enabled }));
    const r = await setNotificationPrefAction({ type: item.type, enabled }).catch(() => null);
    setBusy(null);
    if (r?.ok) return;
    setOn((s) => ({ ...s, [item.type]: !enabled }));
    setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  /** "Show friends' reviews in Activity" lives in the user's settings, not in the bell prefs. */
  const toggleFeed = async (enabled: boolean) => {
    setError(null);
    setBusy("feed");
    setFeed(enabled);
    const r = await setFeedFriendReviewsAction({ enabled }).catch(() => null);
    setBusy(null);
    if (r?.ok) return;
    setFeed(!enabled);
    setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  const reset = async (id: number) => {
    setError(null);
    setBusy(`show-${id}`);
    const r = await setTitleNotifyAction({ mediaType: "tv", tmdbId: id, mode: null }).catch(() => null);
    setBusy(null);
    if (r?.ok) return setTitles((l) => l.filter((t) => t.tmdbId !== id));
    setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  return (
    <Section id="notifications" title="Notifications" hint="What we tell you about, in the bell and the Notifications page. Each switch saves as you flip it.">
      <div className="max-w-[640px]">
        {settings.groups.map((g, gi) => (
          <div key={g.id} className={gi > 0 ? "mt-7" : ""}>
            <h3 className="mb-1 text-[13px] font-medium uppercase tracking-[0.06em] text-fg-3">{g.label}</h3>
            <ul className="divide-y divide-line border-y border-line">
              {g.items.map((i) => (
                <li key={i.type} className="flex items-center gap-4 py-3">
                  <label htmlFor={`notify-${i.type}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block text-[15px] font-medium leading-snug">{i.label}</span>
                    {i.hint && <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">{i.hint}</span>}
                  </label>
                  <Switch id={`notify-${i.type}`} on={on[i.type] ?? true} busy={busy === i.type} label={i.label} onChange={(v) => void toggle(i, v)} />
                </li>
              ))}
              {g.id === "social" && (
                <li className="flex items-center gap-4 py-3">
                  <label htmlFor="feed-friend-reviews" className="min-w-0 flex-1 cursor-pointer">
                    <span className="block text-[15px] font-medium leading-snug">Show friends’ reviews in Activity</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">Your Friends page lists what friends reviewed, including seasons and episodes. Off keeps review text out of it.</span>
                  </label>
                  <Switch id="feed-friend-reviews" on={feed} busy={busy === "feed"} label="Show friends’ reviews in Activity" onChange={(v) => void toggleFeed(v)} />
                </li>
              )}
            </ul>
          </div>
        ))}

        <h3 className="mb-1 mt-9 text-[13px] font-medium uppercase tracking-[0.06em] text-fg-3">Per-show settings</h3>
        {titles.length === 0 ? (
          <p className="border-y border-line py-3 text-[14px] leading-snug text-fg-3">
            Every show follows its shelf: Watching tells you about every release, Watched and Want to watch about new seasons. Pick something else with the bell on a show’s page and it shows up here.
          </p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {titles.map((t) => (
              <li key={t.tmdbId} className="flex items-center gap-4 py-3">
                <Link href={`/tv/${t.tmdbId}`} className="min-w-0 flex-1 truncate text-[15px] font-medium hover:underline">
                  {t.name}
                </Link>
                <span className="shrink-0 text-[14px] text-fg-2">{NOTIFY_MODES.find((m) => m.mode === t.mode)?.label ?? t.mode}</span>
                <button type="button" disabled={busy === `show-${t.tmdbId}`} onClick={() => void reset(t.tmdbId)} className="shrink-0 text-[13px] text-fg-3 underline decoration-line-3 underline-offset-[3px] hover:text-fg disabled:opacity-60" aria-label={`Reset ${t.name} to its shelf’s default`}>
                  Reset
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-[#ff8a8a]">
            {error}
          </p>
        )}
      </div>
    </Section>
  );
}
