/**
 * Who may see what (pure, no I/O: used by server code and tests).
 * Relation of the VIEWER to the owner: "self", "friend" (accepted friendship, nobody blocked) or "none" (any other signed-in user).
 * Visibility of an item: "private" = only the owner; "friends" = owner + friends; "public" = any signed-in user.
 * (Profiles and friends pages need an account, so "public" never means anonymous visitors.)
 */
export type Visibility = "private" | "friends" | "public";
export type Relation = "self" | "friend" | "none";

export function canSee(visibility: Visibility, relation: Relation): boolean {
  if (relation === "self") return true;
  if (visibility === "public") return true;
  return visibility === "friends" && relation === "friend";
}

/** Who may see a person's friends list: the owner, their friends, or any signed-in user, per the owner's `friends_visibility`. (Same rule as the shelves.) */
export const canSeeFriends = canSee;

/** Whether "N mutual friends" may be shown to a viewer: never when the owner keeps their friends list to themselves ("Only me"). */
export function canSeeMutual(friendsVisibility: Visibility, relation: Relation): boolean {
  return relation !== "self" && friendsVisibility !== "private";
}

/** The review visibilities a viewer with this relation may read (for `where review_visibility in (...)`). */
export function visibleTo(relation: Relation): Visibility[] {
  return relation === "self" ? ["private", "friends", "public"] : relation === "friend" ? ["friends", "public"] : ["public"];
}

/** Avatar URLs come from Google sign-in; only https is ever passed to `<img src>`. */
export function safeImage(url: string | null | undefined): string | null {
  return url && /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : null;
}

/** What one friend's entry for a title shows to a viewer, given the owner's settings. Null when nothing is visible. */
export function visibleEntry<T extends { rating: number | null; review: string | null; reviewVisibility: Visibility }>(
  row: T,
  shelvesVisibility: Visibility,
  relation: Relation,
): { shelf: boolean; rating: number | null; review: string | null } | null {
  const shelf = canSee(shelvesVisibility, relation);
  const review = row.review !== null && canSee(row.reviewVisibility, relation) ? row.review : null;
  if (!shelf && review === null) return null;
  return { shelf, rating: shelf ? row.rating : null, review };
}
