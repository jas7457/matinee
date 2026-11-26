/**
 * Icons for the tabs mockup: lucide, 1.5 stroke, like src/components/icons.tsx, but they inherit the parent's text color
 * (the tab bar sets active / inactive itself). The rest are re-exported from the shared set.
 */
import { Film as LFilm, Library as LLibrary, Search as LSearch, Tv as LTv, type LucideIcon } from "lucide-react";

export { Bookmark, Bell, ChevronDown, ChevronRight, Play, ListPlus, External, User } from "@/components/icons";

function make(Icon: LucideIcon) {
  const Wrapped = ({ className = "size-4", strokeWidth = 1.5 }: { className?: string; strokeWidth?: number }) => <Icon aria-hidden="true" strokeWidth={strokeWidth} className={`shrink-0 ${className}`} />;
  return Wrapped;
}

export const TabFilm = make(LFilm);
export const TabTv = make(LTv);
export const TabSearch = make(LSearch);
export const TabLibrary = make(LLibrary);
