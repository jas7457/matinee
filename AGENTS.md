<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Project notes

Read `PLAN.md` first: it is the product spec (what the site does, data sources, junk filter, sorting, filters).

- Stack: Next.js (App Router, `src/`), TypeScript, Tailwind v4, Drizzle ORM, pnpm.
- Database: `src/db/schema.ts`. `src/db/client.ts` uses Postgres when `DATABASE_URL` is set (Neon in prod) and embedded PGlite in `./.pglite` otherwise, so local dev needs no DB server.
  - Change schema → `pnpm db:generate` (creates SQL in `drizzle/`) → `pnpm db:migrate`. Commit the generated migration files.
  - App code imports `db` from `@/db` (server only). Scripts/tests use `createDb()` from `src/db/client.ts`.
- Secrets live in `.env.local` (see `.env.example`); never commit them. Server-side only; never expose API keys to the browser.
- Checks before committing: `pnpm typecheck`, `pnpm lint`, `pnpm test`.
- Credits required in the UI: TMDB (logo + "This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB"), "Streaming data provided by JustWatch", MDBList.
- Git: commit and push directly to `main` (no pull requests). Run the checks above first; CI runs on every push and Vercel deploys `main`.
