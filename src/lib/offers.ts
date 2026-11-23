import type { WhereGroup } from "./movies-query";

/** One service on the movie page: every way we know to watch it there, folded into one row. */
export type Offer = WhereGroup["services"][number] & {
  kinds: WhereGroup["type"][];
  /** Right-aligned text: "Subscription", "Free", "Rent · Buy", "Rent", "Buy". */
  label: string;
};

/** What a service's row says. Included-with-subscription and free beat pay-per-title; rent and buy read as one "Rent · Buy". */
export function offerLabel(kinds: readonly WhereGroup["type"][]): string {
  if (kinds.includes("stream")) return "Subscription";
  if (kinds.includes("free")) return "Free";
  const rent = kinds.includes("rent");
  const buy = kinds.includes("buy");
  return rent && buy ? "Rent · Buy" : rent ? "Rent" : "Buy";
}

/**
 * Stream / free / rent / buy groups → one entry per service, in display order (a service keeps its first position, so
 * subscription services lead). Services in `mine` ("My services") sort first, otherwise order is unchanged.
 */
export function mergeOffers(where: WhereGroup[], mine: readonly string[] = []): Offer[] {
  const by = new Map<string, Offer>();
  for (const g of where)
    for (const s of g.services) {
      const cur = by.get(s.key);
      if (!cur) by.set(s.key, { ...s, kinds: [g.type], label: "" });
      else {
        cur.kinds.push(g.type);
        // Prefer the direct link when the first group only had TMDB's fallback.
        if (!cur.direct && s.direct) {
          cur.url = s.url;
          cur.direct = true;
        }
      }
    }
  const offers = [...by.values()].map((o) => ({ ...o, label: offerLabel(o.kinds) }));
  // Array.prototype.sort is stable: "mine" first, everything else in its original order.
  return offers.sort((a, b) => Number(mine.includes(b.key)) - Number(mine.includes(a.key)));
}
