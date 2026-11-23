# Matinee design lab, round 2: shared brief

Read `BRIEF.md` first (data, assets, required files, working rules all still apply). This round narrows in on what the owner liked. Look at the round-1 folders mentioned below in your preview browser before you start: `night/`, `living-room/`, `swiss/`, `marquee/detail.html`.

## Owner feedback on round 1
**Liked**
- **Night** (`night/`): the filter work. Services popover with the main 6 up top and "more services" below. Each score filter is its own real control (slider / select / segmented), not text. Leaning toward this direction overall.
- **Living Room** (`living-room/`): your services are **in your face, front and center** (logo strip you tap). The **"New this week" scrollable row** at the top.
- **Swiss** (`swiss/`): the **wordmark**: "Matinee" with the period/dot in an accent color. Reuse that idea (any fitting typeface; the dot in the accent color).
- **Marquee movie page** (`marquee/detail.html`): the **layered hero**: wide backdrop image with the **poster overlapping it, slightly tilted**. Liked that touch only, not the rest of that page.
- **Night movie page** (`night/detail.html`): **information hierarchy right at the top**: rating (PG-13 etc.), year, runtime, language; genres under that; then straight into Tomatometer / Popcornmeter / IMDb with counts. "I get all of that information right away."

**Disliked**
- Sentence-style filters (Programme); too playful / retro (Marquee); spreadsheet feel (Ledger).
- Swiss: plain, and its font (Schibsted Grotesk) isn't his favorite; its filters looked like nav links / separate pages instead of clickable filters. **Filters must read unmistakably as controls.**
- Living Room: sort and filter buttons don't feel premium.
- Night: home and especially the movie page feel **plain and sparse in detail**.

## What every round-2 direction must have
- Wordmark "Matinee" + accent-colored dot.
- Services as the most prominent filter: a logo strip right under the header (6 featured, tap to toggle, clear selected state, "More" opening the rest). Then a compact bar of **premium-feeling** popover controls: Genre, Language (English default, visible), Scores (sliders/segmented for min Tomatometer, Popcornmeter, IMDb + review-count minimums), Sort. Clear active states, a reset, live result count.
- A **"New this week" horizontal rail** above the main grid (scrollable, with arrows on desktop). Hide or keep it when filters are active, your call, but make it sensible.
- Poster grid: scores as icon + two stacked lines (score, compact count: exact under 1,000; "2.2K", "28K", "607K"; RT audience ≥50 is bucketed → "2.5K+"), service logos, title, home date. Tooltips with the full text. Dense enough (6–7 across on desktop, 2–3 on phone).
- **Movie page**: layered hero (backdrop + overlapping, subtly tilted poster with real depth; professional, not playful); the Night-style info block at the top (certification · year · runtime · language, genres, then the three big scores with counts); then **rich, not sparse** content: overview, director, cast with photos, where to watch (stream vs rent/buy with logos), trailer and IMDb buttons, home and theatrical dates, Metacritic/Letterboxd. Good visual hierarchy and enough texture that it doesn't feel empty.
- Professional and premium. Fonts: pick something with character that isn't on the round-1 avoid list and isn't Schibsted Grotesk. Test at 1440 and 390 (use `/design-lab/_frame.html?src=/design-lab/<slug>/index.html` for phone width; headless Chrome can't go below ~500px).
- You may copy code from `night/` or `living-room/` as a starting point for the filter logic, but the visual design must be your own and clearly better.
- Files: `public/design-lab/<slug>/index.html`, `detail.html`, `notes.json` (same format as round 1), plus your CSS/JS. Only touch your own folder.
