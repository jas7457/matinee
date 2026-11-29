/**
 * Who may do what with a list (pure, no I/O: used by server code and tests; the one place these rules live).
 *
 * Visibility of a list:
 *  - private: only the owner and collaborators.
 *  - invited ("Specific friends"): the owner and collaborators, plus the friends the owner invited: they can VIEW, never edit. An invite only
 *    counts while the two are still friends (unfriending revokes it); removing the invite revokes it at once.
 *  - link ("Anyone with the link"): never listed anywhere; anyone holding the share link (`?k=<share_token>`) can view, signed in or not.
 *  - friends: the owner's friends (signed in). Listed on the owner's profile for friends.
 *  - public: anyone, signed in or not. Listed on the owner's profile for everyone.
 * `collaborative` is an independent switch: a SIGNED-IN person who holds the share link may join and then add movies. Holding the
 * link also lets them see the list they are being asked to join, whatever its visibility.
 * Blocking (either direction, between the viewer and the owner) removes every right, collaborators included.
 */
export type ListVisibility = "private" | "invited" | "link" | "friends" | "public";
export const LIST_VISIBILITIES: readonly ListVisibility[] = ["private", "invited", "link", "friends", "public"];

export type ListFacts = { ownerId: string; visibility: ListVisibility; collaborative: boolean };
export type ViewerFacts = {
  /** The signed-in user's id (from the session), or null when signed out. */
  userId: string | null;
  isCollaborator: boolean;
  /** Accepted friendship with the owner. */
  isFriend: boolean;
  /** The owner invited this viewer to the list (a `list_invites` row; only counts for `invited` lists). */
  isInvited?: boolean;
  /** Either of them has blocked the other. */
  blocked: boolean;
  /** The share token in the URL matches the list's current token. */
  tokenOk: boolean;
};

export type ListAccess = {
  role: "owner" | "collaborator" | "viewer" | "none";
  canView: boolean;
  /** Signed in, holds the link of a collaborative list, not a member yet. */
  canJoin: boolean;
  /** Add movies (owner, collaborators). */
  canAdd: boolean;
  /** Name, description, ranking, visibility, collaboration, cover. */
  canEditDetails: boolean;
  canReorder: boolean;
  /** Remove any item, edit any note. */
  canModerate: boolean;
  canManageCollaborators: boolean;
  canRegenerateLink: boolean;
  canDelete: boolean;
  /** Collaborators can leave. */
  canLeave: boolean;
  /** Copy the list into one's own lists (signed in, and may view it). */
  canDuplicate: boolean;
  /** Sees the share link in the Share box (anyone who can view may copy the page's URL; the token is shown only to members). */
  canShareToken: boolean;
};

const NONE: ListAccess = {
  role: "none",
  canView: false,
  canJoin: false,
  canAdd: false,
  canEditDetails: false,
  canReorder: false,
  canModerate: false,
  canManageCollaborators: false,
  canRegenerateLink: false,
  canDelete: false,
  canLeave: false,
  canDuplicate: false,
  canShareToken: false,
};

export function listAccess(list: ListFacts, v: ViewerFacts): ListAccess {
  if (v.userId && v.userId === list.ownerId) {
    return {
      role: "owner",
      canView: true,
      canJoin: false,
      canAdd: true,
      canEditDetails: true,
      canReorder: true,
      canModerate: true,
      canManageCollaborators: true,
      canRegenerateLink: true,
      canDelete: true,
      canLeave: false,
      canDuplicate: true,
      canShareToken: true,
    };
  }
  if (v.userId && v.blocked) return NONE;
  if (v.userId && v.isCollaborator) {
    return { ...NONE, role: "collaborator", canView: true, canAdd: true, canLeave: true, canDuplicate: true, canShareToken: list.collaborative };
  }
  const signedIn = !!v.userId;
  const canView =
    list.visibility === "public" ||
    (list.visibility === "friends" && signedIn && v.isFriend) ||
    (list.visibility === "invited" && signedIn && v.isFriend && !!v.isInvited) ||
    (list.visibility === "link" && v.tokenOk) ||
    (list.collaborative && v.tokenOk);
  if (!canView) return NONE;
  // An invited friend may remove themselves from the list (the same "Leave list" a collaborator has).
  const invitedViewer = list.visibility === "invited" && signedIn && v.isFriend && !!v.isInvited;
  return { ...NONE, role: "viewer", canView: true, canJoin: signedIn && list.collaborative && v.tokenOk, canLeave: invitedViewer, canDuplicate: signedIn };
}

/** Collaborators may remove the items THEY added; the owner any. (`addedBy` is null when that user was deleted: owner only.) */
export function canRemoveItem(a: ListAccess, userId: string | null, addedBy: string | null): boolean {
  if (a.canModerate) return true;
  return a.role === "collaborator" && !!userId && addedBy === userId;
}

/** A note belongs to whoever added the movie; the owner may edit any. */
export const canEditNote = canRemoveItem;

/**
 * Is the list shown in a LISTING (a profile's Lists tab, search, "Lists with this movie") to this viewer? Only public lists (anyone),
 * friends lists (friends of the owner), the viewer's own lists / lists they collaborate on, and lists they were invited to (in their own
 * "Shared with you", never on the owner's profile: `profileLists` uses `listedVisibilities`). Link and private lists are never listed
 * for anyone else, even with the link.
 */
export function isListedFor(list: Pick<ListFacts, "ownerId" | "visibility">, v: Pick<ViewerFacts, "userId" | "isCollaborator" | "isFriend" | "blocked"> & { isInvited?: boolean }): boolean {
  if (v.userId && v.userId === list.ownerId) return true;
  if (v.userId && v.blocked) return false;
  if (v.userId && v.isCollaborator) return true;
  if (list.visibility === "invited") return !!v.userId && v.isFriend && !!v.isInvited; // only in the invited person's own "Shared with you"
  if (list.visibility === "public") return true;
  return list.visibility === "friends" && !!v.userId && v.isFriend;
}

/** What the Share button copies and says. Public and friends lists use the plain URL; link lists and open-to-collaborators lists need the token. */
export function shareInfo(list: Pick<ListFacts, "visibility" | "collaborative">): { needsToken: boolean; who: string } {
  const needsToken = list.visibility === "link" || list.collaborative;
  const who =
    list.collaborative
      ? "Anyone with this link can view the list. Signed-in people who open it can join and add movies."
      : list.visibility === "link"
        ? "Anyone with this link can view the list. It isn’t listed anywhere else."
        : list.visibility === "public"
          ? "Anyone can open this link."
          : list.visibility === "friends"
            ? "Only your friends can open this link."
            : list.visibility === "invited"
              ? "Only the friends you invite, and collaborators, can open this link. Invite friends below."
              : "Only you can open this link. Change who can see the list to share it.";
  return { needsToken, who };
}

/** The URL path of a list (token only when needed). */
export function listPath(slug: string, token: string | null): string {
  return token ? `/l/${slug}?k=${encodeURIComponent(token)}` : `/l/${slug}`;
}
