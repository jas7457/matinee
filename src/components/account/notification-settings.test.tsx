import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NOTIFICATION_GROUPS } from "@/lib/notification-types";
import type { NotificationSettings } from "@/lib/notification-prefs";

vi.mock("@/app/tv-actions", () => ({ setGlobalPushAction: vi.fn(), setNotificationPrefAction: vi.fn(), setPushPrefAction: vi.fn(), setTitleNotifyAction: vi.fn() }));
vi.mock("@/app/push-actions", () => ({ removePushDeviceAction: vi.fn(), sendTestPushAction: vi.fn(), subscribePushAction: vi.fn(), unsubscribePushAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { NotificationsSettings } from "./notification-settings";

const settings = (over: { pushEnabled?: boolean; inApp?: Record<string, boolean>; push?: Record<string, boolean> } = {}): NotificationSettings => ({
  pushEnabled: over.pushEnabled ?? true,
  titles: [],
  groups: NOTIFICATION_GROUPS.map((g) => ({ id: g.id, label: g.label, items: g.items.map((i) => ({ type: i.type, label: i.label, hint: i.hint, enabled: over.inApp?.[i.type] ?? true, push: over.push?.[i.type] ?? true })) })),
});
const html = (s: NotificationSettings) => renderToStaticMarkup(<NotificationsSettings settings={s} devices={[]} />);
/** The <button role="switch"> for an id: its aria-checked and disabled flags. */
function sw(markup: string, id: string) {
  const tag = markup.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))?.[0];
  if (!tag) throw new Error(`no switch ${id}`);
  return { on: /aria-checked="true"/.test(tag), disabled: /disabled=""/.test(tag), label: tag.match(/aria-label="([^"]*)"/)?.[1] };
}

describe("Settings → Notifications: departure alerts outside the reference country", () => {
  it("say so under the row when the person's country has none, and nothing for the US", () => {
    const withNote = renderToStaticMarkup(<NotificationsSettings settings={settings()} devices={[]} departuresNote="Not available for Canada yet: we only know when titles leave services in United States." />);
    expect(withNote).toContain("Not available for Canada yet");
    expect(html(settings())).not.toContain("Not available for");
  });
});

describe("Settings → Notifications: In-app and Push per type", () => {
  it("every type has two switches, labelled once per group in a header (In-app, Push)", () => {
    const m = html(settings());
    for (const g of NOTIFICATION_GROUPS) for (const i of g.items) {
      expect(sw(m, `notify-${i.type}`)).toMatchObject({ on: true, disabled: false, label: `${i.label}: in-app` });
      expect(sw(m, `push-${i.type}`)).toMatchObject({ on: true, disabled: false, label: `${i.label}: push` });
    }
    expect(m.match(/<span[^>]*>In-app</g)).toHaveLength(NOTIFICATION_GROUPS.length);
    expect(m.match(/<span[^>]*>Push</g)).toHaveLength(NOTIFICATION_GROUPS.length);
    expect(sw(m, "push-all")).toMatchObject({ on: true, disabled: false, label: "Push alerts" });
  });

  it("the two switches are independent: Push off with In-app on, In-app on with Push off", () => {
    const m = html(settings({ push: { friend_request: false } }));
    expect(sw(m, "notify-friend_request")).toMatchObject({ on: true, disabled: false });
    expect(sw(m, "push-friend_request")).toMatchObject({ on: false, disabled: false });
    expect(sw(m, "push-friend_accepted")).toMatchObject({ on: true, disabled: false });
  });

  it("In-app off: the Push switch of that type reads off and is greyed out (even if its stored choice is on)", () => {
    const m = html(settings({ inApp: { now_streaming: false }, push: { now_streaming: true } }));
    expect(sw(m, "notify-now_streaming")).toMatchObject({ on: false, disabled: false });
    expect(sw(m, "push-now_streaming")).toMatchObject({ on: false, disabled: true });
    expect(sw(m, "push-now_in_theaters")).toMatchObject({ on: true, disabled: false });
  });

  it("the global push switch off: its row says so, every Push switch is greyed but keeps its value, In-app switches are untouched", () => {
    const m = html(settings({ pushEnabled: false, push: { friend_request: false } }));
    expect(sw(m, "push-all")).toMatchObject({ on: false, disabled: false });
    expect(m).toContain("no push alerts on any device");
    expect(sw(m, "push-friend_request")).toMatchObject({ on: false, disabled: true });
    expect(sw(m, "push-friend_accepted")).toMatchObject({ on: true, disabled: true });
    expect(sw(m, "notify-friend_request")).toMatchObject({ on: true, disabled: false });
  });

  it("phone layout: both switches sit in fixed 44px+ columns under the header, and labels get the remaining width", () => {
    const m = html(settings());
    expect(m).toContain("max-[700px]:w-[50px]"); // the switch column (Switch is 50px wide, 30px tall + a 44px hit area, on phones)
    expect(m).toContain("min-w-0 flex-1"); // label column shrinks, never the switches
  });
});
