import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { enablePush, markPromptShown, promptCopy, promptShown, PUSH_PROMPT_EVENT, requestPushPrompt, shouldShowPrompt, type EnableDeps } from "./push-prompt";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("when the prompt may show", () => {
  const base = { permission: "default" as const, support: "supported" as const, shown: false };
  it("only with permission 'default' on a device that can do push, and not yet shown", () => {
    expect(shouldShowPrompt(base)).toBe(true);
    expect(shouldShowPrompt({ ...base, permission: "granted" })).toBe(false);
    expect(shouldShowPrompt({ ...base, permission: "denied" })).toBe(false);
    expect(shouldShowPrompt({ ...base, permission: "unsupported" })).toBe(false);
    expect(shouldShowPrompt({ ...base, support: "unsupported" })).toBe(false);
    expect(shouldShowPrompt({ ...base, support: "ios-needs-install" })).toBe(false); // an iPhone Safari tab: web push needs the installed app
    expect(shouldShowPrompt({ ...base, shown: true })).toBe(false);
  });

  it("once across both triggers: after the first one is shown, nothing else is (any trigger, any later visit on this device)", () => {
    const store = memory();
    const ask = (trigger: string) => {
      void trigger;
      const ok = shouldShowPrompt({ ...base, shown: promptShown(store) });
      if (ok) markPromptShown(store);
      return ok;
    };
    expect(ask("want_to_watch")).toBe(true);
    expect(ask("friend_request")).toBe(false);
    expect(ask("friend_accept")).toBe(false);
    expect(ask("want_to_watch")).toBe(false);
    // a fresh page load on the same device reads the same memory
    expect(promptShown(store)).toBe(true);
  });

  it("when the browser can't remember (storage blocked / throwing), the prompt is not shown (we never nag)", () => {
    expect(promptShown(null)).toBe(true);
    expect(promptShown({ getItem: () => { throw new Error("blocked"); }, setItem: () => {} })).toBe(true);
    expect(() => markPromptShown({ getItem: () => null, setItem: () => { throw new Error("blocked"); } })).not.toThrow();
  });
});

describe("copy", () => {
  it("is tied to what the person just did", () => {
    expect(promptCopy("want_to_watch").title).toBe("Get a heads-up when it starts streaming?");
    expect(promptCopy("want_to_watch_show").title).toBe("Get a heads-up when new episodes arrive?");
    expect(promptCopy("friend_request", { handle: "sam" }).title).toBe("Get notified when @sam accepts?");
    expect(promptCopy("friend_request").title).toBe("Get notified when they accept?");
    expect(promptCopy("friend_accept").title).toMatch(/friends/);
    expect(promptCopy("want_to_watch").body).toMatch(/Settings → Notifications/);
  });
});

describe("Turn on", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } };
  type Mocked = { [K in keyof EnableDeps]: ReturnType<typeof vi.fn<EnableDeps[K]>> };
  const deps = (over: Partial<EnableDeps> = {}): Mocked =>
    ({
      requestPermission: vi.fn(async () => "granted" as NotificationPermission),
      subscribe: vi.fn(async () => sub),
      saveDevice: vi.fn(async () => ({ ok: true })),
      turnOnGlobal: vi.fn(async () => ({ ok: true })),
      ...over,
    }) as Mocked;

  it("asks the browser first, subscribes this device, saves it, and turns the global push switch on", async () => {
    const d = deps();
    expect(await enablePush(d)).toBe("on");
    expect(d.requestPermission).toHaveBeenCalledTimes(1);
    expect(d.subscribe).toHaveBeenCalledTimes(1);
    expect(d.saveDevice).toHaveBeenCalledWith(sub);
    expect(d.turnOnGlobal).toHaveBeenCalledTimes(1);
    expect(d.requestPermission.mock.invocationCallOrder[0]).toBeLessThan(d.subscribe.mock.invocationCallOrder[0]);
  });

  it("denied or dismissed in the native dialog: nothing is subscribed or saved, no switch is touched", async () => {
    for (const [perm, out] of [["denied", "denied"], ["default", "dismissed"]] as const) {
      const d = deps({ requestPermission: vi.fn(async () => perm) });
      expect(await enablePush(d)).toBe(out);
      expect(d.subscribe).not.toHaveBeenCalled();
      expect(d.saveDevice).not.toHaveBeenCalled();
      expect(d.turnOnGlobal).not.toHaveBeenCalled();
    }
  });

  it("a failure anywhere is 'error' (never a throw): subscribe throws, the server refuses the device, the switch can't be saved", async () => {
    expect(await enablePush(deps({ subscribe: vi.fn(async () => { throw new Error("no sw"); }) }))).toBe("error");
    expect(await enablePush(deps({ saveDevice: vi.fn(async () => ({ ok: false })) }))).toBe("error");
    expect(await enablePush(deps({ turnOnGlobal: vi.fn(async () => ({ ok: false })) }))).toBe("error");
  });
});

describe("triggers", () => {
  it("requestPushPrompt dispatches one window event with the trigger (and does nothing without a window)", () => {
    expect(() => requestPushPrompt("want_to_watch")).not.toThrow(); // node: no window
    const events: Event[] = [];
    vi.stubGlobal("window", { dispatchEvent: (e: Event) => events.push(e) });
    requestPushPrompt("friend_request", { handle: "sam" });
    vi.unstubAllGlobals();
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe(PUSH_PROMPT_EVENT);
    expect((events[0] as CustomEvent).detail).toEqual({ trigger: "friend_request", handle: "sam" });
  });

  it("the three places that change things call it only after the server said yes: Want to watch (titles provider), Add friend and Accept (person actions); the prompt is mounted once in the layout", () => {
    const titles = readFileSync("src/components/titles-provider.tsx", "utf8");
    expect(titles).toMatch(/saved && status === "want_to_watch"\) requestPushPrompt\(id < 0 \? "want_to_watch_show" : "want_to_watch"\)/);
    const people = readFileSync("src/components/social/person-actions.tsx", "utf8");
    expect(people).toContain('sendFriendRequestAction(h), undefined, "friend_request"');
    expect(people).toContain('accept: true }), undefined, "friend_accept"');
    expect(people.indexOf("if (!r.ok)")).toBeLessThan(people.indexOf("if (pushTrigger) requestPushPrompt")); // after the failure return
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("<PushPrompt />");
  });
});
