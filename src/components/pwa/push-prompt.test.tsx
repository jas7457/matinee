import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/tv-actions", () => ({ setGlobalPushAction: vi.fn() }));
vi.mock("@/app/push-actions", () => ({ subscribePushAction: vi.fn() }));

import { promptCopy } from "@/lib/push-prompt";
import { PushPrompt, PushPromptCard } from "./push-prompt";

describe("PushPrompt", () => {
  it("renders nothing until a trigger fires (and never on the server)", () => {
    expect(renderToStaticMarkup(<PushPrompt />)).toBe("");
  });

  it("the card: the question, a filled Turn on and a quiet Not now, non-blocking (no backdrop), above the phone tab bar", () => {
    const html = renderToStaticMarkup(<PushPromptCard copy={promptCopy("want_to_watch")} phase="asking" onTurnOn={() => {}} onNotNow={() => {}} />);
    expect(html).toContain("Get a heads-up when it starts streaming?");
    expect(html).toMatch(/<button[^>]*btn btn-primary[^>]*>Turn on</);
    expect(html).toMatch(/<button[^>]*>Not now</);
    expect(html).toContain("Settings → Notifications");
    expect(html).toContain("max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))]");
    expect(html).not.toMatch(/backdrop|aria-modal/);
  });

  it("while working both buttons are disabled; the end states are a short status line, no buttons", () => {
    const working = renderToStaticMarkup(<PushPromptCard copy={promptCopy("friend_accept")} phase="working" onTurnOn={() => {}} onNotNow={() => {}} />);
    expect(working.match(/disabled=""/g)).toHaveLength(2);
    const done = renderToStaticMarkup(<PushPromptCard copy={promptCopy("friend_accept")} phase="done" onTurnOn={() => {}} onNotNow={() => {}} />);
    expect(done).toContain("Notifications are on.");
    expect(done).not.toContain("<button");
    expect(renderToStaticMarkup(<PushPromptCard copy={promptCopy("friend_accept")} phase="failed" onTurnOn={() => {}} onNotNow={() => {}} />)).toContain("Couldn’t turn notifications on");
  });
});
