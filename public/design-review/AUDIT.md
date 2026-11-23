# Matinee: design audit

Reviewed live at https://matinee-topaz.vercel.app (desktop 1280 wide, plus the 390px frame) and in the code. Pages checked: `/`, every filter popover, `/?services=netflix`, `/movie/1368337` (The Odyssey), `/movie/1376400` (Crawlers), `/movie/1595124` (Steps), `/movie/1375441`, `?trailer=1`, `/movie/999999999`.

## 1. Top-line verdict

1. The bones are right: the artwork-first hero, the per-poster theming and the navy palette already feel premium. The problem is everything bolted on top of them.
2. Too many containers: almost every piece of information sits in its own box with a border, a fill, an inset highlight and a shadow (facts, cast, sidebar cards, chips, score bars, logo trays). On themed pages those boxes turn brown or maroon and float on the navy page.
3. The type is spread thin: Instrument Serif (one weight, condensed) carries headings, sidebar titles, card titles *and numbers*. The UI uses about 27 font sizes and 13 corner radii, so nothing feels like a system.
4. The "dated" read comes from glossy buttons (an inset white highlight plus a colored glow), two-line dashboard filter segments, and decorative icons with no clear rule.
5. Fix in this order: fewer boxes, one type system, flat capsule buttons, a calmer sidebar. Then let the poster colors do the decorating.

Notation: tokens are from `src/app/globals.css` (`--bg #090d20`, `--s1 #121a3b`, `--s2 #1a2450`, `--s3 #242f63`, `--fg #f2f4ff`, `--fg-2 #b6bde6`, `--fg-3 #8089bd`, `--accent`, `--line*`). On movie pages these are overridden per poster by `src/lib/movie-theme.ts`. Option ids are `aspect/option`.

---

## 2. Aspects to fix (ordered by impact)

### `typography`

**What's wrong**
- `--font-serif` (Instrument Serif, loaded at weight 400 only, `layout.tsx`) is used for: the wordmark, movie H1, the tagline (26px italic), every section heading ("New this week", "Earlier", "Overview", "Cast", "More like this", 30–34px), the **sidebar card titles** (`Card` in `movie-detail/cards.tsx`, 30px, the same size as the page's section headings, so there's no hierarchy), rail card titles (`new-rail.tsx`, 26–30px), hero score **numbers** (`score-row.tsx`, 38px), More ratings numbers (`RatingRow`, 28px), the empty state and the 404. A condensed display serif reads as editorial or wedding-invitation in UI, and its numerals are thin and less legible. Numbers also show up in two families: serif in the hero and More ratings, Geist in cards and filters.
- Geist UI text uses about 27 distinct sizes (`text-[12.5px]`, `[13px]`, `[13.5px]`, `[14.5px]`, `[15px]`, `[15.5px]`…). Half-pixel steps can't be seen; they just add noise.
- Two-line "small label over value" patterns appear everywhere (filter segments, service tiles, fact boxes, sidebar rows). That makes it dense and samey.
- `font-feature-settings: "tnum"` is set on `body`, so prose (the overview) gets tabular figures too.

**Why it matters:** Apple-style calm comes mostly from one family, a short scale and weight contrast. Today the serif is diluted by overuse, so the movie title (the one place it shines) isn't special.

**Options**
- `typography/serif-titles-only`: *subtle refinement of current.* Instrument Serif only for the wordmark, the movie H1, the tagline and the 404 "Cut.". Section headings become Geist 600, 22px/1.2, `letter-spacing:-0.015em` (20px on phone). Sidebar headings become Geist 600, 15px. Rail card titles become Geist 600, 20px, `-0.01em`. **All numbers in Geist:** hero scores 600 30px `tabular-nums` `-0.02em`; More ratings 600 20px. Collapse the scale to 12 / 13 / 15 / 17 / 22 / 30 + display. Move `tnum` from `body` to a `.num` utility.
- `typography/all-geist`: drop the serif everywhere except the wordmark (Apple TV app feel). H1 Geist 700 `clamp(36px,5vw,68px)`, line-height 1, `-0.035em`. Tagline Geist 400 19px `--fg-2`, not italic. Section headings Geist 600 24px `-0.02em`. Labels 13px/500 `--fg-3`. Same 6-step scale as above.
- `typography/system-sf`: swap Geist for `Inter` (next/font, variable, `axes:["opsz"]`) behind an Apple-first stack: `-apple-system, BlinkMacSystemFont, "SF Pro Text", var(--font-inter), system-ui, sans-serif`. Apple devices then render real SF Pro. H1 700, `font-optical-sizing:auto`, `-0.03em`. Body 15/1.5 400. Labels 13/500. Serif kept only in the wordmark.
- `typography/newsreader`: keep an editorial voice but with a better-crafted serif. Replace Instrument Serif with **Newsreader** (Google, variable `opsz` 6–72, `wght` 200–800). Use 500 for the H1 and section headings and 400 italic for the tagline. It's less condensed and has real weights. Numbers and all UI stay Geist.

---

### `info-boxes` (the random boxes and backgrounds)

**What's wrong**
- **Facts grid** (`Fact` in `movie-detail.tsx`): six `rounded-2xl border border-line bg-s1` boxes, each with an inset highlight and a tiny accent icon. With 4 or 5 facts the grid leaves orphans: on `/movie/1595124` "Original language" sits alone on a row; `/movie/1376400` has a 3+2 hole.
- **Cast**: 12 bordered boxes that lift on hover (`hover:-translate-y-0.5`) but don't link anywhere, so the affordance is false.
- **Genre chips** on the hero are `bg-bg/70` navy boxes. On the warm Odyssey page they're navy squares on orange.
- **Every small badge has its own box style**: certification "R" (`rounded-[5px] border-[1.5px] border-fg-2`), header "Soon" (`rounded-md border-line-2`), language "Default" tag, the "Any" value pills in Min scores (`bg-bg` / `bg-accent/15`), the `+4` logo tile (`bg-s3`), poster date chips (`bg-bg/85 border-line-2`), the score bar (`bg-bg/90 rounded-[10px]`), the rail logo tray (`rounded-[11px] border bg-bg/85`). That's radii of 5, 6, 8, 9, 10, 11 and 13px, all with different fills.
- **Tinted surfaces don't match what's behind them**: `movie-theme.ts` makes `--s1/s2/s3` brown, maroon or purple per poster, but the page wash fades to navy as you scroll. At the bottom of `/movie/1368337` the cast boxes and the Links card are brown boxes on navy; on `/movie/1376400` they're maroon on navy. This is the "random background" effect.
- Extra fills: the JustWatch credit strip `bg-black/20`, and the Release "123 days" label masked with `bg-s1`.

**Why it matters:** each box says "this is a separate object". Apple groups with spacing and hairlines and keeps containers for interactive things or real groups. Fewer boxes is the single biggest step toward "clean".

**Options**
- `info-boxes/no-boxes-hairlines`: remove the containers. **Facts** become a plain `<dl>` grid (`repeat(3,1fr)`, column gap 32px). Each item gets `border-top:1px solid var(--line)` and `padding:14px 0`. Label Geist 13/400 `--fg-3`, **no icon**. Value 15/500 `--fg`. **Cast**: no box and no hover. Photo 64×64 `border-radius:999px` (or 56×72 r10), name 15/600, role 13 `--fg-3`, 3 columns on desktop. **Genres** become text in the meta line (`R · 2026 · 2h 53m · Action, Adventure, Fantasy`). Certification keeps an outline, 1px `--fg-3`, r4, 12px/600.
- `info-boxes/grouped-panels`: iOS "inset grouped" style, one panel per section. Facts form **one** panel: radius 16, `background: color-mix(in srgb, var(--fg) 5%, transparent)` (translucent, so it adopts whatever is behind it and the brown-on-navy problem goes away), no border, no shadow. Inside are 2 columns of rows split by hairlines inset 16px. Cast is one panel with a 2-column list and hairline separators. Genre chips: `rgb(255 255 255/0.10)` fill + `backdrop-filter: blur(12px)`, no border, `border-radius:999px`, 13px/500, height 28px.
- `info-boxes/translucent-tokens`: *refinement.* Keep the boxes but change what they're made of. In the movie theme, set `--s1: rgb(255 255 255/0.04)`, `--s2: /0.07`, `--s3: /0.11` (the hue still comes through from the wash). In-flow containers get no `border` (only popovers and sheets keep `--line-2`). Delete every `inset 0 1px 0` highlight (9 places) and drop shadow on in-flow cards. Radius tokens become 8 (small), 12 (control), 16 (card). Facts use `repeat(auto-fit,minmax(200px,1fr))` so there are no orphans.

---

### `movie-sidebar`

**What's wrong** (`movie-detail/cards.tsx`, `.st-side` in `globals.css`)
- Four stacked `Card`s (border `--line-2`, `bg-s1`, inset highlight, `0 18px 36px` shadow, r20), each with a 30px serif title, so they are as loud as the main column.
- **Where to watch**: each row has a 42px logo, bold name, sub-line and an External icon. Rent and Buy repeat the same 5 services, so `/movie/1376400` has 10 rows and the sidebar is taller than the main content. "Pay per title · via TMDB" exposes plumbing. The group count ("Rent 5") is noise.
- **Release**: gradient line with "123 days" masked on top, then the same "123 days" repeated in the sentence below. The same-day variant flips the order (home left, theaters right on `/movie/1595124`) versus theaters left, home right on `/movie/1368337`.
- **More ratings**: Metacritic shows its score twice (colored "88" badge and "88 / 100"). Letterboxd's value **wraps** to "4.3 /" over "5" (`/movie/1368337`; `RatingRow` value isn't `whitespace-nowrap`). The TMDB "logo" is a text tile.
- **Links**: five chip-buttons (`border-accent/30 bg-s2`) each with an External icon. "IMDb" duplicates the hero's IMDb button, and "JustWatch / TMDB" is unclear.
- Its top edge starts at `margin-top:330px`, level with nothing in the hero (it floats beside the buttons).

**Why it matters:** the sidebar's job is "where can I watch this tonight". Today it reads as four equal widgets instead of one clear purchase panel (compare Apple TV's "How to Watch").

**Options**
- `movie-sidebar/one-panel`: a single panel with `position:sticky; top:24px`, radius 16, translucent fill `rgb(255 255 255/0.05)`, no border or shadow. Sections are separated by hairlines, with labels Geist 13/600 `--fg-3` ("Where to watch", "Release", "Ratings", "Links"). **One row per service** (deduplicated across rent and buy): 32px logo r8, name 15/500, right-aligned 13px `--fg-3` text "Subscription", "Rent · Buy" or "Free". The whole row is the link (hover `rgb(255 255 255/0.06)`), with **no External icon**. Release is 2 columns of text ("In theaters Jul 17" / "At home Nov 17") plus "123 days later" in `--fg-3`. Ratings are a 3-up row of Geist 600 20px numbers with 12px labels. Links become plain `--fg-2` text links joined by " · ". The JustWatch credit is 12px `--fg-3` at the bottom with no strip.
- `movie-sidebar/no-chrome`: no panel at all. A column of sections separated by 32px spacing and a 1px `--line` rule, headings Geist 600 17px. Rows as in one-panel. Services the user picked in "My services" sort first and get a small 12px `--accent` label "Your service".
- `movie-sidebar/primary-cta`: promote the answer into the hero. The best option (the user's service, else first subscription, else first rent) becomes the primary hero button: "▶ Watch on Netflix" with a 20px logo, accent-filled. "Watch trailer" becomes secondary. The sidebar shrinks to a compact "All options" list (one-panel rows). Release, ratings and links move under the overview as text rows.
- `movie-sidebar/refined-cards`: *refinement.* Keep the 4 cards. Titles become Geist 600 15px. Use `border:0`, `rgb(255 255 255/0.05)` fill, r16, no shadow. External icon only on row hover. Metacritic keeps the badge and drops the right-hand number. Letterboxd value gets `whitespace-nowrap`. Rent and buy merge into one row labeled "Rent · Buy". Remove "via TMDB" and group counts. Release uses one left-to-right order always (theaters, then home).

---

### `buttons`

**What's wrong**
- Hero primary "Watch trailer" (`movie-detail.tsx`): 50px tall, `rounded-[13px]`, `inset 0 1px 0 rgb(255 255 255/.28)` gloss plus a colored glow `0 8px 20px -8px accent`, and `hover:brightness-110`. That gloss and glow is the "dated" read. Secondary "IMDb page" is a filled `bg-s2` box with a `--line-2` border and an External icon; on the Odyssey page it's a brown box.
- The same recipe repeats in the 404 CTA, the empty-state buttons (46px r13) and the phone "Show N movies" (52px r16 + gloss).
- Rail arrows (`new-rail.tsx`) are 40px rounded squares with border and fill. When disabled they're still a visible box at 35% opacity.
- Heights in use: 36/40/46/48/50/52px. Radii: 9–16px.

**Options**
- `buttons/capsule-flat`: Apple capsule. Height 44px, `border-radius:999px`, `padding:0 22px`, Geist 600 15px. **Primary**: solid `--accent` / `--on-accent`, no shadow, no inset, hover `background:var(--accent-hi)`, active `transform:scale(.98)`. **Secondary**: `background:rgb(255 255 255/0.12)` + `backdrop-filter:blur(20px) saturate(1.6)`, no border, `--fg` text. Icon only on primary (Play 14px). Secondary has no External icon. Rail arrows become 36px circles in the secondary style, and are hidden (not dimmed) when disabled.
- `buttons/rounded-rect-flat`: the same flat logic with macOS/visionOS geometry. Height 44px, radius 12px. Primary solid accent. Secondary is a ghost: `border:1px solid var(--line-3)`, transparent fill, hover `rgb(255 255 255/0.06)`.
- `buttons/one-filled`: only one filled button per view (the capsule-flat primary). Secondary actions become text buttons: Geist 500 15px `--fg-2` with a trailing chevron "IMDb ›" and hover `--fg`. The phone sheet's "Show N movies" stays filled.
- `buttons/refined`: *refinement.* Keep the shapes but remove every inset highlight and colored glow sitewide. Add one height token `--control-h:44px` and one radius token `--r-control:12px`. Hover changes background color (`--s2` to `--s3`, accent to accent-hi) instead of `filter:brightness`.

---

### `cards` (poster grid and "New this week" rail)

**What's wrong** (`/`, `movie-card.tsx`, `new-rail.tsx`, `.poster-frame` in `globals.css`)
- Each grid poster carries **two opaque boxes over the artwork**. Top-left is a date chip (`bg-bg/85 border-line-2`) with a poster-tone dot that means nothing to users. Bottom is a full-width score bar (`bg-bg/90 border-line-2 rounded-[10px]`) that covers the bottom ~15% of the poster, exactly where poster titles live ("Being Heumann", "Avedon", "Alien", "Hunting Matthew Nichols" are cut). On top of that, every card has a tone-tinted border and a colored glow at rest. With 1–2 scores the bar is mostly empty (`justify-between`).
- Under the poster sits a row of up to five 21px logo tiles plus a gray `+4` tile, which is visual confetti.
- Rail card: backdrop + calendar chip + **bordered logo tray** + 30px serif title + overview + meta + hairline + scores, inside a bordered, glowing `bg-s1` box. Too many layers.
- The "9 landed at home" count is teal (`text-accent-2`), a third color with no meaning.

**Why it matters:** the owner loves the artwork, but the cards put UI chrome on top of it.

**Options**
- `cards/art-clean`: nothing on the poster at rest. Poster r10, no border, `box-shadow:0 1px 2px rgb(0 0 0/.5)`. Tone glow and lift only on hover (keep the current hover). Below the poster: title 14/600; one meta line 12/400 `--fg-3` `Nov 12 · 2h 07m · Drama`; scores inline `🍅 90%  🍿 82%  IMDb 6.9` in Geist 12/500 with 12px glyphs (counts in the existing tooltip); at most 3 logos at 18px r5 plus "+2" as plain 12px `--fg-3` text (no tile).
- `cards/bottom-scrim`: keep scores on the art, but with no box. A 64px bottom scrim `linear-gradient(to top, rgb(0 0 0/.78), transparent)`, scores in white 12/600 with `text-shadow:0 1px 2px rgb(0 0 0/.6)`, left-aligned with a 10px gap (not full-width). The date moves to the meta line under the title. No tinted border.
- `cards/glass-chips`: *refinement.* Keep the layout. Chips become frosted: `background:rgb(10 12 24/0.45); backdrop-filter:blur(14px) saturate(1.4); border:0; border-radius:8px`. The score bar becomes `inline-flex` sized to its content, bottom-left, so it covers less of the title. Remove the tone dot and the resting tinted border.
- `cards/rail-overlay` (rail card): title (Geist 600 22px) and meta overlaid at the bottom of the backdrop on a scrim. No card body box, no border, no glow. Scores as plain text under the image. The logo tray goes away; up to 3 logos at 20px go in the meta row. The count text becomes `--fg-3` instead of teal.

---

### `mobile` (390px)

**What's wrong**
- **Movie page, below 1180px**: `.stage` collapses to one column and `<aside class="st-side">` comes *after* `.st-main`, so **Where to watch lands below the overview, 6 fact boxes and 12 cast boxes**, about 3 screens down (`/design-lab/_frame.html?src=/movie/1368337`). That's the product's main answer.
- **Home filter bar**: `Seg` has `min-width:132px` on phone, so only Genre and Language are visible. Min scores is cut, and Sort, How you watch and the count are off-screen (`/design-lab/_frame.html?src=/`).
- The nav's "In Theaters" in `--fg-3` lavender clashes with warm themed heroes (the header sits outside the themed `<article>`).

**Options**
- `mobile/watch-first`: below 1180px, put Where to watch directly after the action buttons. In `.st-left`, add a grid area `"side"` after `actions` and render the `WhereToWatch` card there under a `max-[1179px]:block min-[1180px]:hidden` pair (Release, Ratings and Links can stay at the end). Cast becomes a horizontal scroll rail of 72px circular photos with 12px names.
- `mobile/sticky-watch-bar`: on phone only, a bottom sticky bar (height 64px + safe-area, `rgb(9 13 32/0.75)` + `backdrop-filter:blur(20px)`, hairline top) with the best service's 28px logo, "Watch on Netflix" as the primary capsule, and "All options" opening the existing bottom sheet.
- `mobile/compact-filters`: phone filter bar as single-line pills (height 34px, r999, 13px/500, no icons, no label-over-value). That fits about 4 pills in 390px, with Sort as an icon-free "Newest ▾" pill pinned right.

---

### `filter-bar` (services strip + toolbar)

**What's wrong** (`filters/controls.tsx`)
- `Seg`: 56px two-line segments (12px label over 14px value), an 18px icon, a chevron and vertical dividers, inside a bordered `bg-s1` group with an inset highlight and shadow. Sort sits in a second identical box. It reads like a 2015 dashboard toolbar. The icons add noise (the Genre icon is a calendar look-alike).
- Active state is a 3px accent bar on top plus an accent icon, which is easy to miss.
- Services strip: 68px tiles with r18, border + inset + shadow and a hover lift. When one is selected, the others fade to 65% and look disabled. The selected tile gets a brand gradient wash plus a check badge hanging off the corner. The header row grows about 8px when "Clear" appears (`py-1` on the button), so the whole strip jumps (`/?services=netflix`).
- The popovers themselves are good (see Keep). Small nits: the boxed "Any" value pills and the pink filled checkboxes.

**Options**
- `filter-bar/pill-row`: single-line pills, height 36px, r999, `rgb(255 255 255/0.07)` fill, no border, Geist 14/500: "All genres ▾", "English ▾", "Any score ▾", "Any way ▾", then a spacer and "Newest ▾". **No icons, no label-over-value.** Active pill is inverted: `--fg` fill with `--bg` text (Apple Music / App Store filter chips), e.g. "Comedy +1". Sticky bar: `background:rgb(9 13 32/0.72); backdrop-filter:blur(20px) saturate(1.8)`, hairline bottom only.
- `filter-bar/segmented-track`: *refinement.* Keep one grouped control but make it one line ("Genre  All" with label `--fg-3` and value `--fg`), 44px tall, no icons, a 12px chevron, and no dividers. The pills sit inside one `rgb(255 255 255/0.05)` r12 track with a 4px gap (macOS segmented look). Active segment has `--fg` text plus a 6px accent dot before the value.
- `filter-bar/filters-button`: collapse Genre, Language, Scores and How you watch into one "Filters" capsule with a count badge ("Filters · 2") that opens one sheet with four sections. Sort stays a separate "Newest ▾" on the right. This is the most minimal option. Risk: the owner earlier wanted filters to read "unmistakably as controls", so show it next to pill-row.
- `filter-bar/services-logo-only` (strip variant): 52px logo squares r12 with the name below at 12px/500 `--fg-2` and the count dropped. No tile container, no shadow, no hover lift. Selected gets `box-shadow:0 0 0 2px var(--bg), 0 0 0 4px var(--fg)` plus a small check. Unselected stays at 100% opacity. Reserve the "Clear" slot so nothing shifts (`visibility:hidden` instead of unmounting).

---

### `movie-hero-scores` (hierarchy of the top block)

**What's wrong** (`movie-detail.tsx`, `score-row.tsx`)
- Six tiers of similar weight stack up: serif H1, then a 26px italic serif tagline (almost as loud), a meta row with the boxed "R", navy genre boxes, three 38px serif scores, and two 50px buttons.
- Scores show no names and no counts (counts live only in tooltips), although the owner asked for "Tomatometer / Popcornmeter / IMDb with counts… right away" (design-lab BRIEF-2). Faded scores sit at 60% opacity on busy art.
- The accent and the surfaces can disagree: Crawlers (`/movie/1376400`) has a cyan button on maroon cards. Keep per-poster accents, but derive surfaces and accent from related hues, or let surfaces be translucent (see `info-boxes`).

**Options**
- `movie-hero-scores/apple-tv-block`: H1, then the tagline at 17px italic `--fg-2`, then **one** meta line 15/500 `--fg-2`: `R · 2026 · 2h 53m · Action, Adventure, Fantasy` (certification as a 1px-outline badge, genres as text). Then scores: 20px glyph, Geist 600 24px number, and a 12px `--fg-3` count under it ("63 reviews"). Then buttons. Five tiers become four.
- `movie-hero-scores/score-strip`: scores as a 3-column strip with 1px `--line-2` vertical dividers. Each column has a 12px/500 `--fg-3` label ("Tomatometer"), a 28px Geist 600 value with the glyph inline, and a 12px count. Readable without tooltips; reads like Apple's App Store ratings header.
- `movie-hero-scores/refined`: *refinement.* Keep the layout. Tagline goes to 19px `--fg-2`. Genres become translucent pills (`rgb(255 255 255/0.10)`, blur, no border, r999). Scores become Geist 600 32px with a 12px count beneath. Faded scores use `--fg-3` color instead of opacity.

---

### `icons`

**What's wrong:** there's no rule for when something gets an icon.
- Filter segments each have an icon, and `GenreIcon` (`icons.tsx`) is nearly identical to `Calendar`.
- The same "home date" shows a `Calendar` icon on rail chips but a colored dot on grid chips.
- Fact labels carry tiny accent-colored User / Pen / Building / Globe / Wallet / Ticket icons.
- `External` appears on every Where-to-watch row, every Links chip and the IMDb button (about 15 on one page).
- Line icons (stroke 1.7, 14–18px) sit next to full-color brand logos and score glyphs, two visual languages competing.

**Options**
- `icons/actions-only`: icons only where they carry meaning or action: Play, score glyphs, brand logos, chevron, check, search, close, plus. Remove them from filter segments, fact labels, date chips and all `External` uses (the row hover and cursor are enough; outbound text links can end in a 12px "↗" text glyph).
- `icons/consistent-set`: keep icons in the filter bar and facts but swap to one family, `lucide-react` at `strokeWidth={1.5}`, 16px, `--fg-3`, never accent-colored. Use `list-filter` (Genre), `languages`, `gauge` (Scores), `tv` (How you watch), `arrow-up-down` (Sort). That fixes the calendar-for-genre confusion. `External` shows only on hover at 12px.
- `icons/refined`: *refinement.* Remove only the `External` icons and the fact-label icons, and make the rail and grid date chips match (dot everywhere or nothing). Leave the rest.

---

### Also noted (small, no options needed)
- Home has endless scroll over about 1,400 movies, so the footer and its required credits are effectively unreachable on `/`. Consider a "Load more" button after 3 pages, or repeating the credits on movie pages only (already there).
- "More like this" mixes date formats ("Apr 8, 2025" vs "Jul 25").
- Cast items lift on hover without being links. Either link them (TMDB person page) or remove the hover.
- The popover for "More services" can extend past the right edge of `.wrap` at 1280px. Align its right edge to the trigger.

---

## 3. Keep as is

- **Artwork-first movie hero**: the wide backdrop, the tilted `PosterBox` with its poster-colored blurred shadow and glow, the pointer tilt, and the reduced-motion fallback. This is the signature.
- **Per-poster theming** (`movie-theme.ts`): the dominant/accent extraction, WCAG-checked accent on buttons, and tinted headings. Keep it, and make surfaces translucent so the color comes from behind instead of being painted into boxes.
- **The midnight navy palette** and the two soft top glows on the home page.
- **Wordmark** "Matinee" with the accent dot.
- **Popover structure**: real sliders plus segmented review minimums, search in More services, the bottom sheets on phone with "Show N movies", and Escape and outside-click behavior.
- **Score system**: glyph + score + compact count, the global tooltip, and dimming of low-count scores.
- **Services strip as the primary filter**, the live count, and the "+726 in other languages" hint.
- **Voice**: "Cut." 404, "Nothing in the dark matches", "That's a wrap".
- **Trailer modal**: centered player, title, "Watch on YouTube" and close, with a URL-synced `?trailer=1`.
