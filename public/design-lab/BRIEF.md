# Matinee design lab: shared brief

## Context
Matinee (repo /Users/jsonwebdev/src/movie-app, spec in PLAN.md) is a personal site for a few friends: **new 2026 movies you can watch at home tonight in the US**, with Rotten Tomatoes (Tomatometer = critics, Popcornmeter = audience) and IMDb scores, filters by streaming service/genre/score, and sorting. Pages: Home ("At Home" list) and a movie detail page; "In Theaters" comes later.

The owner's verdict on the current design (screenshot: public/design-lab/shots/current-desktop.png): **"the overall design is pretty poor. The fonts look bad. The filters are kind of awkward. The colors aren't very nice. It looks very much AI made."** Earlier he also said cards were too big, and he wants *more iconography, less text*: scores as icon + number overlaid on the poster, the services a movie is on as logos (no stream/rent/buy split on the list).

We're producing a **design lab**: several radically different, high-quality directions he'll browse in the morning and pick from. Quality bar: something a real design studio would ship. Each direction must feel like a deliberate point of view, not a template.

## Avoid (these read as "AI made" or are the current look)
- Fraunces, Playfair, Inter, Space Grotesk, Poppins, Montserrat, Roboto as the main voice.
- UPPERCASE letter-spaced monospace micro-labels everywhere; amber/gold on near-black; dashed borders.
- Decorative gradients, glassmorphism/blur panels, glows, emoji, sparkles.
- Everything-is-a-rounded-pill; identical card grids with heavy borders; "hero with big headline + subtext" landing-page filler.
- Lorem ipsum or fake data. Use the real data provided.

## Data and assets (already in place)
- `public/design-lab/data.js` sets `window.MATINEE = { imageBase, movies[36], services[24], genres[], languages[{code,count}] }`. Movie fields: id, imdbId, title, language (ISO 639-1 original language, e.g. "en", "es", "ko"), overview, poster, backdrop, runtime, theatrical, home (dates "YYYY-MM-DD"), genres[], scores {tomatometer, tomatometerCount, popcornmeter, popcornmeterCount, imdb, imdbVotes, metacritic, letterboxd} (any can be null), services[{key,name,logo,included,paid}], tagline, certification, director[], cast[{name,character,profile}], trailer (YouTube key). Images: `imageBase + "w342" + poster`, `"w780"/"w1280" + backdrop`, `"w92" + service logo`, `"w185" + cast profile`. Read the file to see real values.
- `public/design-lab/icons.js` sets `window.MATINEE_ICONS.tomato(fresh)`, `.popcorn(full)`, `.imdb()` → SVG strings (fresh/full when score ≥ 60). You may restyle or redraw icons to fit your direction, but keep them recognizable (red tomato vs green splat; popcorn bucket vs spilled; yellow IMDb badge).

## What each direction must contain
Folder `public/design-lab/<slug>/`:
1. `index.html`: the Home page mock, plain HTML + CSS + vanilla JS (no frameworks; Google Fonts via <link> is allowed; no other CDNs). Load `../data.js` and `../icons.js`.
   - Wordmark "Matinee" designed for the direction; nav: At Home (active) / In Theaters (coming soon).
   - Filter + sort UI that is **genuinely better than a wall of chips**, covering: my services (the 6 featured first: Netflix, Prime Video, Apple TV, Disney+, HBO Max, Hulu; the rest reachable), genres, **original language (defaults to English only, so non-English movies are hidden until you add languages; show language names via `Intl.DisplayNames`, and make the default visible, e.g. "English" selected, so it's clear why some movies are missing)**, min Tomatometer / Popcornmeter / IMDb, review-count minimums ("only trust scores with at least N reviews": critics 20 / audience 500 / IMDb votes 1000 defaults; it can live in an advanced spot), sort (Newest at home, Theatrical date, Tomatometer, Popcornmeter, IMDb, A–Z). Make it work client-side on the 36 movies.
   - The movie list: poster, title, home date (and/or theatrical), scores as icon + number, service logos. Hovering/tapping a score shows a small tooltip: name, source, score, count (e.g. "Tomatometer · Rotten Tomatoes critics · 94% · 516 reviews").
   - Clicking a movie goes to `detail.html?id=<id>`.
   - Must look great at **1440px wide and at 390px (phone)**.
2. `detail.html`: the movie page in the same language (reads `?id=`, default to "The Odyssey" id if missing): title, tagline, year/rating/runtime/genres, big scores with counts, where to watch (here a stream/rent/buy split is fine), overview, director, cast, trailer link, links out (RT via rt url isn't in data; link IMDb by imdbId).
3. `notes.json`: `{"name": "...", "tagline": "one line", "fonts": ["..."], "palette": ["#hex", ...], "filters": "how the filter UI works, one or two sentences", "why": "2-3 sentences on the point of view"}`.

## Working rules
- Only create/edit files inside your own `public/design-lab/<slug>/` folders. Do NOT run git, pnpm, builds, or touch any other file. Others are working in sibling folders at the same time.
- A dev server already runs at http://localhost:3100 and serves `public/`: open `http://localhost:3100/design-lab/<slug>/index.html` in your preview browser. Check desktop and narrow widths (the preview can't resize, so also test by temporarily viewing in an iframe/narrow container or by reasoning about CSS; the lead will screenshot at 1440 and 390 with headless Chrome). Check the console for JS errors.
- Iterate on what you see until it's genuinely good: typography scale and rhythm, spacing, alignment, contrast, image cropping, empty states when filters match nothing.
- When done, report: the folder(s), a one-paragraph description of each direction, and anything you're unsure about.
