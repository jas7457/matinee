/**
 * The one icon family: lucide, 1.5 stroke, 16px by default, muted (`--fg-3`) unless the parent sets a color.
 * Never accent-colored, except inside the primary button (Play) and on filled badges (a check on a brand tile).
 * Size with `className` (size-4 …). Brand logos and the score glyphs (tomato, popcorn, IMDb) are not icons; they live elsewhere.
 */
import { ArrowDown as LArrowDown, ArrowUpDown as LArrowUpDown, ArrowUp as LArrowUp, ArrowUpRight, Copy as LCopy, Globe as LGlobe, GripVertical as LGrip, LayoutGrid as LLayoutGrid, Link2 as LLink2, List as LList, ListPlus as LListPlus, Lock as LLock, Pencil as LPencil, Pin as LPin, PinOff as LPinOff, Rows3 as LRows3, Share as LShare, Bell as LBell, BellOff as LBellOff, Bookmark as LBookmark, Check as LCheck, CircleCheck as LCircleCheck, Ellipsis as LEllipsis, Eye as LEye, EyeOff as LEyeOff, CirclePause as LCirclePause, ChevronDown as LChevronDown, ChevronLeft as LChevronLeft, ChevronRight as LChevronRight, Film as LFilm, Library as LLibrary, Tv as LTv, LogOut as LLogOut, Play as LPlay, Plus as LPlus, Search as LSearch, Settings as LSettings, Star as LStar, Trash2 as LTrash, User as LUser, UserCheck as LUserCheck, Users as LUsers, X as LX, type LucideIcon } from "lucide-react";

type IconProps = { className?: string; strokeWidth?: number };

function make(Icon: LucideIcon, { fill = false, stroke = 1.5, color = "text-fg-3" }: { fill?: boolean; stroke?: number; color?: string | null } = {}) {
  const Wrapped = ({ className = "size-4", strokeWidth = stroke }: IconProps) => (
    <Icon aria-hidden="true" strokeWidth={strokeWidth} fill={fill ? "currentColor" : "none"} className={`shrink-0 ${color ?? ""} ${className}`} />
  );
  return Wrapped;
}

/** Inside a filter pill: the pill sets the color. */
export const ChevronDown = make(LChevronDown, { color: null });
/** The phone sort button (icon only; the sheet says "Sort by"). */
export const SortIcon = make(LArrowUpDown, { color: null });
export const ChevronLeft = make(LChevronLeft, { color: null });
export const ChevronRight = make(LChevronRight, { color: null });
/** A check inside a filled badge or checkbox: bolder, because 1.5 vanishes at 12px. Color comes from the badge. */
export const Check = make(LCheck, { stroke: 2.5, color: null });
/** A check next to text (the selected sort). */
export const CheckMark = make(LCheck, { color: null });
export const Plus = make(LPlus);
export const Ellipsis = make(LEllipsis, { color: null });
export const Search = make(LSearch);
export const Close = make(LX, { color: null });
export const Film = make(LFilm);
/** Bottom tab bar (phone): the bar sets the color (active / muted), so these inherit it. */
export const TabFilm = make(LFilm, { color: null });
export const TabTv = make(LTv, { color: null });
export const TabSearch = make(LSearch, { color: null });
export const TabLibrary = make(LLibrary, { color: null });
export const User = make(LUser);
/** Revealed on hover next to an outbound text link. */
export const External = make(ArrowUpRight);
/** Part of the primary button: takes the button's text color. */
export const Play = make(LPlay, { fill: true, color: null });

/** Account: the color comes from the parent (header buttons, menu rows). */
export const Bell = make(LBell, { color: null });
export const BellOff = make(LBellOff, { color: null });
/** A bell that is on (filled): the notification state reads at a glance. */
export const BellFilled = make(LBell, { fill: true, color: null });
export const Bookmark = make(LBookmark, { color: null });
/** Saved to the watchlist. */
export const BookmarkFilled = make(LBookmark, { fill: true, color: null });
export const Settings = make(LSettings);
export const LogOut = make(LLogOut);
/** Shelf icons: want to watch = bookmark, watching = eye, watched = check in a circle. */
export const Eye = make(LEye, { color: null });
/** "Not interested": an eye with a slash. */
export const EyeOff = make(LEyeOff, { color: null });
export const CircleCheck = make(LCircleCheck, { color: null });
export const CirclePause = make(LCirclePause, { color: null });
export const Trash = make(LTrash, { color: null });
/** Rating stars: the color comes from the parent. */
export const StarOutline = make(LStar, { color: null, stroke: 1.5 });
export const StarFilled = make(LStar, { fill: true, color: null, stroke: 1.5 });
/** Friends (menu row). */
export const Users = make(LUsers);
export const UserCheck = make(LUserCheck);

/** Lists. `PlusBare` takes its color from the parent (inside the filled button). */
export const PlusBare = make(LPlus, { color: null });
export const ListPlus = make(LListPlus, { color: null });
export const ListIcon = make(LList);
export const Lock = make(LLock);
export const LinkIcon = make(LLink2);
export const Globe = make(LGlobe);
export const Share = make(LShare, { color: null });
export const Pencil = make(LPencil, { color: null });
export const Pin = make(LPin, { color: null });
export const PinOff = make(LPinOff, { color: null });
export const Copy = make(LCopy, { color: null });
export const Grip = make(LGrip);
export const ArrowUp = make(LArrowUp, { color: null });
export const ArrowDown = make(LArrowDown, { color: null });
export const Grid = make(LLayoutGrid, { color: null });
export const Rows = make(LRows3, { color: null });
