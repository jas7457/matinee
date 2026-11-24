import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { blockUser, respondToRequest, sendFriendRequest } from "./friends";
import { getPrivacy, saveSettings } from "./profile";
import { canSeeFriends, canSeeMutual } from "./social";
import { getProfile, getProfileFriends, FRIENDS_PAGE } from "./social-queries";

const { user, userSettings, friendships, userBlocks, notifications, writeLimits, userTitles } = schema;

describe("friends list visibility rule (pure)", () => {
  it("owner always; friends for Friends; any signed-in user for Everyone; Only me hides it from friends", () => {
    expect(canSeeFriends("private", "self")).toBe(true);
    expect(canSeeFriends("private", "friend")).toBe(false);
    expect(canSeeFriends("private", "none")).toBe(false);
    expect(canSeeFriends("friends", "friend")).toBe(true);
    expect(canSeeFriends("friends", "none")).toBe(false);
    expect(canSeeFriends("public", "none")).toBe(true);
  });
  it("mutual count is hidden on your own profile and when the list is Only me", () => {
    expect(canSeeMutual("friends", "none")).toBe(true);
    expect(canSeeMutual("public", "friend")).toBe(true);
    expect(canSeeMutual("private", "none")).toBe(false);
    expect(canSeeMutual("private", "friend")).toBe(false);
    expect(canSeeMutual("friends", "self")).toBe(false);
  });
});

describe("friends of friends (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-fof-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
  });

  // Owner "o"; viewer "v"; others x, y, z, w.
  const NAMES: Record<string, string> = { o: "Olive Owner", v: "Vic Viewer", x: "Xena X", y: "Yuri Y", z: "Zed Z", w: "Abe Stranger" };
  beforeEach(async () => {
    for (const t of [notifications, friendships, userBlocks, userTitles, writeLimits, userSettings, user]) await db.delete(t);
    for (const id of Object.keys(NAMES)) {
      await db.insert(user).values({ id, name: NAMES[id], email: `${id}@secret.example`, image: `https://img.example/${id}.png` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
  });

  const befriend = async (a: string, b: string) => {
    await sendFriendRequest(db, a, `${b}_user`);
    await respondToRequest(db, b, `${a}_user`, true);
  };
  const profileOf = async (viewer: string, owner = "o") => (await getProfile(db, viewer, `${owner}_user`))!;

  it("a friend sees the list minus themselves, mutual friends first, then by name", async () => {
    await befriend("o", "v");
    for (const f of ["x", "y", "z", "w"]) await befriend("o", f);
    await befriend("v", "z"); // z is mutual
    await befriend("v", "y"); // y is mutual
    const res = await getProfileFriends(db, "v", await profileOf("v"));
    expect(res.people.map((p) => p.handle)).toEqual(["y_user", "z_user", "w_user", "x_user"]); // mutual (Yuri, Zed), then Abe, Xena
    expect(res.total).toBe(4);
    expect(res.mutual).toBe(2);
    expect(res.people.map((p) => p.mutual)).toEqual([true, true, false, false]);
    expect(res.people.map((p) => p.state)).toEqual(["friends", "friends", "none", "none"]);
    expect(JSON.stringify(res)).not.toContain("secret.example");
    expect(Object.keys(res.people[0]).sort()).toEqual(["handle", "image", "mutual", "name", "state"]);
  });

  it("shows my own relation per person (requested / incoming)", async () => {
    await befriend("o", "v");
    await befriend("o", "x");
    await befriend("o", "y");
    await sendFriendRequest(db, "v", "x_user");
    await sendFriendRequest(db, "y", "v_user");
    const res = await getProfileFriends(db, "v", await profileOf("v"));
    expect(Object.fromEntries(res.people.map((p) => [p.handle, p.state]))).toEqual({ x_user: "outgoing", y_user: "incoming" });
  });

  it("the owner sees their whole list (nothing but themselves excluded), no mutual hints", async () => {
    for (const f of ["v", "x", "y"]) await befriend("o", f);
    const res = await getProfileFriends(db, "o", await profileOf("o"));
    expect(res.people.map((p) => p.handle)).toEqual(["v_user", "x_user", "y_user"]);
    expect(res.mutual).toBeNull();
    expect(res.people.every((p) => !p.mutual)).toBe(true);
  });

  it("Friends setting: a non-friend can't see the list; Everyone opens it; Only me hides it from friends", async () => {
    await befriend("o", "x");
    await befriend("o", "y");
    // default = friends
    let p = await profileOf("v");
    expect(p.friendsVisible).toBe(false);
    let res = await getProfileFriends(db, "v", p);
    expect(res).toMatchObject({ total: null, people: [], hasMore: false });

    expect((await saveSettings(db, "o", { services: [], languages: [], minCritics: 0, minAudience: 0, minVotes: 0, friendsVisibility: "public" })).ok).toBe(true);
    p = await profileOf("v");
    expect(p.friendsVisible).toBe(true);
    expect((await getProfileFriends(db, "v", p)).people.map((x) => x.handle)).toEqual(["x_user", "y_user"]);

    await befriend("o", "v");
    await saveSettings(db, "o", { services: [], languages: [], minCritics: 0, minAudience: 0, minVotes: 0, friendsVisibility: "private" });
    p = await profileOf("v");
    expect(p.relation).toBe("friends");
    expect(p.friendsVisible).toBe(false);
    res = await getProfileFriends(db, "v", p);
    expect(res).toMatchObject({ total: null, mutual: null, people: [] });
    // the owner still sees it
    expect((await getProfileFriends(db, "o", await profileOf("o"))).people).toHaveLength(3);
  });

  it("friendsVisibility defaults to friends, validates, and an omitted value leaves it unchanged", async () => {
    expect((await getPrivacy(db, "o")).friendsVisibility).toBe("friends");
    const base = { services: [], languages: [], minCritics: 0, minAudience: 0, minVotes: 0 };
    expect((await saveSettings(db, "o", { ...base, friendsVisibility: "everybody" })).ok).toBe(false);
    await saveSettings(db, "o", { ...base, friendsVisibility: "private" });
    expect((await getPrivacy(db, "o")).friendsVisibility).toBe("private");
    await saveSettings(db, "o", base);
    expect((await getPrivacy(db, "o")).friendsVisibility).toBe("private");
  });

  it("people blocked in either direction never appear (and don't count)", async () => {
    await befriend("o", "v");
    for (const f of ["x", "y", "z"]) await befriend("o", f);
    await blockUser(db, "v", "x_user"); // I blocked x
    // y blocks me: insert directly (blocking via the API would also delete friendships, which don't exist here)
    await db.insert(userBlocks).values({ blockerId: "y", blockedId: "v" });
    const res = await getProfileFriends(db, "v", await profileOf("v"));
    expect(res.people.map((p) => p.handle)).toEqual(["z_user"]);
    expect(res.total).toBe(1);
  });

  it("mutual count is correct, shown to non-friends unless Only me, and the viewer is never counted", async () => {
    await befriend("o", "x");
    await befriend("o", "y");
    await befriend("o", "v");
    await befriend("v", "x");
    await befriend("v", "z"); // z isn't a friend of o
    let res = await getProfileFriends(db, "w", await profileOf("w")); // stranger with no friends: 0 mutual
    expect(res.mutual).toBe(0);
    res = await getProfileFriends(db, "v", await profileOf("v"));
    expect(res.mutual).toBe(1);
    expect(res.total).toBe(2); // x, y (v excluded)
    // a non-friend with one mutual friend sees the count but not the names
    await befriend("w", "x");
    const p = await profileOf("w");
    expect(p.friendsVisible).toBe(false);
    res = await getProfileFriends(db, "w", p);
    expect(res).toMatchObject({ mutual: 1, total: null, people: [] });
    await saveSettings(db, "o", { services: [], languages: [], minCritics: 0, minAudience: 0, minVotes: 0, friendsVisibility: "private" });
    res = await getProfileFriends(db, "w", await profileOf("w"));
    expect(res.mutual).toBeNull();
  });

  it("a blocked owner is a 404 (no list at all)", async () => {
    await blockUser(db, "o", "v_user");
    expect(await getProfile(db, "v", "o_user")).toBeNull();
  });

  it("paginates: hasMore and the limit", async () => {
    await befriend("o", "v");
    for (let i = 0; i < FRIENDS_PAGE + 5; i++) {
      const id = `p${i}`;
      await db.insert(user).values({ id, name: `Person ${String(i).padStart(3, "0")}`, email: `${id}@x.example` });
      await db.insert(userSettings).values({ userId: id, handle: `person_${i}` });
      await db.insert(friendships).values({ requesterId: "o", addresseeId: id, status: "accepted" });
    }
    const p = await profileOf("v");
    p.friendsVisible = true;
    const first = await getProfileFriends(db, "v", p, FRIENDS_PAGE);
    expect(first.people).toHaveLength(FRIENDS_PAGE);
    expect(first.hasMore).toBe(true);
    expect(first.total).toBe(FRIENDS_PAGE + 5);
    const all = await getProfileFriends(db, "v", p, FRIENDS_PAGE * 2);
    expect(all.people).toHaveLength(FRIENDS_PAGE + 5);
    expect(all.hasMore).toBe(false);
  });
});
