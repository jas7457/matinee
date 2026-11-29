"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CARD_MENU_EVENT, isCardMenuOpen } from "@/lib/card-menu";
import { createHoverIntent } from "@/lib/hover-intent";
import { loadMe, loadPublic, PANEL_ID } from "./data";
import type { PanelProps } from "./panel";

// The panel (and everything it pulls in) is only downloaded the first time a card is hovered.
const PreviewPanel = dynamic(() => import("./panel").then((m) => m.PreviewPanel), { ssr: false });

const FINE_POINTER = "(hover: hover) and (pointer: fine)";
const SELECTOR = "[data-preview]";

type Open = { id: number; card: HTMLElement; via: "pointer" | "keyboard"; seq: number };

const cardOf = (n: EventTarget | null) => (n instanceof Element ? (n.closest(SELECTOR) as HTMLElement | null) : null);
const idOf = (card: HTMLElement) => {
  const n = Number(card.dataset.preview);
  // A show's key is negative (title-key.ts), a movie's its id.
  return Number.isInteger(n) && n !== 0 ? n : null;
};
/** The link that opens the movie (focus returns to it when the panel closes). */
const mainLink = (card: HTMLElement) => card.querySelector<HTMLElement>("h3 a");

/**
 * The hover preview card for every `MovieCard` / rail card (`data-preview="<title key>"` on the card: the TMDB id of a movie, minus the id of a show): one delegated set of
 * listeners, so the grid HTML carries nothing extra. Mouse devices only (hover + fine pointer): on touch nothing happens and a
 * tap still goes straight to the movie page. The panel is a small non-interactive peek (the pointer passes through it); mounted inside
 * TitlesProvider so it can show the viewer's own shelf and rating.
 */
export function HoverPreviewHost() {
  const [open, setOpen] = useState<Open | null>(null);
  const pathname = usePathname();
  const ctl = useRef<ReturnType<typeof createHoverIntent<HTMLElement>> | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia(FINE_POINTER);
    let off: (() => void) | null = null;

    const start = () => {
      const c = createHoverIntent<HTMLElement>({
        prefetch: (card) => {
          const id = idOf(card);
          if (id !== null) {
            void loadPublic(id);
            void loadMe(id);
          }
        },
        open: (card, v) => {
          const id = idOf(card);
          if (id === null) return;
          setOpen({ id, card, via: v, seq: ++seq.current });
        },
        close: () => setOpen(null),
      });
      ctl.current = c;

      const over = (e: MouseEvent) => {
        const card = cardOf(e.target);
        // A card's quick-actions menu is open: no peek over / behind it.
        if (card && card !== cardOf(e.relatedTarget) && !isCardMenuOpen()) c.enterCard(card);
      };
      const out = (e: MouseEvent) => {
        const card = cardOf(e.target);
        if (card && card !== cardOf(e.relatedTarget)) c.leaveCard(card);
      };
      const focusin = (e: FocusEvent) => {
        const card = cardOf(e.target);
        // Only keyboard focus (focus-visible), not a click: the title link, or any of the card's buttons.
        if (card && e.target instanceof HTMLElement && e.target.matches(":focus-visible") && !isCardMenuOpen()) c.focusCard(card);
      };
      const focusout = (e: FocusEvent) => {
        const card = cardOf(e.target);
        if (card && card !== cardOf(e.relatedTarget)) c.blurCard(card);
      };
      const key = (e: KeyboardEvent) => {
        if (e.key === "Escape" && c.isOpen()) return c.close(); // focus never left the card
        // "i" (info) on a focused card link or button opens the preview now.
        if (e.key === "i" && !e.ctrlKey && !e.metaKey && !e.altKey && e.target instanceof Element && cardOf(e.target) && e.target.matches("a, button")) c.openNow(cardOf(e.target)!);
      };
      // A press (a click on the card, or anywhere else), scrolling and resizing dismiss it at once.
      const down = () => c.isOpen() && c.close();
      const scroll = () => c.isOpen() && c.close();
      const resize = () => c.close();

      const menu = () => c.close();
      document.addEventListener(CARD_MENU_EVENT, menu);
      document.addEventListener("mouseover", over);
      document.addEventListener("mouseout", out);
      document.addEventListener("focusin", focusin);
      document.addEventListener("focusout", focusout);
      document.addEventListener("keydown", key);
      document.addEventListener("pointerdown", down, true);
      document.addEventListener("scroll", scroll, { capture: true, passive: true });
      window.addEventListener("resize", resize);
      off = () => {
        document.removeEventListener(CARD_MENU_EVENT, menu);
        document.removeEventListener("mouseover", over);
        document.removeEventListener("mouseout", out);
        document.removeEventListener("focusin", focusin);
        document.removeEventListener("focusout", focusout);
        document.removeEventListener("keydown", key);
        document.removeEventListener("pointerdown", down, true);
        document.removeEventListener("scroll", scroll, true);
        window.removeEventListener("resize", resize);
        c.close();
        c.reset();
        ctl.current = null;
      };
    };

    const sync = () => {
      off?.();
      off = null;
      if (mq.matches) start();
    };
    sync();
    mq.addEventListener("change", sync);
    return () => {
      mq.removeEventListener("change", sync);
      off?.();
    };
  }, []);

  // A new page: nothing stays open.
  useEffect(() => {
    ctl.current?.close();
  }, [pathname]);

  // The card's title link points at the open peek, so a screen reader announces it with the card.
  useEffect(() => {
    const link = open ? mainLink(open.card) : null;
    link?.setAttribute("aria-describedby", PANEL_ID);
    return () => link?.removeAttribute("aria-describedby");
  }, [open]);

  // The card left the page (a filter changed the list): close.
  useEffect(() => {
    if (open && !open.card.isConnected) ctl.current?.close();
  });

  if (!open) return null;
  const card = open.card;
  const props: PanelProps = {
    id: open.id,
    card,
    cardTitle: card.querySelector("h3")?.textContent?.trim() ?? "",
    tone: card.style.getPropertyValue("--tone") || null,
    via: open.via,
  };
  return createPortal(<PreviewPanel key={open.seq} {...props} />, document.body);
}
