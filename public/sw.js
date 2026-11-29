/* Matinee service worker. Deliberately minimal and safe:
 *  - push: shows the notification (always, as browsers require) and sets the app badge;
 *  - notificationclick: marks the tapped notification read (an authenticated same-origin POST, before anything opens), then focuses an open
 *    Matinee window and goes to the notification's page, else opens it;
 *  - pushsubscriptionchange: re-subscribes and tells the server;
 *  - NO fetch handler: the browser loads every page itself. (An offline-page fallback here broke the installed iPhone app: navigations
 *    through the Google sign-in redirects failed inside the worker and showed "offline" on every launch. Never intercept navigations.)
 * Served with Cache-Control: no-cache (next.config.ts) so updates arrive on the next load. */
// v3.1: read wait 400 ms (Firefox opens windows only within ~1 s of the tap). v3: notificationclick marks the notification read first (POST /api/notifications/read; the push payload carries its id). v2: removed the offline fetch handler; activate clears the old offline cache.
// The worker's own fetch() calls are NOT a "fetch handler": the worker still never intercepts a page load.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Only same-origin paths: anything else goes home. */
function safeUrl(raw) {
  try {
    const u = new URL(typeof raw === "string" ? raw : "/", self.location.origin);
    return u.origin === self.location.origin ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The notification id a push carries (a uuid) or null: summary and test pushes have none. */
function notificationId(raw) {
  return typeof raw === "string" && UUID.test(raw) ? raw : null;
}

/** Longest the tap waits for the server before opening the page anyway (browsers only let a worker open a window shortly after the tap:
 *  Firefox allows ~1 s, and matchAll + focus still have to fit in it). */
const READ_WAIT_MS = 400;
/** ...and the request itself is dropped after this long (the worker must not hang on a dead network). */
const READ_GIVE_UP_MS = 5000;

/**
 * What a tap does, as plain data (no events, no network): which notification to mark read (null = nothing: summary pushes open
 * /notifications, which marks everything read itself) and where to go.
 */
function clickPlan(data) {
  return { readId: notificationId(data && data.id), url: safeUrl(data && data.url) };
}

/** POST the read mark with the session cookie; resolves (never rejects, never hangs) with the unread count, or null when it failed. */
function markRead(id) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const giveUp = new Promise((resolve) =>
    setTimeout(() => {
      if (ctl) ctl.abort();
      resolve(null);
    }, READ_GIVE_UP_MS),
  );
  const request = fetch("/api/notifications/read", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    signal: ctl ? ctl.signal : undefined,
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j && typeof j.unread === "number" ? j.unread : null))
    .catch(() => null);
  return Promise.race([request, giveUp]);
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Matinee";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    icon: typeof data.icon === "string" ? data.icon : "/icons/icon-192.png",
    badge: typeof data.badge === "string" ? data.badge : "/icons/badge-96.png",
    data: { url: safeUrl(data.url), id: notificationId(data.id) },
  };
  if (typeof data.tag === "string" && data.tag) {
    options.tag = data.tag;
    options.renotify = true; // a bundle that grew replaces itself and alerts again
  }
  const jobs = [self.registration.showNotification(title, options)];
  if (typeof data.unread === "number" && "setAppBadge" in self.navigator) {
    jobs.push((data.unread > 0 ? self.navigator.setAppBadge(data.unread) : self.navigator.clearAppBadge()).catch(() => {}));
  }
  event.waitUntil(Promise.all(jobs));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const plan = clickPlan(event.notification.data);
  event.waitUntil(
    (async () => {
      // 1. Mark it read BEFORE navigating (the page then shows the right bell). A slow or failed request never keeps the page from opening.
      let marked = Promise.resolve(null);
      if (plan.readId) {
        marked = markRead(plan.readId);
        await Promise.race([marked, new Promise((resolve) => setTimeout(resolve, READ_WAIT_MS))]);
      }
      // 2. Open the page.
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const win = list.find((c) => new URL(c.url).origin === self.location.origin);
      let opened = false;
      if (win) {
        try {
          await win.focus();
          if ("navigate" in win) await win.navigate(plan.url);
          opened = true;
        } catch {
          /* fall through: open a new window */
        }
      }
      if (!opened && self.clients.openWindow) await self.clients.openWindow(plan.url);
      // 3. The app badge follows the unread count the server reported.
      const unread = await marked;
      if (typeof unread === "number" && "setAppBadge" in self.navigator) {
        await (unread > 0 ? self.navigator.setAppBadge(unread) : self.navigator.clearAppBadge()).catch(() => {});
      }
    })().catch(() => {}),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription;
      const sub =
        event.newSubscription ||
        (old && old.options && old.options.applicationServerKey
          ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: old.options.applicationServerKey })
          : null);
      if (!sub) return;
      await fetch("/api/push/subscription", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
    })().catch(() => {}),
  );
});
