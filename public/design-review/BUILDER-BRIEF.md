# Design review: option builder brief

The owner asked for an overnight design review of Matinee (Apple-style clean and minimal). A designer wrote the audit:
`/Users/jsonwebdev/src/movie-app/public/design-review/AUDIT.md`. READ IT FULLY. Your job: build the options for the aspects
assigned to you, **on the real app with real data**, screenshot each, and write them up for the review page. The owner will
pick one option per aspect in the morning; then we implement the winners. So each option must look finished and convincing,
exactly as specified in the audit (you may improve details if something looks off, and say so).

KEEP (never change): the artwork-first movie hero with the tilted poster and its poster-colored shadow, per-poster theming,
the midnight navy palette, the "Matinee." wordmark, popover contents, score system (glyph + score + compact count, tooltip).

## Setup
- You work in your own git worktree (a scratch branch of the real app). Copy `/Users/jsonwebdev/src/movie-app/.env.local`
  into it (never commit it). Its DATABASE_URL is the PRODUCTION database: READ ONLY, never write to it, never run migrations
  or sync/backfill scripts.
- `pnpm install`, then run the dev server on YOUR port (given in your task): `pnpm dev --port <PORT>`. Note: after editing
  `src/app/globals.css`, restart the dev server (Turbopack can serve stale CSS); simplest is to restart between options.
- This Next.js version differs from your training data; docs in node_modules/next/dist/docs/. Read AGENTS.md.

## For each option
1. Start from a clean tree (`git stash`/`git checkout .` between options, or one commit per option on your branch and reset).
   Implement the option. It's a mockup: it only has to look right on the pages being screenshotted (hard-coding is OK if it
   helps, but keep it close to how it would really be built).
2. Screenshot with headless Chrome (script already exists, shared): `/tmp/shoot.sh <URL> <OUT.png> <WIDTH> <HEIGHT>`
   (2x scale). Laptop: 1440 wide; use a taller height (e.g. 1440x1600 or 1440x2400) when the area being fixed is further down,
   or crop with `sips -c <h> <w> --cropOffset <y> <x>` so the shot focuses on the aspect. Phone: render the page inside a
   390px frame: `http://localhost:<PORT>/design-lab/_frame.html?src=<path>` at 600x844, then `sips -c 1688 780 in.png --out out.png`
   (the frame is 390 wide, centered... check the crop lands on the frame; adjust cropOffset if needed). Convert to JPEG:
   `sips -s format jpeg -s formatOptions 72 -Z 1600 in.png --out out.jpg` (phone: no -Z needed).
   Use the SAME pages/movies/scroll for every option of an aspect so they're comparable. Default pages: home `/`,
   The Odyssey `/movie/1368337` (warm palette, full data), Crawlers `/movie/1376400` (cool/maroon palette, many services).
   Headless Chrome starts with no cookies, so the default filters apply. Wait for images: the script uses a virtual time budget.
3. Look at every screenshot yourself (Read tool) before keeping it. If something looks broken or unconvincing, fix and reshoot.
4. Save the option's code diff: `git diff > /Users/jsonwebdev/src/movie-app/design-review/patches/<aspect>--<option>.patch`.
5. Save screenshots to `/Users/jsonwebdev/src/movie-app/public/design-review/shots/<aspect>--<option>--desktop.jpg`
   (and `--mobile.jpg`, and `--<extra-name>.jpg` for any extra views).

Always include a **`current`** option first per aspect (screenshot of today's site, same framing).

## Write-up
For each aspect, write `/Users/jsonwebdev/src/movie-app/public/design-review/parts/<aspect>.json`:
```json
{ "id": "typography", "order": 1, "title": "Typography",
  "problem": "Plain-language description of what's wrong today (2-3 sentences, for the owner, no jargon/class names).",
  "where": "Home and movie pages",
  "options": [
    { "id": "current", "title": "Current", "description": "How it looks today.",
      "desktop": "shots/typography--current--desktop.jpg", "mobile": "shots/typography--current--mobile.jpg",
      "extra": [{ "label": "Movie page", "src": "shots/typography--current--movie.jpg" }] },
    { "id": "serif-titles-only", "title": "Serif for titles only", "description": "Plain-language, 1-3 sentences: what changes and how it feels.", "desktop": "...", "mobile": "...", "extra": [] }
  ] }
```
`order` = the aspect's position in AUDIT.md (typography 1, info-boxes 2, movie-sidebar 3, buttons 4, cards 5, mobile 6,
filter-bar 7, movie-hero-scores 8, icons 9). Option ids = the audit's ids (part after the slash). Titles short (2-4 words).
`mobile` is optional per option (include it where the phone view matters). Paths are relative to /design-review/.

## Rules
- Only write inside: your worktree, `public/design-review/shots/`, `public/design-review/parts/<your aspects>.json`, and
  `design-review/patches/` in the main checkout. Never edit other files in the main checkout. Don't git commit/push anything
  in the main checkout. Others are working in parallel on other aspects.
- Don't touch the production DB except reads through the dev server.
- Report back: aspects done, options per aspect, anything you couldn't do or changed from the audit, and your honest pick
  per aspect with one line why.
