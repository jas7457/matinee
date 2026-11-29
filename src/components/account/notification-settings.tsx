"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { setGlobalPushAction, setNotificationPrefAction, setPushPrefAction, setTitleNotifyAction } from "@/app/tv-actions";
import type { NotificationSettings } from "@/lib/notification-prefs";
import { NOTIFY_MODES } from "@/lib/tv-ui";
import { PushSettings } from "@/components/pwa/push-settings";
import type { PushDevice } from "@/lib/push-subscriptions";
import { Section } from "./settings-section";
import { Switch } from "./switch";

type Group = NotificationSettings["groups"][number];
type Item = Group["items"][number];

/** Switch columns: the header labels sit over the switches, so both use the same widths (the Switch is 42px, 50px on phones). */
const col = "flex w-[42px] max-[700px]:w-[50px] shrink-0 justify-center";

/**
 * Settings → Notifications: a global "Push alerts" switch (under "Push on this device"), then per notification type, grouped TV / Movies /
 * Friends and lists, two independent switches: **In-app** (the bell) and **Push** (greyed while In-app is off or the global switch is off;
 * it keeps its value meanwhile). Each is saved the moment it is flipped (not with the page's "Save changes"), plus "Per-show settings": the shows where you chose a notification mode of your own,
 * each with a Reset back to what its shelf does.
 */
export function NotificationsSettings({ settings, devices }: { settings: NotificationSettings; devices: PushDevice[] }) {
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(settings.groups.flatMap((g) => g.items.map((i) => [i.type, i.enabled]))));
  const [pushOn, setPushOn] = useState<Record<string, boolean>>(() => Object.fromEntries(settings.groups.flatMap((g) => g.items.map((i) => [i.type, i.push]))));
  const [globalPush, setGlobalPush] = useState(settings.pushEnabled);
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

  const togglePush = async (item: Item, enabled: boolean) => {
    setError(null);
    setBusy(`push-${item.type}`);
    setPushOn((s) => ({ ...s, [item.type]: enabled }));
    const r = await setPushPrefAction({ type: item.type, enabled }).catch(() => null);
    setBusy(null);
    if (r?.ok) return;
    setPushOn((s) => ({ ...s, [item.type]: !enabled }));
    setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  const toggleGlobal = async (enabled: boolean) => {
    setError(null);
    setBusy("push-all");
    setGlobalPush(enabled);
    const r = await setGlobalPushAction({ enabled }).catch(() => null);
    setBusy(null);
    if (r?.ok) return;
    setGlobalPush(!enabled);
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
        <PushSettings devices={devices}>
          <div className="flex items-center gap-4 border-t border-line py-3">
            <label htmlFor="push-all" className="min-w-0 flex-1 cursor-pointer">
              <span className="block text-[15px] font-medium leading-snug">Push alerts</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">{globalPush ? "Turn off to stop every push alert on all your devices. In-app notifications aren’t affected." : "Off: no push alerts on any device. In-app notifications still arrive."}</span>
            </label>
            <Switch id="push-all" on={globalPush} busy={busy === "push-all"} label="Push alerts" onChange={(v) => void toggleGlobal(v)} />
          </div>
        </PushSettings>
        <p className="mb-5 text-[14px] leading-snug text-fg-2">
          <b className="font-medium text-fg">In-app</b> shows it in Matinee’s bell. <b className="font-medium text-fg">Push</b> also sends it to your devices with push turned on, and needs In-app on.
        </p>
        {settings.groups.map((g, gi) => (
          <div key={g.id} className={gi > 0 ? "mt-7" : ""}>
            <div className="mb-1 flex items-end gap-4">
              <h3 className="min-w-0 flex-1 text-[13px] font-medium uppercase tracking-[0.06em] text-fg-3">{g.label}</h3>
              <div className="flex shrink-0 gap-3 text-[12px] leading-none text-fg-3" aria-hidden>
                <span className={col}>In-app</span>
                <span className={col}>Push</span>
              </div>
            </div>
            <ul className="divide-y divide-line border-y border-line">
              {g.items.map((i) => (
                <li key={i.type} className="flex items-center gap-4 py-3">
                  <label htmlFor={`notify-${i.type}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block text-[15px] font-medium leading-snug">{i.label}</span>
                    {i.hint && <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">{i.hint}</span>}
                  </label>
                  <div className="flex shrink-0 gap-3">
                    <span className={col}>
                      <Switch id={`notify-${i.type}`} on={on[i.type] ?? true} busy={busy === i.type} label={`${i.label}: in-app`} onChange={(v) => void toggle(i, v)} />
                    </span>
                    <span className={col}>
                      <Switch id={`push-${i.type}`} on={(pushOn[i.type] ?? true) && (on[i.type] ?? true)} busy={busy === `push-${i.type}`} disabled={!(on[i.type] ?? true) || !globalPush} label={`${i.label}: push`} onChange={(v) => void togglePush(i, v)} />
                    </span>
                  </div>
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
