import { describe, expect, it } from "vitest";
import { canEditNote, canRemoveItem, isListedFor, listAccess, listPath, shareInfo, type ListVisibility, type ViewerFacts } from "./list-access";

const OWNER = "owner";
const base: ViewerFacts = { userId: null, isCollaborator: false, isFriend: false, blocked: false, tokenOk: false };
const VIS: ListVisibility[] = ["private", "invited", "link", "friends", "public"];
const access = (visibility: ListVisibility, v: Partial<ViewerFacts>, collaborative = false) => listAccess({ ownerId: OWNER, visibility, collaborative }, { ...base, ...v });

/** Who can VIEW (no token), per visibility. */
const WHO = {
  owner: { userId: OWNER },
  collaborator: { userId: "c", isCollaborator: true },
  friend: { userId: "f", isFriend: true },
  stranger: { userId: "s" },
  signedOut: {},
  invitedFriend: { userId: "i", isFriend: true, isInvited: true },
  invitedButUnfriended: { userId: "i", isInvited: true },
  blockedInvitedFriend: { userId: "i", isFriend: true, isInvited: true, blocked: true },
  blockedFriend: { userId: "f", isFriend: true, blocked: true },
  blockedCollaborator: { userId: "c", isCollaborator: true, blocked: true },
} as const;

describe("list permission matrix: who can view (without the link)", () => {
  const expected: Record<keyof typeof WHO, [boolean, boolean, boolean, boolean, boolean]> = {
    //                       private invited link   friends public
    owner: [true, true, true, true, true],
    collaborator: [true, true, true, true, true],
    friend: [false, false, false, true, true],
    invitedFriend: [false, true, false, true, true],
    invitedButUnfriended: [false, false, false, false, true],
    stranger: [false, false, false, false, true],
    signedOut: [false, false, false, false, true],
    blockedInvitedFriend: [false, false, false, false, false],
    blockedFriend: [false, false, false, false, false],
    blockedCollaborator: [false, false, false, false, false],
  };
  for (const [who, row] of Object.entries(expected) as [keyof typeof WHO, boolean[]][]) {
    it(who, () => {
      VIS.forEach((vis, i) => expect(access(vis, WHO[who]).canView, `${who} / ${vis}`).toBe(row[i]));
    });
  }
});

describe("Specific friends (invited): view only", () => {
  it("an invited friend views but never edits, adds, reorders or manages; they can leave and copy", () => {
    const a = access("invited", WHO.invitedFriend);
    expect(a).toMatchObject({ role: "viewer", canView: true, canAdd: false, canEditDetails: false, canReorder: false, canModerate: false, canManageCollaborators: false, canRegenerateLink: false, canDelete: false, canJoin: false, canLeave: true, canDuplicate: true });
    expect(canRemoveItem(a, "i", "i")).toBe(false);
  });
  it("friends who weren't invited, strangers and signed-out visitors see nothing, even with a stray token on a non-open list", () => {
    for (const w of [WHO.friend, WHO.stranger, WHO.signedOut]) expect(access("invited", w).canView).toBe(false);
    expect(access("invited", { userId: "f", isFriend: true, tokenOk: true }).canView).toBe(false);
  });
  it("the invite only counts while the list is Specific friends", () => {
    expect(access("private", WHO.invitedFriend).canView).toBe(false);
    expect(access("link", WHO.invitedFriend).canView).toBe(false);
  });
  it("only the owner may delete; nobody else gets canDelete", () => {
    for (const vis of VIS) {
      for (const [who, w] of Object.entries(WHO)) expect(access(vis, w).canDelete, `${who} / ${vis}`).toBe(who === "owner");
    }
  });
  it("is listed only for the invited friend (Shared with you), never on a profile for others", () => {
    expect(isListedFor({ ownerId: OWNER, visibility: "invited" }, { ...base, userId: "i", isFriend: true, isInvited: true })).toBe(true);
    expect(isListedFor({ ownerId: OWNER, visibility: "invited" }, { ...base, userId: "f", isFriend: true })).toBe(false);
    expect(isListedFor({ ownerId: OWNER, visibility: "invited" }, { ...base })).toBe(false);
    expect(isListedFor({ ownerId: OWNER, visibility: "invited" }, { ...base, userId: "i", isFriend: true, isInvited: true, blocked: true })).toBe(false);
  });
});

describe("the share link", () => {
  it("a valid link lets anyone (signed in or not) view a link-visibility list, but not a private or friends one", () => {
    expect(access("link", { tokenOk: true }).canView).toBe(true);
    expect(access("link", { userId: "s", tokenOk: true }).canView).toBe(true);
    expect(access("private", { tokenOk: true }).canView).toBe(false);
    expect(access("friends", { userId: "s", tokenOk: true }).canView).toBe(false);
    expect(access("link", { tokenOk: false }).canView).toBe(false);
  });
  it("an open (collaborative) list can be viewed with the link whatever its visibility, so you can see what you join", () => {
    for (const vis of VIS) expect(access(vis, { userId: "s", tokenOk: true }, true).canView, vis).toBe(true);
    expect(access("private", { userId: "s" }, true).canView).toBe(false); // no link, no view
  });
  it("blocked people can't use the link either", () => {
    expect(access("link", { userId: "s", tokenOk: true, blocked: true }).canView).toBe(false);
    expect(access("private", { userId: "s", tokenOk: true, blocked: true }, true).canJoin).toBe(false);
  });
});

describe("joining", () => {
  const open = (v: Partial<ViewerFacts>, collaborative = true) => access("private", { tokenOk: true, ...v }, collaborative);
  it("needs: signed in, a collaborative list, the current token, not blocked, not already a member", () => {
    expect(open({ userId: "s" }).canJoin).toBe(true);
    expect(open({}).canJoin).toBe(false); // signed out
    expect(open({ userId: "s" }, false).canJoin).toBe(false); // not collaborative
    expect(open({ userId: "s", tokenOk: false }).canJoin).toBe(false); // wrong / regenerated token
    expect(open({ userId: "s", blocked: true }).canJoin).toBe(false);
    expect(open({ userId: "c", isCollaborator: true }).canJoin).toBe(false);
    expect(open({ userId: OWNER }).canJoin).toBe(false);
  });
  it("joining is the only way to add: a plain viewer of a public collaborative list can't add", () => {
    const a = access("public", { userId: "s" }, true);
    expect(a.canView).toBe(true);
    expect(a.canAdd).toBe(false);
    expect(a.canJoin).toBe(false); // no token
  });
});

describe("roles and abilities", () => {
  it("owner can do everything", () => {
    const a = access("private", WHO.owner);
    expect(a).toMatchObject({ role: "owner", canAdd: true, canEditDetails: true, canReorder: true, canModerate: true, canManageCollaborators: true, canRegenerateLink: true, canDelete: true, canLeave: false });
  });
  it("collaborators add, but can't edit details, reorder, moderate, manage people, regenerate or delete; they can leave", () => {
    const a = access("private", WHO.collaborator, true);
    expect(a).toMatchObject({ role: "collaborator", canView: true, canAdd: true, canEditDetails: false, canReorder: false, canModerate: false, canManageCollaborators: false, canRegenerateLink: false, canDelete: false, canLeave: true });
  });
  it("friends and strangers who may view can't write; signed-out can't duplicate", () => {
    for (const w of [WHO.friend, WHO.stranger]) {
      const a = access("public", w);
      expect(a).toMatchObject({ role: "viewer", canView: true, canAdd: false, canEditDetails: false, canDuplicate: true });
    }
    expect(access("public", WHO.signedOut).canDuplicate).toBe(false);
    expect(access("public", WHO.signedOut).canView).toBe(true);
  });
  it("a viewer who may not view has no abilities at all", () => {
    const a = access("private", WHO.stranger);
    expect(Object.entries(a).filter(([k, v]) => k !== "role" && v !== false)).toEqual([]);
    expect(a.role).toBe("none");
  });
  it("the owner is never locked out by a block flag", () => {
    expect(access("private", { userId: OWNER, blocked: true }).canView).toBe(true);
  });
});

describe("items", () => {
  it("owner removes and edits any item; a collaborator only the ones they added; others nothing", () => {
    const owner = access("private", WHO.owner);
    const collab = access("private", WHO.collaborator, true);
    const viewer = access("public", WHO.friend);
    expect(canRemoveItem(owner, OWNER, "c")).toBe(true);
    expect(canRemoveItem(owner, OWNER, null)).toBe(true);
    expect(canRemoveItem(collab, "c", "c")).toBe(true);
    expect(canRemoveItem(collab, "c", OWNER)).toBe(false);
    expect(canRemoveItem(collab, "c", "other")).toBe(false);
    expect(canRemoveItem(collab, "c", null)).toBe(false); // the adder was deleted
    expect(canRemoveItem(viewer, "f", "f")).toBe(false);
    expect(canEditNote(collab, "c", "c")).toBe(true);
    expect(canEditNote(collab, "c", OWNER)).toBe(false);
    expect(canEditNote(owner, OWNER, "c")).toBe(true);
  });
});

describe("what is listed (profile Lists tab, movie page, search)", () => {
  const listed = (visibility: ListVisibility, v: Partial<ViewerFacts>) => isListedFor({ ownerId: OWNER, visibility }, { ...base, ...v });
  it("public: everyone; friends: friends only; link and private: never for anyone but members", () => {
    expect(listed("public", {})).toBe(true);
    expect(listed("public", { userId: "s" })).toBe(true);
    expect(listed("friends", { userId: "f", isFriend: true })).toBe(true);
    expect(listed("friends", { userId: "s" })).toBe(false);
    expect(listed("friends", {})).toBe(false);
    for (const w of [{}, { userId: "s" }, { userId: "f", isFriend: true }]) {
      expect(listed("link", w)).toBe(false);
      expect(listed("private", w)).toBe(false);
    }
  });
  it("members see their own lists; blocked never", () => {
    expect(listed("private", { userId: OWNER })).toBe(true);
    expect(listed("private", { userId: "c", isCollaborator: true })).toBe(true);
    expect(listed("public", { userId: "f", blocked: true })).toBe(false);
  });
});

describe("share link text", () => {
  it("plain URL for public and friends; token for link and collaborative", () => {
    expect(shareInfo({ visibility: "public", collaborative: false }).needsToken).toBe(false);
    expect(shareInfo({ visibility: "friends", collaborative: false }).needsToken).toBe(false);
    expect(shareInfo({ visibility: "invited", collaborative: false }).needsToken).toBe(false);
    expect(shareInfo({ visibility: "invited", collaborative: false }).who).toMatch(/invite/);
    expect(shareInfo({ visibility: "invited", collaborative: false }).who).toMatch(/collaborators/); // they can open it too
    expect(shareInfo({ visibility: "link", collaborative: false }).needsToken).toBe(true);
    expect(shareInfo({ visibility: "public", collaborative: true }).needsToken).toBe(true);
    expect(shareInfo({ visibility: "private", collaborative: true }).who).toMatch(/join/);
    expect(listPath("abcdefghij", null)).toBe("/l/abcdefghij");
    expect(listPath("abcdefghij", "a-b_c")).toBe("/l/abcdefghij?k=a-b_c");
  });
});
