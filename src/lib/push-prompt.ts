/**
 * The contextual "turn on notifications?" prompt (backlog #8): everything that can be decided without a browser, tested in push-prompt.test.ts.
 * No server imports; the pieces that touch the browser are passed in.
 *
 * Rules: shown only right after the user did something that makes alerts useful (put a title on Want to watch, sent / accepted a friend
 * request), only when the browser's permission is still "default" AND this device can receive web push (an iPhone / iPad Safari tab can't:
 * web push there needs the installed app, so no prompt at all, Settings explains the install), and **at most once per device, across both
 * triggers**: the moment it is shown it is remembered (`localStorage`), whatever the answer (Turn on, Not now, closed, ignored, native dialog
 * dismissed), so nobody is asked twice. The memory is per device on purpose (permission is per browser; a laptop "Not now" must not hide the
 * offer on a phone) and holds no personal data, so it needs no server table. If the browser forgets it (storage cleared) the worst case is one
 * more ask while the permission is still "default".
 */
import type { PushSupport } from "./push-client";

export type PushPromptTrigger = "want_to_watch" | "want_to_watch_show" | "friend_request" | "friend_accept";

export const PUSH_PROMPT_EVENT = "matinee:push-prompt";
export const PUSH_PROMPT_KEY = "matinee:push-prompt-shown";

/** Called after the user's action succeeded: the mounted `PushPrompt` decides whether to show anything. Does nothing on the server. */
export function requestPushPrompt(trigger: PushPromptTrigger, detail: { handle?: string } = {}): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PUSH_PROMPT_EVENT, { detail: { trigger, ...detail } }));
}

type Store = Pick<Storage, "getItem" | "setItem">;

/** Has the prompt been shown on this device? (Storage blocked / unavailable counts as shown: when we can't remember, we don't ask.) */
export function promptShown(store: Store | null): boolean {
  if (!store) return true;
  try {
    return store.getItem(PUSH_PROMPT_KEY) !== null;
  } catch {
    return true;
  }
}
export function markPromptShown(store: Store | null, now = new Date()): void {
  try {
    store?.setItem(PUSH_PROMPT_KEY, now.toISOString());
  } catch {
    /* storage blocked */
  }
}

/** Show it? Only while the permission is "default" on a device that can do push, and never twice. */
export function shouldShowPrompt(env: { permission: NotificationPermission | "unsupported"; support: PushSupport; shown: boolean }): boolean {
  return env.permission === "default" && env.support === "supported" && !env.shown;
}

/** The question, tied to what the person just did (a show vs a movie, a request sent vs accepted). */
export function promptCopy(trigger: PushPromptTrigger, detail: { handle?: string } = {}): { title: string; body: string } {
  const body = "Alerts show up on this device. You can change them any time in Settings → Notifications.";
  switch (trigger) {
    case "want_to_watch":
      return { title: "Get a heads-up when it starts streaming?", body };
    case "want_to_watch_show":
      return { title: "Get a heads-up when new episodes arrive?", body };
    case "friend_request":
      return { title: detail.handle ? `Get notified when @${detail.handle} accepts?` : "Get notified when they accept?", body };
    case "friend_accept":
      return { title: "Get notified about your friends’ reviews and lists?", body };
  }
}

export type EnableDeps = {
  /** `Notification.requestPermission()`: must be the first thing that runs after the tap (the native dialog). */
  requestPermission: () => Promise<NotificationPermission>;
  /** Registers the worker and subscribes this browser to push (`registerServiceWorker` + `subscribeThisDevice`). */
  subscribe: () => Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }>;
  /** `subscribePushAction`: saves the device for the session user. */
  saveDevice: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) => Promise<{ ok: boolean }>;
  /** `setGlobalPushAction({ enabled: true })`: the user just said yes, so the global push switch must not stay off. */
  turnOnGlobal: () => Promise<{ ok: boolean }>;
};
export type EnableResult = "on" | "denied" | "dismissed" | "error";

/** "Turn on": native permission dialog → subscribe this device → save it → make sure the global push switch is on. Never throws. */
export async function enablePush(d: EnableDeps): Promise<EnableResult> {
  try {
    const permission = await d.requestPermission();
    if (permission === "denied") return "denied";
    if (permission !== "granted") return "dismissed";
    const sub = await d.subscribe();
    if (!(await d.saveDevice(sub)).ok) return "error";
    if (!(await d.turnOnGlobal()).ok) return "error";
    return "on";
  } catch {
    return "error";
  }
}
