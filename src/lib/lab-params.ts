/**
 * Design-lab query params (`?bg=` on the browse pages, see home-bg.ts). They are NOT user settings and not part of the product: the
 * param is read on the server for the one page load and is never copied into links (`withoutLabParams` is applied wherever the
 * current URL is used as a return address, e.g. `/sign-in?next=`).
 */
import { BG_PARAM } from "./home-bg";

/** Every design-lab query param. */
const LAB_PARAMS = [BG_PARAM];

/** A path + query (or full URL) without the lab params, so it can't travel into a sign-in return address or any other link. */
export function withoutLabParams(href: string): string {
  const q = href.indexOf("?");
  if (q === -1) return href;
  const hashAt = href.indexOf("#", q);
  const query = href.slice(q + 1, hashAt === -1 ? undefined : hashAt);
  const hash = hashAt === -1 ? "" : href.slice(hashAt);
  const params = new URLSearchParams(query);
  if (!LAB_PARAMS.some((k) => params.has(k))) return href;
  for (const k of LAB_PARAMS) params.delete(k);
  const rest = params.toString();
  return href.slice(0, q) + (rest ? `?${rest}` : "") + hash;
}
