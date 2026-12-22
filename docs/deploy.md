# Putting frame.world online

## 1. Pin the two libraries

`package.json` links to local worktrees, which only exist on this computer. Push the branches `parallel-holds` (Keyflow) and `world-engine` (visual.editor), then replace each `link:` with that repository's commit, as chaos.gallery does.

## 2. World server (Cloudflare)

In `worker/wrangler.jsonc`, `ALLOWED_ORIGINS` must list the site's address. Then:

```bash
pnpm worker:deploy
```

It prints the server's URL.

## 3. Sign-in (Supabase, optional)

frame.world can share chaos.gallery's project. Google, email codes and the email sender are then already set up. Otherwise, set those up as chaos.gallery's `docs/accounts.md` describes.

1. Run [`supabase/schema.sql`](../supabase/schema.sql) in the SQL editor. It adds one table, `frame_profiles`.
2. Under **Authentication → URL Configuration**, add the site's address and `http://localhost:5174/**` to the redirect URLs.
3. Put the project URL and publishable key in `worker/wrangler.jsonc` (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) and deploy the worker again. Without them the server treats everyone as a guest.

Sharing a project means sharing accounts: the same sign-in works in both apps, but each keeps its own name and preferences. The project's emails name one app only.

## 4. The site

Build with the values from `.env.example` set, and `BASE_PATH` when the site is not at the root of its domain:

```bash
BASE_PATH=/frame.world VITE_WORLD_URL=https://… VITE_SUPABASE_URL=https://… VITE_SUPABASE_PUBLISHABLE_KEY=… pnpm build
```

Serve the `build` folder. There is no Pages workflow yet: it would fail until step 1 is done.
