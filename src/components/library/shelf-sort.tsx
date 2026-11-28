"use client";

import { useRouter } from "next/navigation";
import { SHELF_SORTS, shelfHref, type LibraryMedia, type ShelfSort } from "@/lib/library";
import type { Shelf } from "@/lib/shelves";
import { ChevronDown, SortIcon } from "../icons";

/**
 * The shelf order: a native select dressed as a pill (the phone's own picker on iOS / Android). Changing it navigates to the shelf URL
 * with `?sort=` so the choice survives reloads and Back.
 */
export function ShelfSortPicker({ media, shelf, all, sort }: { media: LibraryMedia; shelf: Shelf; all: boolean; sort: ShelfSort }) {
  const router = useRouter();
  const label = SHELF_SORTS.find((s) => s.key === sort)?.label ?? "Recently updated";
  return (
    <label className="hit press relative flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/[0.07] pl-3 pr-3 text-sm font-medium text-fg transition-colors hover:bg-white/[0.11] max-[700px]:h-10">
      <SortIcon className="size-4 text-fg-3" />
      <span className="max-[700px]:sr-only">{label}</span>
      <ChevronDown className="size-3 text-fg-3 max-[700px]:hidden" />
      {/* Phone (icon only): a dot when it isn't the default order, like the browse pages' sort button. */}
      {sort !== "recent" && <i aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-2 ring-bg min-[701px]:hidden" />}
      <select
        aria-label="Sort shelf"
        value={sort}
        onChange={(e) => router.push(shelfHref(media, shelf, { all, sort: e.target.value as ShelfSort }), { scroll: false })}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0 text-base"
      >
        {SHELF_SORTS.map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}
