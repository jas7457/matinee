# Matinee

New movies you can watch at home tonight, with Rotten Tomatoes and IMDb scores. See `PLAN.md`.

## Local setup

```bash
pnpm install
cp .env.example .env.local   # fill in TMDB_READ_TOKEN and MDBLIST_API_KEY
pnpm db:migrate              # creates the local embedded database in ./.pglite
pnpm dev
```

## Environment variables

| Variable | Used by | Notes |
|---|---|---|
| `DATABASE_URL` | site, sync | Postgres (Neon). Unset = embedded PGlite in `./.pglite` |
| `TMDB_READ_TOKEN`, `MDBLIST_API_KEY` | sync (and TMDB lookups from the site) | See `PLAN.md` |
| `STREAMING_AVAILABILITY_API_KEY` | sync | Direct watch links |
| `CRON_SECRET` | `/api/cron/*` | Manual, time-boxed sync runs |
| `BETTER_AUTH_SECRET` | site | Signs session cookies; accounts are off without it |
| `BETTER_AUTH_URL` | site | Public origin; optional on Vercel |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | site | Google sign-in |
| `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (or `APPLE_CLIENT_SECRET`) | site | Apple sign-in |

Creating the Google and Apple OAuth apps: `docs/oauth-setup.md`.
