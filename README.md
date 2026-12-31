# On the Table

Split the bill at order time. Everyone adds their own dishes as they order, so nobody does math when the check comes.

Stack, all on free plans: Vite + React + TypeScript on **Cloudflare Pages**, **Supabase** for Postgres, Realtime, anonymous sign-in and the 7-day cleanup.

## What is in step 1

| Path | What it is |
| --- | --- |
| `src/engine/split.ts` | The split engine. Integer cents only, largest-remainder rounding, ties go to whoever joined first. |
| `src/engine/demoDinner.ts` | Friday dinner from the design canvas. The test case for everything. |
| `src/engine/split.test.ts` | 24 tests, including 500 random dinners that must add up to the cent. |
| `src/lib/toEngine.ts` | Turns database rows into engine input (receipt prices win, missing dishes drop out). |
| `src/lib/api.ts` | The data layer: start, join, dishes, receipt, crowns, tips, reveal, live sync. |
| `supabase/migrations/0001_init.sql` | Tables, row-level security, RPCs, Realtime and the 7-day delete job. |
| `.github/workflows/keep-supabase-awake.yml` | Pings Supabase every 3 days so the free project never pauses. |

`npm run build` runs the tests first, so a broken split can never deploy.

## Set up (about 15 minutes, $0)

### 1. GitHub
Create an empty repo, then from this folder:
```
git remote add origin https://github.com/YOU/on-the-table.git
git push -u origin main
```

### 2. Supabase
1. Create a free project at supabase.com.
2. **Authentication > Sign In / Providers**: turn on **Allow anonymous sign-ins**.
3. **SQL Editor**: run each file in `supabase/migrations/` in order: `0001_init.sql`, `0002_preview.sql`, `0003_check_time.sql`, `0004_optional_tip.sql`, `0005_grants.sql`.
4. **Project Settings > API**: copy the Project URL and the `anon` public key.

### 3. Cloudflare Pages
1. **Workers & Pages > Create > Pages > Connect to Git**, pick the repo.
2. Framework preset **Vite** (build command `npm run build`, output `dist`).
3. Environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from step 2.
4. Deploy. Every push to `main` redeploys. Links like `/t/<slug>` work with no extra setup.

### 4. Keep it awake
In the GitHub repo: **Settings > Secrets and variables > Actions**, add `SUPABASE_URL` and `SUPABASE_ANON_KEY`. Run the workflow once by hand to check it.

## Demo mode
With no Supabase env vars, the app runs in demo mode: tables live in this browser, and two tabs act as two phones. The start screen has an **Open a demo dinner** button with the Friday dinner from the design. Good for a portfolio link that always works.

## Local
```
cp .env.example .env   # fill in the two values
npm install
npm run dev
npm test
```

## Rules
- Money is integer cents everywhere. `formatCents` is for display only.
- Rows are the source of truth. Realtime only says something changed; the app reloads the table.
- Touch targets at least 44px. Short, plain copy with no em dashes.

## Done
1. Split engine, schema, data layer.
2. Order time: start, share (QR and link), join, add a dish with suggestions, bubbles, tapped bubble (split, +1, edit, leave), list for the server. Live sync between phones.

3. Check time with a typed receipt: "Check's here", typing the receipt (prices, missing dishes, lines nobody added, tax, service charge, discount), the receipt check (claim or ignore, gaps stated plainly), payment (one person pays or split across cards, crowns, pay-back picks, tips with a service-charge warning), and the reveal: a card-holder sees their card and who owes them, a guest sees who to pay back. Reopening the list is one tap.

## Next steps
4. Receipt photo: a Supabase Edge Function using a Gemini API free-tier key. Typing it in stays the fallback.
