"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { removePushDeviceAction, sendTestPushAction, subscribePushAction, unsubscribePushAction } from "@/app/push-actions";
import { Switch } from "@/components/account/switch";
import { agoLabel } from "@/lib/format";
import { currentSubscription, deviceNoun, endpointRef, isStandalone, pushSupport, registerServiceWorker, subscribeThisDevice, type PushSupport } from "@/lib/push-client";
import type { PushDevice } from "@/lib/push-subscriptions";
import { InstallCard, IOSInstallSteps } from "./install-card";

const quiet = "shrink-0 text-[13px] text-fg-3 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg disabled:opacity-60";
const outline = "hit press inline-flex h-9 items-center rounded-full border border-line-3 px-4 text-sm font-medium text-fg transition-colors hover:border-fg-3 disabled:opacity-60";

type Env = { support: PushSupport; permission: NotificationPermission | "unsupported"; noun: string };

/**
 * Settings → Notifications → "Push notifications": the per-device switch ("Push on this device": the permission prompt only appears when you
 * flip it), what the state is ("On for this iPhone", "Blocked in browser settings", "Install the app first on iPhone"), a test notification and the
 * list of devices with Remove. Below: In-app and Push switches per notification type, plus the global push switch in `children`. Endpoints never reach this component: devices are
 * shown by label, and this browser finds its own row by a hash of its endpoint (`ref`).
 */
export function PushSettings({ devices: initial, children }: { devices: PushDevice[]; /** Extra rows inside the block, under "Push on this device" (the global push switch). */ children?: ReactNode }) {
  const router = useRouter();
  const [devices, setDevices] = useState(initial);
  const [env, setEnv] = useState<Env | null>(null);
  const [myRef, setMyRef] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  // The server list changed (after router.refresh): adopt it.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setDevices(initial);
  }
  useEffect(() => {
    const ua = navigator.userAgent;
    const touch = navigator.maxTouchPoints;
    const support = pushSupport({ ua, maxTouchPoints: touch, standalone: isStandalone(), hasServiceWorker: "serviceWorker" in navigator, hasPushManager: "PushManager" in window, hasNotification: "Notification" in window });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what this browser can do only exists in the browser
    setEnv({ support, permission: "Notification" in window ? Notification.permission : "unsupported", noun: deviceNoun(ua, touch) });
    void registerServiceWorker();
    void currentSubscription().then((s) => (s ? endpointRef(s.endpoint) : null)).then(setMyRef).catch(() => {});
  }, []);

  const here = myRef ? devices.find((d) => d.ref === myRef) ?? null : null;
  const on = here !== null && env?.permission === "granted";

  const enable = async () => {
    setNote(null);
    setBusy("device");
    try {
      // The permission prompt must come straight from the tap, before anything else is awaited.
      const permission = await Notification.requestPermission();
      setEnv((e) => (e ? { ...e, permission } : e));
      if (permission !== "granted") {
        setNote({ text: permission === "denied" ? "Notifications are blocked for Matinee. Allow them in your browser or phone settings, then try again." : "Permission wasn’t given, so nothing was turned on.", error: true });
        return;
      }
      await registerServiceWorker();
      const sub = await subscribeThisDevice();
      const r = await subscribePushAction(sub);
      if (!r.ok) {
        setNote({ text: r.error, error: true });
        return;
      }
      setMyRef(r.device.ref);
      setDevices((l) => [...l.filter((d) => d.id !== r.device.id && d.ref !== r.device.ref), { ...r.device, addedAt: new Date(r.device.addedAt) }]);
      router.refresh();
    } catch {
      setNote({ text: "Couldn’t turn push on for this device. Please try again.", error: true });
    } finally {
      setBusy(null);
    }
  };

  const disable = async () => {
    setNote(null);
    setBusy("device");
    try {
      const sub = await currentSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await unsubscribePushAction({ endpoint });
      }
      if (here) setDevices((l) => l.filter((d) => d.id !== here.id));
      setMyRef(null);
    } catch {
      setNote({ text: "Couldn’t turn push off for this device. Please try again.", error: true });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (d: PushDevice) => {
    setNote(null);
    setBusy(d.id);
    const r = await removePushDeviceAction({ id: d.id }).catch(() => null);
    setBusy(null);
    if (!r?.ok) return setNote({ text: r && !r.ok ? r.error : "Couldn’t remove it. Please try again.", error: true });
    setDevices((l) => l.filter((x) => x.id !== d.id));
    if (d.ref === myRef) {
      await (await currentSubscription())?.unsubscribe().catch(() => {});
      setMyRef(null);
    }
  };

  const test = async () => {
    setNote(null);
    setBusy("test");
    const r = await sendTestPushAction().catch(() => null);
    setBusy(null);
    if (!r?.ok) return setNote({ text: r && !r.ok ? r.error : "Couldn’t send it. Please try again.", error: true });
    setNote(r.sent > 0 ? { text: `Sent to ${r.sent === 1 ? "1 device" : `${r.sent} devices`}. It should arrive in a moment.` } : { text: r.configured ? "No device accepted it. Try turning push off and on again for this device." : "Push isn’t switched on on the server yet (its keys aren’t set).", error: true });
  };

  const status = !env
    ? ""
    : env.support === "ios-needs-install"
      ? `Install the app first on ${env.noun}`
      : env.support === "unsupported"
        ? "This browser can’t receive push notifications"
        : env.permission === "denied"
          ? "Blocked in browser settings"
          : on
            ? `On for this ${env.noun}`
            : `Off on this ${env.noun}`;
  const usable = env?.support === "supported" && env.permission !== "denied";

  return (
    <div className="mb-9">
      <h3 className="mb-1 text-[13px] font-medium uppercase tracking-[0.06em] text-fg-3">Push notifications</h3>
      <div className="border-y border-line">
        <div className="flex items-center gap-4 py-3">
          <label htmlFor="push-device" className="min-w-0 flex-1 cursor-pointer">
            <span className="block text-[15px] font-medium leading-snug">Push on this device</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-fg-3" role="status">
              {status || "Checking…"}
            </span>
          </label>
          <Switch id="push-device" on={on} busy={busy === "device" || !env || !usable} label="Push on this device" onChange={(v) => void (v ? enable() : disable())} />
        </div>
        {env?.support === "ios-needs-install" && <IOSInstallSteps className="pb-3.5" />}
        {env?.permission === "denied" && env.support === "supported" && <p className="pb-3.5 text-[13px] leading-snug text-fg-3">Allow notifications for this site in your browser’s site settings (or in Settings → Notifications on your phone), then come back and switch this on.</p>}
        {on && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3">
            <button type="button" onClick={() => void test()} disabled={busy === "test"} className={outline}>
              Send test notification
            </button>
            <span className="text-[13px] text-fg-3">Which alerts are sent is set by the switches below.</span>
          </div>
        )}
        {children}
      </div>
      {/* On an iPhone the steps are already under the switch. */}
      {env?.support !== "ios-needs-install" && <InstallCard where="settings" className="border-t-0" />}
      {note && (
        <p role={note.error ? "alert" : "status"} className={`mt-3 text-sm ${note.error ? "text-[#ff8a8a]" : "text-fg-2"}`}>
          {note.text}
        </p>
      )}

      {devices.length > 0 && (
        <>
          <h4 className="mb-1 mt-6 text-[13px] font-medium uppercase tracking-[0.06em] text-fg-3">Your devices</h4>
          <ul className="divide-y divide-line border-y border-line">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium leading-snug">
                    {d.label}
                    {d.ref === myRef && <span className="ml-2 rounded-md border border-line-2 px-1.5 py-[3px] align-[1px] text-[11px] font-semibold leading-none text-fg-3">This device</span>}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">
                    Added {agoLabel(new Date(d.addedAt))}
                    {d.lastSuccessAt ? ` · last delivered ${agoLabel(new Date(d.lastSuccessAt))}` : ""}
                    {d.failing ? " · not responding" : ""}
                  </span>
                </span>
                <button type="button" onClick={() => void remove(d)} disabled={busy === d.id} className={quiet} aria-label={`Remove ${d.label}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
