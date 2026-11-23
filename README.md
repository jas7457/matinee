# Watch Tonight

New movies you can watch at home tonight, with Rotten Tomatoes and IMDb scores. See `PLAN.md`.

## Local setup

```bash
pnpm install
cp .env.example .env.local   # fill in TMDB_READ_TOKEN and MDBLIST_API_KEY
pnpm db:migrate              # creates the local embedded database in ./.pglite
pnpm dev
```
