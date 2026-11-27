"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { setNotificationPrefAction, setTitleNotifyAction } from "@/app/tv-actions";
import type { NotificationSettings } from "@/lib/notification-prefs";
import { NOTIFY_MODES } from "@/lib/tv-ui";
import { PushSettings } from "@/components/pwa/push-settings";
import type { PushDevice } from "@/lib/push-subscriptions";
import { Section } from "./settings-section";
import { Switch } from "./switch";

type Group = NotificationSettings["groups"][number];
type Item = Group["items"][number];

/**
 * Settings → Notifications: one switch per notification type, grouped TV / Movies / Friends and lists, each saved the moment it is
 * flipped (not with the page's "Save changes"), plus "Per-show settings": the shows where you chose a notification mode of your own,
 * each with a Reset back to what its shelf does.
 */
export function NotificationsSettings({ settings, devices }: { settings: NotificationSettings; devices: PushDevice[] }) {
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(settings.groups.flatMap((g) => g.items.map((i) => [i.type, i.enabled]))));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [titles, setTitles] = useState(settings.titles);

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

  const reset = async (id: number) => {
    setError(null);
    setBusy(`show-${id}`);
    const r = await setTitleNotifyAction({ mediaType: "tv", tmdbId: id, mode: null }).catch(() => null);
    setBusy(null);
    if (r?.ok) return setTitles((l) => l.filter((t) => t.tmdbId !== id));
    setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  return (
    <Section id="notifications" title="Notifications" hint="What we tell you about. Each switch saves as you flip it.">
      <div className="max-w-[640px]">
        <PushSettings devices={devices} />
        <p className="mb-5 text-[14px] leading-snug text-fg-2">Each one shows in Matinee’s 🔔 and, on devices with push turned on, pops up there too.</p>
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
