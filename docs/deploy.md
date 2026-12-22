# Putting frame.world online

## 1. World server (Cloudflare)

In `worker/wrangler.jsonc`, `ALLOWED_ORIGINS` must list the site's address. Then:

```bash
pnpm worker:deploy
```

It prints the server's URL.

## 2. Sign-in (Supabase, optional)

frame.world can share chaos.gallery's project. Google, email codes and the email sender are then already set up. Otherwise, set those up as chaos.gallery's `docs/accounts.md` describes.

1. Run [`supabase/schema.sql`](../supabase/schema.sql) in the SQL editor. It adds one table, `frame_profiles`.
2. Under **Authentication → URL Configuration**, add the site's address and `http://localhost:5174/**` to the redirect URLs.
3. Put the project URL and publishable key in `worker/wrangler.jsonc` (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) and deploy the worker again. Without them the server treats everyone as a guest.

Sharing a project means sharing accounts: the same sign-in works in both apps, but each keeps its own name and preferences. The project's emails name one app only.

## 3. The site

`.github/workflows/pages.yml` builds `main` and publishes it to GitHub Pages at legitminh.com/frame.world. It reads these repository variables (**Settings → Secrets and variables → Actions → Variables**):

| Name | Value |
| --- | --- |
| `WORLD_URL` | the world server's URL. Unset: everyone is alone in their own world |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | turn on sign-in. Set them after step 2 |

After changing one, run the **pages** workflow again. The world server is not part of it: deploy that yourself after changing `worker/` or `src/lib/world/protocol.ts`.
