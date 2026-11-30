# Tennis Legends

A free, private tennis fantasy PWA built from the supplied [build plan](HalfCourt-Build-Plan.md). React, TypeScript, Vite, Supabase, and Cloudflare Pages. The original **HalfCourt** working name has been replaced by **Tennis Legends** throughout the application.

## Run locally

Use Node.js 24 or later.

```sh
npm ci
npm run dev
```

Open the printed local URL. With no credentials, the app starts in **demo mode**: a simulated Australian Open season, eight friends, a full 128-position bracket per tour, past results, an unfinished feeder match, and three of four current-round picks. Demo selections, profile edits, lobbies, and admin changes persist in this browser. These are explicitly labeled sample draws and scores, not official 2027 data. The demo clock starts on January 21, 2027 and advances while you use it.

## What works

- Tournament dashboard, tournament switching, round tabs, searchable autosaving selections, full draw navigation, match scorecards, and per-player fantasy point breakdowns.
- Combined, ATP-only, and WTA-only tournaments; two/one picks in finals. Search ignores accents.
- Delayed-match "Winner of X v Y" picks that resolve automatically to whoever wins. Byes are excluded from their round's selection pool.
- Private lobbies, invite codes/links, round/tournament/season standings, shared ranks, locked-round pick reveal, and global aggregate standings.
- Email/password sign-in with Supabase; profile editing; account-scoped IndexedDB network queues with focus/reconnect replay. The server rejects anything arriving after the deadline. Pending/failed saves are explicitly identified.
- Admin tournament creation, CSV/file/Wikipedia draw import with validation and preview, first-match scheduling, manual score entry, score recomputation, deadline overrides, permanent round locking, and feed health/review display.
- Installable PWA with generated PNG app icons, offline app shell, iPhone safe areas, mobile navigation, dark appearance, and Web Push service worker.
- Transactional PostgreSQL draw publishing, RLS, pick integrity triggers, irreversible deadline locks, bracket advancement, automatic carry-forward/conqueror picks, result corrections, protected manual results, and aggregate score access that does not reveal choices.
- ESPN ingestion, unmatched-result queue, stale-feed watchdog, quota-controlled backup provider slots, notification outbox and VAPID push delivery, cron definitions, keep-alive Worker, CI and private-repository backup workflow.

There are no payments, ads, paid tiers, or money flows.

## Connect a real game

1. Create a Supabase project. Copy `.env.example` to `.env.local` and fill in **only** its URL and public anon/publishable-compatible key. Never place the service-role key in a `VITE_` variable.
2. Apply the eight files in `supabase/migrations/` in filename order using `supabase db push`, or the SQL editor. They create the schema, policies, jobs, and Realtime publication.
3. In Supabase Auth, enable email/password. For a private friends' game, disable email confirmation as chosen in the build plan, or configure custom SMTP. Add the deployed app origin and localhost to permitted Auth URLs. The local CLI settings live in `supabase/config.toml`.
4. Sign up. In the SQL editor, promote only your account:

   ```sql
   update public.profiles set is_admin = true where user_id = 'YOUR_AUTH_USER_UUID';
   ```

   Browser clients cannot change `is_admin`. Reload after promoting yourself.
5. Set Edge Function secrets: `APP_ORIGIN`, a strong random `JOB_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (a `mailto:` contact). Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to functions. Generate VAPID keys with `npx web-push generate-vapid-keys`. Put the public VAPID key in `VITE_VAPID_PUBLIC_KEY` too.
6. Deploy functions:

   ```sh
   supabase functions deploy sync-results
   supabase functions deploy freshness-watchdog
   supabase functions deploy send-push
   supabase functions deploy admin-action
   supabase functions deploy daily-crosscheck
   supabase functions deploy kalshi-odds
   ```

   The jobs authenticate against `JOB_SECRET`; `admin-action` verifies the user's JWT and admin profile. JWT gateway checks are disabled intentionally because job secrets are not user JWTs; each function performs its own authorization.
7. Create Vault secrets named `tennis_legends_url` and `tennis_legends_job_secret`, then run `supabase/schedules.sql` **once**. The latter must equal `JOB_SECRET`. Windows and notifications run each minute, result polling each five minutes during active events, and the watchdog each ten minutes during live events. No result-provider calls are made between events.
8. Create your tournament in Admin, select it in the tournament switcher, and import its draw. CSV columns: `position,name,country,seed,entry_type`; include BYE rows to fill the bracket. Enter the first match's local date/time before publishing. Wikipedia import uses named bracket positions and credits contributors under CC BY-SA. Review every imported draw before publishing.
9. Publish round deadlines from Admin → Match results when order of play is available. Each deadline is one minute before that draw's first match. Publishing an early deadline opens picks with delay placeholders. Locked deadlines never reopen.

## Deploy to Cloudflare (Workers)

The app is deployed as a Cloudflare Worker that serves the built PWA as static assets. `wrangler.jsonc` in the repository root configures it (Worker name `legendstennis`, assets from `dist/`, single-page-app fallback), and `.node-version` pins Node 24.

Connect the GitHub repository under **Workers & Pages → Create → Import a repository**, then in the Worker's **Settings → Build**:

- Production branch: `codex/tennis-legends` (or a branch you merge it into)
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy --config wrangler.jsonc` (the explicit `--config` stops Wrangler from generating its own settings)
- Root directory: repository root
- Build variables: the three public `VITE_` variables from `.env.example` (leave them out to deploy the demo)

Every push to the production branch builds and deploys automatically. To diagnose a failed build, open the Worker → **Deployments → View build history**, or click Cloudflare's check next to the commit on GitHub. Re-running an old failed build rebuilds that old commit, not the latest one.

Cloudflare provides HTTPS, which is required for installation and push. Add the resulting `*.workers.dev` (or custom) origin to Supabase Auth and the Edge Function `APP_ORIGIN` secret. A real iPhone must open the HTTPS site in Safari, add it to the Home Screen, launch that icon, then enable notifications from Settings.

The optional Worker in `workers/keepalive/` uses public Supabase credentials supplied through Wrangler secrets. Deploy it with `npx wrangler deploy` from that directory. The optional weekly backup workflow runs only for a **private** GitHub repository and requires the `SUPABASE_DB_URL` repository secret. Database dumps contain personal data; do not enable public artifact backups.

## Results and backup setup

The ESPN adapter was checked against a public Australian Open response. A daily cross-check compares completed scores to a bulk backup response and queues disagreements. Both tour endpoints can return both tours and doubles; the adapter filters competition types, uses competitor IDs when athlete IDs are absent, and excludes unfinished sets. It matches both players **and** the draw round, handles reversed feed ordering, and queues uncertain matches instead of guessing. Manual results are protected at the database layer.

Backup product/account endpoints and credentials must be configured independently. The adapter supports these server-only pairs:

- `MATCHSTAT_URL`, `MATCHSTAT_KEY` — RapidAPI authentication; up to 45 requests/day.
- `TENNISAPI_URL`, `TENNISAPI_KEY` — bearer authentication; 450 requests/month maximum.
- `LIVETENNIS_URL`, `LIVETENNIS_KEY` — API-key authentication; live-state cross-check only, 90 requests/day.
- `APIFY_URL`, `APIFY_KEY` — bearer authentication; conservative five requests/day, 40/month.

Each configured endpoint is queried with `date`, `player_a`, and `player_b`. For the daily cross-check, the Matchstat endpoint receives only `date` and must return all singles matches for that day. Native result fields `player1.name`/`player2.name` or `homeTeam.name`/`awayTeam.name` are accepted, as is this normalized account/proxy response:

```json
{"matches":[{"playerA":"Jannik Sinner","playerB":"Carlos Alcaraz","status":"completed","winner":"A","completedSets":[{"a":6,"b":4},{"a":6,"b":3}]}]}
```

Provider products have different native endpoint paths and schemas. Configure an account endpoint or mapping that returns supported fields; these four integrations have **not** been validated against paid/account-authenticated responses. A missing or incompatible provider is treated as unavailable. No API keys or provider subscriptions have been created. Optional `ADMIN_EMAIL_WEBHOOK` and `ADMIN_EMAIL_WEBHOOK_SECRET` provide escalation email through your own email integration.

**The four-hour freshness objective is not yet a proven live guarantee.** It depends on provider setup, cron execution, push delivery, and timely admin response. The included historical rehearsal covers all 254 singles matches from the 2025 Australian Open, checks both final score breakdowns, and follows carry-forward/conqueror paths. Before inviting friends, validate provider mappings and complete the connected frozen-feed drill, real-iPhone push test, and live tournament rehearsal in the source plan. The app can run a tournament using manual results independently of the live feed.

## Verification

```sh
npm test                    # Scoring, bracket, delay, lock, import and feed parser tests
npm run test:db             # Actual PostgreSQL migrations, RLS, locks, autopicks and scoring via PGlite
npm run build               # TypeScript and production PWA build
npm run check:functions     # Deno type checks for all Edge Functions
npx playwright install chromium webkit
npm run test:e2e            # Isolated desktop Chromium and iPhone-sized WebKit flows
npm run spike:espn -- 20260120
node scripts/inspect-wikipedia.mjs
```

The database harness supplies an isolated Auth schema and real PostgreSQL roles, RLS, and triggers; Supabase-managed extensions and Realtime publication must also be verified on the actual Supabase project. Browser emulation does not replace a real iPhone install/push check. Google sign-in, provisional in-match fantasy points, and a full official-calendar bulk importer are deferred; the core gameplay does not require them.

## Source layout

- `apps/web/` — React player app, admin console, PWA, and offline queue.
- `packages/engine/` — deterministic bracket, scoring, pick, lock and import functions.
- `supabase/` — SQL migrations, Edge Functions and cron setup.
- `workers/keepalive/` — optional Cloudflare Worker.
- `e2e/` — Playwright player/admin flows.
- `.github/workflows/` — CI and optional private database backup.

Official references: [Supabase React Auth](https://supabase.com/docs/guides/auth/quickstarts/react), [Vite PWA](https://vite-pwa-org.netlify.app/guide/). Draw imports credit [Wikipedia contributors](https://en.wikipedia.org/) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
