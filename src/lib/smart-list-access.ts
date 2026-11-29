/**
 * Who may open a smart list (pure, no I/O: used by server code and tests; the one place these rules live). The same five choices as a list
 * (src/lib/list-access.ts), without collaborators and without a share token:
 *  - private: only the owner.
 *  - invited ("Specific friends"): the owner, plus the friends the owner invited. An invite only counts while the two are still friends.
 *  - friends: the owner's friends (signed in). Listed on the owner's profile for friends.
 *  - link ("Anyone with the link"): anyone who has the page's URL, signed in or not. The id in `/v/<id>` is a random uuid, so the URL is the
 *    secret; it is never listed anywhere. Changing the visibility is how it is revoked.
 *  - public: anyone, signed in or not. Listed on the owner's profile for everyone.
 * A viewer only ever VIEWS: renaming, editing, pinning, sharing and deleting are the owner's. Blocking (either direction) removes every
 * right. A viewer who can't open it gets the same "not found" as for a list that doesn't exist.
 */
import type { ListVisibility } from "./list-access";
import type { Relation } from "./social";

export type ViewVisibility = ListVisibility;
export const VIEW_VISIBILITIES: readonly ViewVisibility[] = ["private", "invited", "link", "friends", "public"];

export type ViewFacts = { ownerId: string; visibility: ViewVisibility };
export type ViewViewerFacts = {
  /** The signed-in user's id (from the session), or null when signed out. */
  userId: string | null;
  /** Accepted friendship with the owner. */
  isFriend: boolean;
  /** The owner invited this viewer (a `saved_view_invites` row; only counts for `invited`). */
  isInvited: boolean;
  /** Either of them has blocked the other. */
  blocked: boolean;
};

export type ViewAccess = { role: "owner" | "viewer" | "none"; canView: boolean; /** Rename, edit, pin, move, share, delete, "new since". */ canManage: boolean };

export function viewAccess(view: ViewFacts, v: ViewViewerFacts): ViewAccess {
  if (v.userId && v.userId === view.ownerId) return { role: "owner", canView: true, canManage: true };
  if (v.userId && v.blocked) return { role: "none", canView: false, canManage: false };
  const signedIn = !!v.userId;
  const canView =
    view.visibility === "public" ||
    view.visibility === "link" ||
    (view.visibility === "friends" && signedIn && v.isFriend) ||
    (view.visibility === "invited" && signedIn && v.isFriend && v.isInvited);
  return { role: canView ? "viewer" : "none", canView, canManage: false };
}

/** Visibilities of someone's smart lists that a viewer with this relation sees in a listing (their profile). Never link, invited or private for others. */
export function listedViewVisibilities(rel: Relation): ViewVisibility[] {
  return rel === "self" ? ["private", "invited", "link", "friends", "public"] : rel === "friend" ? ["friends", "public"] : ["public"];
}

/** What the owner is told about who can open the list (the share box, quiet line under the picker). */
export const VIEW_VISIBILITY_HINT: Record<ViewVisibility, string> = {
  private: "Only you can see it.",
  invited: "Only friends you pick can view it. They can’t change it. Remove them any time.",
  friends: "All your friends can see it, and it shows on your profile for them.",
  link: "Not listed anywhere. Anyone with the link can view it, signed in or not.",
  public: "Anyone can see it, and it shows on your profile.",
};

/** What the share box says about the page's URL. */
export function viewShareInfo(visibility: ViewVisibility): string {
  return visibility === "link"
    ? "Anyone with this link can view the list. It isn’t listed anywhere else."
    : visibility === "public"
      ? "Anyone can open this link."
      : visibility === "friends"
        ? "Only your friends can open this link."
        : visibility === "invited"
          ? "Only the friends you invite can open this link. Invite friends below."
          : "Only you can open this link. Change who can see the list to share it.";
}
