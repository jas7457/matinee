"use client";

import { useEffect } from "react";
import { ignoreCardPress, openCardMenuAt } from "@/lib/card-menu";
import { attachLongPress } from "@/lib/long-press";

/**
 * One delegated long-press listener for every grid card on the page (a card registers how its menu opens, `registerCard`), mounted by
 * `TitlesProvider` next to the hover preview host. Touch only; presses on a card's own buttons / service-logo links are left alone.
 */
export function CardLongPressHost() {
  useEffect(() => attachLongPress(document, { onLongPress: (target) => void openCardMenuAt(target), ignore: ignoreCardPress, scroller: window }), []);
  return null;
}
