import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));
vi.mock("@/app/list-actions", () => ({ inviteCandidatesAction: async () => ({ ok: true }), inviteFriendsAction: async () => ({ ok: true }), uninviteFriendAction: async () => ({ ok: true }) }));

import { readFileSync } from "node:fs";
import { inviteFooter } from "./invite-friends";

describe("invite picker footer", () => {
  it("says 'list' for a list and 'smart list' for a smart list (never a literal {api.noun})", () => {
    expect(inviteFooter("list", 0)).toBe("They’ll be able to view the list, not edit it.");
    expect(inviteFooter("smart list", 0)).toBe("They’ll be able to view the smart list, not edit it.");
    expect(inviteFooter("smart list", 3)).toBe("3 selected");
  });
  it("no copy in the file has an unfilled {api.noun} inside a plain string", () => {
    const src = readFileSync("src/components/lists/invite-friends.tsx", "utf8");
    for (const m of src.matchAll(/(["'`])((?:(?!\1).)*\{api\.noun\}(?:(?!\1).)*)\1/g)) expect(m[1] === "`" ? m[2].includes("${api.noun}") : false, m[0]).toBe(true);
  });
});
