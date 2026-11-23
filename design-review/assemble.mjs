// Merge public/design-review/parts/*.json into public/design-review/options.json (sorted by `order`), and report missing shots.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
const dir = "public/design-review";
const parts = readdirSync(`${dir}/parts`).filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(`${dir}/parts/${f}`, "utf8")))
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
const missing = [];
for (const a of parts) for (const o of a.options) for (const p of [o.desktop, o.mobile, ...(o.extra || []).map((x) => x.src)])
  if (p && !existsSync(`${dir}/${p}`)) missing.push(`${a.id}/${o.id}: ${p}`);
writeFileSync(`${dir}/options.json`, JSON.stringify({ aspects: parts }, null, 1) + "\n");
console.log(`${parts.length} aspects, ${parts.reduce((n, a) => n + a.options.length, 0)} options`);
if (missing.length) console.log("MISSING:\n" + missing.join("\n"));
