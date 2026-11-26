/** Lucide icons the shared set doesn't have yet (same recipe as src/components/icons.tsx: stroke 1.5, muted by default). */
import { Tv as LTv, Film as LFilm } from "lucide-react";
import type { LucideIcon } from "lucide-react";

type P = { className?: string; strokeWidth?: number };
function make(Icon: LucideIcon, color = "text-fg-3") {
  const Wrapped = ({ className = "size-4", strokeWidth = 1.5 }: P) => <Icon aria-hidden="true" strokeWidth={strokeWidth} className={`shrink-0 ${color} ${className}`} />;
  return Wrapped;
}

/** Colored by the parent (the dock lights the active one). */
export const Tv = make(LTv, "");
export const Film = make(LFilm, "");
export { Check, ChevronDown, ChevronRight, ListPlus, Bookmark, Play, Search, User, Bell, Plus, External } from "@/components/icons";
