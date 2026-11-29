import { describe, expect, it } from "vitest";
import { parseSaveView, readPendingFromHref, SAVE_VIEW, signInHref } from "@/lib/pending-action";
import { saveViewReplay } from "./save-replay";

const el = (name: string) => ({ name }) as unknown as HTMLElement;
const dom = (present: string[]) => (sel: string) => (present.includes(sel) ? el(sel) : null);
const BUTTON = "[data-save-smart-list]";
const BAR = '[role="toolbar"]';

describe("back from sign-in after 'Save as smart list'", () => {
  it("opens the form at the button when it is on screen", () => {
    const r = saveViewReplay(() => ({ ours: true, action: SAVE_VIEW }), dom([BUTTON, BAR]));
    expect(r.handled).toBe(true);
    expect(r.anchor).toMatchObject({ name: BUTTON });
  });
  it("opens the form even when the button isn't there (my defaults equal the filters in the URL): at the filter bar", () => {
    const r = saveViewReplay(() => ({ ours: true, action: SAVE_VIEW }), dom([BAR]));
    expect(r).toMatchObject({ handled: true, anchor: { name: BAR } });
  });
  it("a crafted / stale link (not ours) does nothing and isn't marked handled; ours without a usable action is consumed but opens nothing", () => {
    expect(saveViewReplay(() => ({ ours: false, action: null }), dom([BUTTON, BAR]))).toEqual({ handled: false, anchor: null });
    expect(saveViewReplay(() => ({ ours: true, action: null }), dom([BUTTON, BAR]))).toEqual({ handled: true, anchor: null });
  });
  it("end to end with the nonce guard: only the tab that started the sign-in replays", () => {
    const store = new Map<string, string>();
    const tab = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    const href = new URL("https://x.example/?genres=27");
    const signIn = decodeURIComponent(new URL("https://x.example" + signInHref(SAVE_VIEW, href, tab)).searchParams.get("next")!);
    const back = "https://x.example" + signIn;
    const consume = (h: string, s: typeof tab) => () => readPendingFromHref(h, s, parseSaveView);
    expect(saveViewReplay(consume(back, tab), dom([BAR])).anchor).toMatchObject({ name: BAR });
    // consumed: a second look finds nothing
    expect(saveViewReplay(consume(back, tab), dom([BAR]))).toMatchObject({ anchor: null });
    // no nonce stored in this tab (another browser): skipped
    expect(saveViewReplay(consume(back, { ...tab, getItem: () => null }), dom([BAR])).anchor).toBeNull();
  });
});
