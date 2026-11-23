import { readableOn } from "@/lib/color";

/** Selected tile: a soft wash and ring in the service's brand color (falls back to the site accent). */
export const BRAND_ON =
  "border-[color-mix(in_srgb,var(--brand)_75%,transparent)] bg-[linear-gradient(180deg,color-mix(in_srgb,var(--brand)_24%,transparent),color-mix(in_srgb,var(--brand)_7%,transparent))] shadow-[0_0_0_1px_color-mix(in_srgb,var(--brand)_28%,transparent),0_10px_22px_-10px_color-mix(in_srgb,var(--brand)_55%,transparent)]";
export const brandStyle = (c: string | null) => ({ "--brand": c ?? "var(--accent)" }) as import("react").CSSProperties;
/** Check-mark color that reads on the brand color. */
export const tickColor = (c: string | null) => (c ? readableOn(c, 3) : "var(--on-accent)");
