import { describe, expect, it } from "vitest";
import { listedViewVisibilities, VIEW_VISIBILITIES, viewAccess, type ViewViewerFacts } from "./smart-list-access";

const owner = "o";
const facts = (o: Partial<ViewViewerFacts> = {}): ViewViewerFacts => ({ userId: "v", isFriend: false, isInvited: false, blocked: false, ...o });
const can = (visibility: (typeof VIEW_VISIBILITIES)[number], o: Partial<ViewViewerFacts>) => viewAccess({ ownerId: owner, visibility }, facts(o)).canView;

describe("smart list access", () => {
  it("the owner always opens and manages it, whatever the visibility", () => {
    for (const v of VIEW_VISIBILITIES) expect(viewAccess({ ownerId: owner, visibility: v }, facts({ userId: owner }))).toEqual({ role: "owner", canView: true, canManage: true });
  });
  it("private: nobody else, not even a friend or an invitee", () => {
    for (const o of [{}, { isFriend: true }, { isFriend: true, isInvited: true }, { userId: null }]) expect(can("private", o)).toBe(false);
  });
  it("Specific friends: only an invited FRIEND (an invite alone doesn't count once the friendship ends)", () => {
    expect(can("invited", { isFriend: true, isInvited: true })).toBe(true);
    expect(can("invited", { isFriend: true })).toBe(false);
    expect(can("invited", { isInvited: true })).toBe(false);
    expect(can("invited", {})).toBe(false);
    expect(can("invited", { userId: null, isFriend: true, isInvited: true })).toBe(false);
  });
  it("Friends: signed-in friends only", () => {
    expect(can("friends", { isFriend: true })).toBe(true);
    expect(can("friends", {})).toBe(false);
    expect(can("friends", { userId: null })).toBe(false);
  });
  it("Anyone with the link and Public: everybody, signed out too", () => {
    for (const v of ["link", "public"] as const) for (const o of [{}, { userId: null }, { isFriend: true }]) expect(can(v, o)).toBe(true);
  });
  it("a block in either direction removes every right (signed in)", () => {
    for (const v of VIEW_VISIBILITIES) expect(can(v, { blocked: true, isFriend: true, isInvited: true }), v).toBe(false);
  });
  it("a viewer never manages", () => {
    for (const v of VIEW_VISIBILITIES) expect(viewAccess({ ownerId: owner, visibility: v }, facts({ isFriend: true, isInvited: true })).canManage).toBe(false);
  });
  it("profiles list public (and friends-only for friends), never link, invited or private for others", () => {
    expect(listedViewVisibilities("none")).toEqual(["public"]);
    expect(listedViewVisibilities("friend")).toEqual(["friends", "public"]);
    expect(listedViewVisibilities("self")).toHaveLength(5);
  });
});
