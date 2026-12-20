# Backlog: approved features (not started)

Approved by the owner on 2026-11-28 (worked out with another agent). **Not started.** Inspect what exists before changing anything; these are
mostly improvements to existing systems. Preserve existing behavior unless the item says otherwise. Features 7, 8, 10 and 11 touch the
notification architecture and should be designed together.

## Round 2 (approved 2026-11-29; ALL DONE, reviewed by Clara/Dolly/Vera/Jalen, fixed by Ivy/Fatima/Jasper/Omar)
1. ~~Horizontal rows snap instead of scrolling freely~~: done (e30b2cf).
2. ~~Phone: the header row (wordmark, bell, avatar, ‹ Back) pinned to the top while scrolling; frosted once content is under it; sticky filter bars stick below it; movie/TV overlay header too; anchor jumps land below it.~~ DONE (see PLAN "Pinned phone header" under Mobile).
3. ~~Installed app ‹ Back bug~~ DONE (nav-depth stamped the landed-on entry from a stale variable because Next replaces it during popstate before our listener; fixed + safety net). Original report: launch → movie → Back → same movie → Back (sometimes a few taps) ends on the home screen with a Back button that does nothing (nav depth says > 0 at the launch page). See `src/lib/nav-depth.ts`, `src/components/nav/back-button.tsx`; reproduce in the iOS simulator's installed web app.
4. ~~Movie/TV pages: during iOS's top rubber-band bounce, the fades over the hero artwork (bottom/side darkening gradient, poster-colour wash) move with the page while the pinned backdrop stays still, so they slide apart. Attach the fades to the fixed backdrop layer (`hero-backdrop.tsx`, `.hero-bd*`, `DetailLayout`) so image + fades never move; keep the page's bounce (don't disable overscroll).~~ done (detail-pages).
5. DONE (see PLAN "Sharing smart lists"). Share smart lists, with the same visibility options as regular lists (Private · Specific friends · Friends · Anyone with the link · Public). A viewer sees the OWNER's results: the list's saved filters including its services; "Follow my services" (`services=mine`) resolves to the owner's current services. Viewers can't edit; only the owner sees "new since" / Edited bar. (Ned prepared: random uuid ids, owner field, `visibility` column defaulting to private.) Respect blocks; reuse list-access rules.
6. ~~Remove "Make a list from these…" from smart lists~~: done.
7. DONE (the popover is gone with #9; Library rows / shared rows / menus follow the rules in PLAN). Tidy the Smart lists menu (owner screenshot): the highlighted row has a left inset but runs into the right edge; summaries overflow past the edge (truncate with an ellipsis inside the row); names are indented further than the "Smart lists" heading and the "+ Save these filters…" row (reserve check space only when needed / align). Check desktop popover, phone sheet, Library smart-list rows.
8. ~~Movie + TV pages: scores are the links (Tomatometer + Popcornmeter → the title's RT page, IMDb → IMDb page); remove the score tooltips (ScoreTips on the detail scores); remove the separate IMDb link next to the action buttons; Ratings area: Letterboxd score links to Letterboxd, Metacritic links to Metacritic if we have a URL (else plain), **remove the TMDB score**; **remove the Links section entirely** (incl. "Official site": owner chose to drop it). Keep TMDB attribution on /credits and JustWatch attribution where required.~~ done (detail-pages).
9. DONE (a–c, see PLAN "Filter bar"). Browse filter bar (At home / In theaters / TV):
   a. The pill row scrolls vertically and clips pills (owner screenshot, desktop): it must only scroll sideways (overflow-y hidden / enough padding for focus rings / hit areas).
   b. Remove the **Smart lists** pill/menu from the filter bar; smart lists are reached from the Library. Saving: a **"Save as smart list"** text button appears in the filter bar only when filters differ from defaults (next to Reset / Save as default). **Pinned smart lists stay** as pills in the filter bar (up to 3 per page).
   c. Pill order: Services · Score · Genres · Year (Released) · Length · Way (How you watch) · Language last. TV: Status after Length.
10. ~~Settings split into pages~~ DONE (Round 2 #10; see PLAN "Settings pages"): Settings split into pages with URLs `/settings/<section>` (iOS Settings pattern). Desktop: left sidebar of sections, content swaps on the right. Phone: `/settings` is a list of the sections (rows with chevrons + a one-line status), tapping opens the section full-width with ‹ Back to the list. Pages: **Account** (Profile; Delete account at the bottom) · **Browsing** (My services, Original language, Released, score trust minimums) · **Home** (Home sections) · **Notifications** (push on this device, devices, global push switch, per-type In-app/Push) · **Privacy & safety** (Privacy, Blocked users, Muted friends). **No redirects for old `/settings#…` links** (owner: don't add that logic); just update internal links to the new URLs.
11. ~~Quick-actions menu on grid cards~~ DONE a953bc2 (see PLAN "Quick actions on grid cards"): Quick-actions menu on grid cards (movies + shows, all lists, search, carousel, Library): desktop: a small "⋯" appears on hover in the poster corner (next to the bookmark) → mini menu: Want to watch · Watching · Watched · Not interested; phone: long-press a poster → the same actions as a bottom Sheet (suppress iOS's native link preview / callout on posters; a normal tap still opens the page). Not interested removes the card at once with Undo. Card layout otherwise unchanged.
12. ~~Vercel Deployment Storage~~ done (lead): ignoreCommand + design-lab/design-review deleted. Vercel Deployment Storage hit 10 GB (owner email): (a) `vercel.json` `ignoreCommand` so commits that only touch docs / *.md (e.g. backlog status) don't build; (b) delete archived mockups from `public/`: all of `public/design-review` and the shipped design-lab comparisons' shots/pages (keep the design-lab framework + index for future labs; remove their rewrites in next.config.ts and links/blocks); approved by the owner. Owner may also shorten Vercel's retention in the dashboard (optional).

## Round 3 (owner collecting a list, NOT started)
1. **DONE** Settings "Save changes" button: disabled until something on the page changed (dirty state; back to disabled after saving or when edits are undone); moved to the top, right-aligned on the same row as the page title (Account / Browsing / Privacy & safety: pages with a form; Home and Notifications save per switch). Consider phone layout (title row with "‹ Settings" link) and unsaved-changes behaviour.
2. (DONE) Phone bottom tab bar sits too high: too much space between the tab buttons and the bottom of the screen (installed app / Face ID iPhones). Today: 58px row + the full `env(safe-area-inset-bottom)` (~34px) under it (`src/components/nav/bottom-bar.tsx`). Proposal: tighter row (~50–52px) and only part of the inset under it (e.g. `max(env(safe-area-inset-bottom) - 14px, 6px)`), close to native iOS; one CSS variable for the bar height used by body padding, `.above-bottom-bar`, toasts (`70px + inset` in several files). Verify in the iOS Simulator installed app.
3. (DONE: scrim fixed, see PLAN "Pinned phone header") Movie page bounce still shows something sliding over the artwork. Suspect: the overlay header's dark top scrim (`.site-scrim`, part of the sticky header) moves with the bounce. Owner to confirm what slides.
4. (DONE, review fixes) Round 3 review fixes: leave guard for ‹ Back and header search, Save row never wraps (fixed 144×44px button, 22px titles), `aria-disabled` Save, cleaned name / handle compare, stale Save-bar CSS removed (see PLAN "Settings pages" → Saving).

## Parked ideas
- Catalog floor "everything with ≥ 10 TMDB votes" (instead of the era vote minimums), letting the users' review-count minimums do all the hiding: ~41.7k movies 2000+ vs ~14.9k listed today (no floor: ~95k). Parked by the owner (2026-12-07) to save database space (134 MB of Neon's free 500 MB); small titles load on demand when opened. Revisit if the plan or the space changes.
- OMDb as a Tomatometer fallback when MDBList is blank (~121 well-known older movies like Garden State, Happy Feet, Clerks II have an RT score on OMDb but not MDBList; OMDb gives no review count). Owner chose to accept the gap for now (2026-12-08).
- Going public / App Store: **parked by the owner (2026-12-20)**; Matinee stays a private friends site with today's RT/IMDb icons. If revived: research in Sol's findings (licensing per service, Apple requirements, alternatives); score icons → family **B · Meaning icons** (design lab `/design-lab/score-icons`), neutral labels ("Critics score" / "Audience score" / "IMDb rating"), source names in text, not-affiliated line, "Data via MDBList" + MDBList's paid plan (€20/month) for public display, contact email, content reporting, Sign in with Apple.
- Extend the back catalog before 2000 (e.g. 1980): not decided.

## Lead's intake notes (what exists today)

- **Notifications.** One row per notification in `notifications` (also the push outbox: `push_pending_at`, `pushed_at`). One switch per
  type in Settings → Notifications (`enabled` drives bell AND push); the old per-type `push_enabled` column exists but is unused (0022),
  so feature 11 can reuse it. Push payload (`src/lib/push-payload.ts`) has `tag: matinee-<id>` but no explicit id field; the service
  worker's `notificationclick` (`public/sw.js`) only focuses / navigates. Delivery: `src/lib/push-delivery.ts`. Bundled (summary) pushes exist
  (friend_review daily bundle).
- **Push permission.** Only from Settings → Notifications (`src/components/pwa/push-settings.tsx`); on iPhone it needs the installed app.
- **Views.** Saved views exist (migration 0011, `src/lib/saved-views.ts`, `views-pop.tsx`), per page (home / theaters / tv).
- **Lists.** `deleteListAction` exists; "Delete list" (with a confirm) lives at the bottom of the owner's list settings panel in `list-actions-bar.tsx`. Feature 5 = make it
  discoverable / consistent, not build it. Collaborators exist (0015). Visibility today: private / friends / link.
- **User search.** `src/lib/friends.ts` already searches users by handle and name (friends page); global search (`src/lib/search.ts`,
  `/api/search`) has Movies / TV / People.
- **Departure dates (feature 7): data gap.** TMDB / JustWatch watch-provider data has no "leaving on" date. The Streaming Availability API
  (v4) does (`expiresOn` on streaming options) but it's movies-only in our setup and 1,000 calls/month total, already used for deep links.
  Needs a data plan before building (e.g. SA's "changes" endpoint for expiring titles on the owner's services, filtered to titles on
  someone's Want to watch; check quota). TV departures may not be feasible.

## Status (lead keeps this current)

Owner (2026-11-28): work through the whole list; keep starting sub-agents as earlier ones finish.

- Done: #2 home sections (Flora: the "For you" carousel, layout B; Settings → Home sections); notifications store ids + 90-day cleanup of read ones (Henrik, dc2b7a6); #4 + #5 lists (Nadia); #9 search users (Rhea, 269f109). #7 data check: feasible via the Streaming Availability changes feed (~80 calls/month reserve).
- Done: #3 not interested (Sven, 014a749), #4/#5 lists (Nadia, 5e124e6), #10/#11 notifications (Hazel, d1502fa). Code reviews running for all three (+ dc2b7a6).
- Done: #8 contextual push prompt (Hazel, f6add35). Reviews done (Soren, Carmen, Gloria); fixes: Tuck (not interested), Fleur (lists), lead (notifications, 5afe70b).
- Done: #7 departure alerts (Mabel, 4b26ade).
- Done: #6 unified watched / ratings (Theo): one activity browser + query layer for the Library and profiles (Option B: Rating filter, Ratings shortcut; profile tabs Shelves · Reviews · Friends · Lists), same filters and sorts, privacy in `loadActivity`.
- Done: review fixes (Tuck c597cfc/8d76c32, Fleur 9451971), do= replay guard everywhere (Grace, 5faab16).
- Owner picked all three (2026-11-29). All three built, reviewed and fixed: #2 (Flora; fixes Sully 4bb8a78), #6 (Theo; fixes Kasimir 5bde766/4fae1ff), #1 Smart lists (Ned; fixes Kamal 2be5b91). **Every item on the approved list is shipped.**
- Done: #1 smart lists (Ned): saved views became smart lists (own page `/v/<id>`, New since you last looked, Edited bar, Library → Smart lists, pinned pills, TV, Make a list from these). Design lab archive: `/design-lab/smart-views`.
- Later ideas (owner: not yet): smart-list **alerts** for new matches (`view_new_matches`: bundled like friends' reviews, In-app / Push switches, per-list opt-in default off, max 5 per user, ids only; the `notify` / `notified_at` columns were deliberately not added); "hide watched" on smart lists; mixed Movies + TV lists; `availability.first_seen_at` for a true "new on Netflix".

## Proposed order

1. **Notifications foundation (10 + 11 together):** id in push payload + SW marks read via an authenticated POST before navigating (summary
   pushes → /notifications); per-type In-app / Push controls + global push switch (reuse `push_enabled`).
2. **Contextual push prompt (8):** builds on 11's push switch; shared one-time prompt state.
3. **Departure alerts (7):** after a data spike to confirm a source and the API budget; new type plugs into 10/11.
4. **Small, independent:** 5 (list delete), 4 (collaborator avatars + invite-specific-friends sharing), 9 (Matinee users in search, 10 per
   section).
5. **Discovery group:** 3 (Not interested) before 2 (configurable homepage sections), since sections must exclude not-interested titles.
6. **1 (smart-list Views)** and **6 (unified watched / ratings)**: larger UX reworks; design-lab first.

---

## The approved list (verbatim)

### 1. Improve Saved Views with Smart Lists — **DONE** (see PLAN.md → "Smart lists (saved views)")
Improve the existing Views functionality to make it more useful as a smart-list system.
- Review the existing Views implementation before changing anything.
- Improve how views are created, saved, edited, and managed.
- Make saved views function as reusable collections of filters.
- Avoid duplicating functionality that already exists.

### 2. Configurable Homepage Content — **DONE** (see PLAN.md → "Home sections")
Allow users to control which types of content appear on their main pages.
- Add settings for optional content sections.
- Include trending, popular, and similar discovery-oriented content.
- Let users enable or disable these sections.
- Respect those preferences across relevant homepage areas.

### 3. Not Interested Functionality — **DONE** (see PLAN.md → "Not interested")
Allow users to mark movies and shows as "Not Interested."
- Exclude those titles from main-page recommendations and discovery sections by default.
- Continue showing them in search results.
- Provide a way to view all titles marked Not Interested.
- Allow users to reverse the decision and bring titles back into normal discovery.
- *Done (2026-11-28).* For feature 2: any new discovery section for a signed-in user must leave these out: pass `userId` to `queryMovies` / `queryShows` / counts / option counts, or add `notInterestedCond(userId, media, idColumn)` (`src/lib/not-interested.ts`) to your own query.

### 4. Improve Collaborative Lists
**DONE** (see PLAN.md → Lists: collaborator avatars + people dialog, "Specific friends" sharing).
Improve the visibility and management of collaborative lists.
- Show collaborator avatars near the top of a list.
- Cap the number of avatars displayed.
- Allow users to open a modal showing all collaborators.
- Show each collaborator's avatar and username.
- Add a private-list sharing option that allows inviting specific friends, separate from existing friends-only and link-sharing options.

### 5. Improve List Management
**DONE** (see PLAN.md → Lists: ⋯ menu on the list page and every Library row, Delete list / Leave list with confirmation).
Add the ability to delete lists through the UI.
- Provide an accessible delete action.
- Ensure the delete action is consistently available regardless of list type.
- Include appropriate confirmation before deletion.

### 6. Unified Watched and Ratings Experiences — **DONE** (see PLAN.md → "Watched & ratings: one activity browser")
Make browsing watched titles and ratings consistent across personal and friends' activity.
- Apply the same sorting capabilities to both.
- Apply the same filtering capabilities to both.
- Use a consistent interface whether viewing your own activity or a friend's.
- Avoid maintaining separate experiences that duplicate functionality.

### 7. Streaming Departure Alerts
**DONE** (see PLAN.md → The daily job, step 6a "Streaming departures": Streaming Availability `changes` feed, 3-day sweep inside an 80-calls/month share of the quota, `title_departures`, `departure_soon` notification, Settings toggle). **v2 ideas:** season-level departures for shows (`item_type=season`, incl. Prime add-on seasons; the `season` column is ready), rent / buy departures, a one-call `/shows/{id}` verification before sending, free ad-supported services for people with no saved services.
Notify users when a movie or show on their watchlist is leaving one of their streaming services.
- Send the notification 7 days before departure.
- Use a fixed seven-day advance-notice period.
- Do not make the timing configurable per user.
- Add a Streaming Departure Alerts toggle under Settings → Notifications.
- Include the streaming service and departure date in the notification.

### 8. Contextual Push Notification Permission Prompt
**DONE** (see PLAN.md → PWA & web push → One notification system → Contextual prompt).
Introduce a contextual prompt for enabling push notifications instead of relying exclusively on Settings.

Trigger moments:
- When a signed-in user attempts to add a title to their watchlist.
- When a signed-in user adds a friend.

Behavior:
- Check the browser's notification permission state.
- Show the prompt only when permission is default (not yet approved or denied).
- If permission is granted or denied, don't show the prompt.
- Show the in-app prompt only once across both trigger types.
- If dismissed, don't repeatedly nag the user.
- If the user chooses to enable notifications, trigger the native iOS permission dialog.
- Keep Settings → Notifications available for changing preferences later.

The two triggers must share the same prompt state.

### 9. Add Matinee Users to Global Search
**DONE** (see PLAN.md → Search → Matinee users).
Extend global search to include Matinee users.
- Add a dedicated Matinee Users section alongside Movies, TV Shows, and People.
- Support searching by username, first name, and last name.
- Keep Matinee users separate from TMDB people.
- Reuse the existing user-search functionality.
- Respect existing blocking behavior and privacy restrictions.

Search results display change:
- Reduce initial results from 20 to 10 per section.
- Apply this to Movies, TV Shows, People, and Matinee Users.
- Keep independent Load More buttons for each section.

### 10. Mark Push Notifications as Read When Opened
**DONE** (see PLAN.md → PWA & web push → One notification system).
Ensure tapping a push notification updates its corresponding in-app notification's read status.
- Include the notification ID in the push payload.
- Pass the ID through to the service worker's notification-click handler.
- Have the service worker make an authenticated request to mark the notification as read before navigating.
- Keep notification bookkeeping separate from destination pages.
- Don't use query parameters to trigger database writes.
- Handle summary push notifications separately: tapping one should open the Notifications page, which already marks notifications as read.

### 11. Separate In-App and Push Notification Preferences
**DONE** (see PLAN.md → PWA & web push → One notification system).
Give users independent control over where they receive each notification type.

Settings → Notifications:
- Give every notification type two independent controls:
  - In-app notifications (notification bell/tray).
  - Push notifications (operating-system alerts).
- Preserve existing in-app notification behavior.
- Allow users to receive in-app notifications without push alerts.
- Don't allow push notifications for a type when its in-app notifications are disabled.
- Add a global push-notifications switch that disables all push alerts without changing individual in-app preferences.

### Implementation notes (from the discussion)
1. Inspect existing functionality first. Several features are improvements to existing systems, not requests to rebuild them.
2. Preserve existing behavior unless a specific change is described above.
3. Pay particular attention to notification architecture. Features 7, 8, 10, and 11 interact with one another and should be designed together.
4. Don't assume all features need to be implemented in one pass. Review dependencies and propose a sensible implementation order.
5. These are approved feature ideas, not completed implementations.

## Also pending (from the lead's chat, not in the list above)
- List pages' filter bar (`ListToolbar`) is still a solid band; make it see-through like the browse pages? (awaiting owner)
