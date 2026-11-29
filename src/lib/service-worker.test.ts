/** Runs public/sw.js in a vm with a fake service worker scope: push, click, subscription change; no fetch handler. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

type Handler = (e: Record<string, unknown>) => void;

function load() {
  const handlers: Record<string, Handler> = {};
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const badge = vi.fn(async () => {});
  const clearBadge = vi.fn(async () => {});
  const opened: string[] = [];
  let windows: { url: string; focus: () => Promise<void>; navigate?: (u: string) => Promise<void> }[] = [];
  const fetchMock = vi.fn();
  const subscribe = vi.fn(async () => ({ toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: { p256dh: "p", auth: "a" } }) }));
  const cacheStore = new Map<string, unknown>();
  const self = {
    location: { origin: "https://matinee.test" },
    navigator: { setAppBadge: badge, clearAppBadge: clearBadge },
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }), pushManager: { subscribe } },
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (u: string) => void opened.push(u) },
    skipWaiting: async () => {},
    addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
  };
  const caches = {
    open: async () => ({ add: async () => void cacheStore.set("/offline.html", new Response("offline page")) }),
    keys: async () => ["old", "matinee-offline-v1"],
    delete: vi.fn(async () => true),
    match: async (u: string) => cacheStore.get(u),
  };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches, URL, Request: class FakeRequest {}, Response, fetch: fetchMock, Promise, JSON, setTimeout, RegExp, AbortController });
  /** Fire an event and return what it passed to waitUntil / respondWith. */
  const fire = async (type: string, e: Record<string, unknown> = {}) => {
    let waited: Promise<unknown> = Promise.resolve();
    let responded: Promise<unknown> | null = null;
    handlers[type]({ ...e, waitUntil: (p: Promise<unknown>) => (waited = p), respondWith: (p: Promise<unknown>) => (responded = p) });
    await waited;
    return responded ? await responded : undefined;
  };
  return { fire, shown, badge, clearBadge, opened, setWindows: (w: typeof windows) => (windows = w), fetchMock, subscribe, caches, handlers };
}

const pushEvent = (data: unknown) => ({ data: { json: () => data } });

describe("public/sw.js", () => {
  it("push: always shows a notification (title, body, icon, tag) and sets the app badge to the unread count", async () => {
    const sw = load();
    await sw.fire("push", pushEvent({ title: "Severance", body: "New episode, S2 E5.", url: "/tv/1?season=2#seasons", tag: "matinee-1", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", unread: 3 }));
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0]).toMatchObject({ title: "Severance", options: { body: "New episode, S2 E5.", tag: "matinee-1", renotify: true, icon: "/icons/icon-192.png", data: { url: "/tv/1?season=2#seasons" } } });
    expect(sw.badge).toHaveBeenCalledWith(3);
    await sw.fire("push", pushEvent({ title: "x", unread: 0 }));
    expect(sw.clearBadge).toHaveBeenCalled();
  });

  it("push: a payload that isn't JSON (or is empty) still shows a notification, as browsers require", async () => {
    const sw = load();
    await sw.fire("push", { data: { json: () => { throw new Error("not json"); } } });
    await sw.fire("push", {});
    expect(sw.shown.map((s) => s.title)).toEqual(["Matinee", "Matinee"]);
  });

  it("push: a url to another site is replaced by the home page (only same-origin paths open)", async () => {
    const sw = load();
    await sw.fire("push", pushEvent({ title: "t", url: "https://evil.example/phish" }));
    await sw.fire("push", pushEvent({ title: "t", url: "javascript:alert(1)" }));
    expect(sw.shown.map((s) => (s.options.data as { url: string }).url)).toEqual(["/", "/"]);
  });

  it("click: focuses an open Matinee window and navigates it; otherwise opens the url", async () => {
    const sw = load();
    const close = vi.fn();
    const focus = vi.fn(async () => {});
    const navigate = vi.fn(async () => {});
    sw.setWindows([{ url: "https://other.example/", focus: vi.fn(async () => {}) }, { url: "https://matinee.test/library", focus, navigate }]);
    await sw.fire("notificationclick", { notification: { close, data: { url: "/friends?tab=requests" } } });
    expect(close).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/friends?tab=requests");
    expect(sw.opened).toEqual([]);

    sw.setWindows([]);
    await sw.fire("notificationclick", { notification: { close, data: { url: "/notifications" } } });
    expect(sw.opened).toEqual(["/notifications"]);
    await sw.fire("notificationclick", { notification: { close, data: { url: "//evil.example" } } });
    expect(sw.opened[1]).toBe("/");
  });

  const ID = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";

  it("push: the notification's id rides along in the notification's data (only a uuid; anything else is dropped)", async () => {
    const sw = load();
    await sw.fire("push", pushEvent({ title: "t", url: "/friends", id: ID }));
    await sw.fire("push", pushEvent({ title: "t", url: "/notifications", id: "not-a-uuid" }));
    await sw.fire("push", pushEvent({ title: "t", url: "/notifications" }));
    expect(sw.shown.map((s) => (s.options.data as { id: string | null }).id)).toEqual([ID, null, null]);
  });

  it("click: marks the notification read with a cookie-carrying POST to our own endpoint, and only THEN navigates", async () => {
    const sw = load();
    const order: string[] = [];
    sw.fetchMock.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push("read");
      return { ok: true, json: async () => ({ ok: true, unread: 2 }) };
    });
    sw.setWindows([{ url: "https://matinee.test/", focus: async () => void order.push("focus"), navigate: async () => void order.push("navigate") }]);
    await sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/friends?tab=requests", id: ID } } });
    expect(order).toEqual(["read", "focus", "navigate"]);
    expect(sw.fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = sw.fetchMock.mock.calls[0] as [string, { method: string; credentials: string; headers: Record<string, string>; body: string }];
    expect(url).toBe("/api/notifications/read"); // same origin, relative: the CSP's connect-src 'self' covers it
    expect(init).toMatchObject({ method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
    expect(JSON.parse(init.body)).toEqual({ id: ID });
    expect(sw.badge).toHaveBeenCalledWith(2); // the app badge follows the server's unread count
  });

  it("click: with no open window the read still happens first, then the url opens; a zero unread count clears the badge", async () => {
    const sw = load();
    sw.fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, unread: 0 }) });
    await sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/l/movie-night", id: ID } } });
    expect(sw.fetchMock).toHaveBeenCalledTimes(1);
    expect(sw.opened).toEqual(["/l/movie-night"]);
    expect(sw.clearBadge).toHaveBeenCalled();
  });

  it("click: a failing or hanging read request never keeps the page from opening", async () => {
    const sw = load();
    sw.fetchMock.mockRejectedValue(new Error("offline"));
    await sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/friends", id: ID } } });
    expect(sw.opened).toEqual(["/friends"]);
    sw.fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({ ok: false }) });
    await sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/friends", id: ID } } });
    expect(sw.opened).toEqual(["/friends", "/friends"]);
    // hanging: it stops waiting after under a second and opens the page anyway (the request itself is abandoned after 5 s)
    sw.fetchMock.mockReturnValue(new Promise(() => {}));
    const t0 = Date.now();
    void sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/lists", id: ID } } });
    while (sw.opened.length < 3 && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 25));
    expect(sw.opened[2]).toBe("/lists");
    expect(Date.now() - t0).toBeLessThan(2000);
  }, 10_000);

  it("click: a summary push (no id) writes nothing: it just opens /notifications, which marks everything read itself", async () => {
    const sw = load();
    await sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/notifications" } } });
    await sw.fire("notificationclick", { notification: { close: () => {}, data: { url: "/notifications", id: "../../x" } } }); // not a uuid: ignored
    expect(sw.fetchMock).not.toHaveBeenCalled();
    expect(sw.opened).toEqual(["/notifications", "/notifications"]);
  });

  it("pushsubscriptionchange: re-subscribes with the same key and POSTs the new subscription to the server", async () => {
    const sw = load();
    sw.fetchMock.mockResolvedValue({ ok: true });
    await sw.fire("pushsubscriptionchange", { oldSubscription: { options: { applicationServerKey: new Uint8Array([4, 1]) } } });
    expect(sw.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([4, 1]) });
    expect(sw.fetchMock).toHaveBeenCalledWith("/api/push/subscription", expect.objectContaining({ method: "POST", credentials: "same-origin" }));
    const sent = JSON.parse((sw.fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(sent.endpoint).toBe("https://fcm.googleapis.com/fcm/send/new");
    // a failing network never throws out of the handler
    sw.fetchMock.mockRejectedValue(new Error("offline"));
    await expect(sw.fire("pushsubscriptionchange", { newSubscription: { toJSON: () => ({ endpoint: "https://fcm.googleapis.com/x", keys: {} }) } })).resolves.toBeUndefined();
  });

  it("fetch: there is NO fetch handler (navigations are never intercepted: an offline fallback broke sign-in redirects in the installed iPhone app)", () => {
    const sw = load();
    expect(sw.handlers.fetch).toBeUndefined();
    const src = readFileSync("public/sw.js", "utf8");
    expect(src).not.toMatch(/addEventListener\(\s*["']fetch["']/);
    expect(src).not.toMatch(/cache\.(add|put|addAll)\(/);
  });

  it("activate: drops every cache (incl. the old offline-page cache) and claims clients", async () => {
    const sw = load();
    await sw.fire("activate");
    expect(sw.caches.delete).toHaveBeenCalledWith("old");
    expect(sw.caches.delete).toHaveBeenCalledWith("matinee-offline-v1");
  });
});
