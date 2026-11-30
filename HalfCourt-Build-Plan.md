# HalfCourt — Tennis Fantasy Build Plan

*Working name. A Superbru-style tennis fantasy game for Grand Slams and 1000-level events, running as a free iOS-installable app.*

Prepared 27 Nov 2026 · Target launch: **Australian Open 2027** (main draw starts 17 Jan 2027)

---

## 0. Summary of decisions

| Area | Decision | Why |
|---|---|---|
| App type | **Installable PWA** (web app added to the iPhone Home Screen) | Only route that is $0, needs no Mac, and still gets an app icon, full-screen view and push notifications on iOS. A native App Store/TestFlight app needs the $99/yr Apple Developer Program. |
| Frontend | React + TypeScript + Vite + `vite-plugin-pwa`, hosted on **Cloudflare Pages** (free) | Free static hosting, automatic HTTPS, a preview URL for every branch (needed for iPhone testing). |
| Backend | **Supabase Free**: Postgres, Auth, Row Level Security, Realtime, Edge Functions, `pg_cron` | One free service covers database, logins, live updates and scheduled jobs. |
| Results data | **ESPN's public (unofficial) tennis scoreboard JSON**, plus draw import and an **admin console for manual entry/override** | No free official tennis API exists; the admin console means the game never depends on one source. |
| Freshness | **Max 4 hours from a match ending to points showing in the app.** Normal target ~10 min. A watchdog detects a stale feed, tries a backup source, then alerts an admin with time to spare (§6.4). | ESPN gives no latency guarantee, and its tennis feed is known to lag at times. The guarantee comes from the design, not from ESPN. |
| Scoring | **Identical to Superbru's tennis fantasy**: 3 pts per net set, 1 pt per net game in sets won, 3 pt straight-sets bonus | As requested. Config-driven so it can be tweaked per tournament. |
| Picks | 4 per round: **M1 = men's top half, M2 = men's bottom half, W1 = women's top half, W2 = women's bottom half**, chosen from *every* player in that half | Your rule; replaces Superbru's seeded "bands". |
| Bracket model | **Player-based.** Every pick names a real player in a real match. | The normal case is always a known player. |
| Delays | **Only when the previous round hasn't finished** can a pick target a placeholder, e.g. "Winner of Fritz v Draper". It turns into the real player as soon as that match ends. | Your rule. Placeholders are an exception path, not the core model. |
| Events | Grand Slams, Masters/WTA 1000s **and ATP/WTA 500s** | Your rule. |
| Pick count | Combined events: **4 per round** (M1, M2, W1, W2). Men-only or women-only events: **2 per round** (M1/M2 or W1/W2). **Final: pick the winner** (1 men's, 1 women's). | Your rule. |
| Rounds & locks | **One round at a time.** A round opens when the previous round is complete and **locks 1 minute before its first match**. Only if a round is due to start before the previous one finishes does it open early, with delay placeholders. | Your rule. |
| Missed picks | **Autopick**: carry over your previous-round pick; if that player lost, take the player who beat them. | Your rule. |
| Group | **Private group** in one or more **lobbies** (invite links). **No payments in the app.** | Your rule. |
| Autosave | **Every pick saves the moment you tap it.** No submit button. | Your rule. |
| Lobby visibility | **As soon as a round locks, everyone in the lobby sees everyone's picks** for that round. **Lobby standings are always visible to all lobby members.** | Your rule. |
| iOS testing | Your own iPhone + Playwright WebKit in free CI + free real-device cloud minutes + friend beta. **No Mac anywhere.** | See §11. |
| Running cost | **$0/month** (optional custom domain is the only possible cost) | See §13. |

Open questions are in §16. Where I had to choose, I used the default marked **(default)**.

---

## 1. Goals and constraints

**Goals**
1. Superbru-like fantasy game for: all 4 Grand Slams, all 9 ATP Masters 1000s, all 10 WTA 1000s, and all ATP 500 and WTA 500 events.
2. Each round, every user picks one player from each half of each draw, from **all** players in that half: 4 picks (M1, M2, W1, W2) at combined events, 2 picks at men-only or women-only events.
3. Superbru scoring, live-updating leaderboards, private lobbies, season-long standings.
4. Works as an app on iPhone; usable by friends with a link.

**Constraints**
- $0 to run. No paid APIs, no paid hosting, no Apple Developer Program.
- No Mac for building or testing.
- One-person (you) admin; must survive a broken data feed during a live Slam.
- **No payments of any kind in the app**: no entry fees, prizes, purchases, subscriptions or ads.

**Non-goals for v1**: doubles, ATP/WTA 250s and below, payments or real money of any kind, App Store listing, Android-specific work (the PWA will work on Android anyway).

---

## 2. Game rules (the spec)

### 2.1 Tournaments in scope (2027 season)

| Event | Tours | Draw size (singles) | Rounds | Month |
|---|---|---|---|---|
| Australian Open | ATP + WTA | 128 / 128 | 7 | Jan |
| Roland Garros | ATP + WTA | 128 / 128 | 7 | May–Jun |
| Wimbledon | ATP + WTA | 128 / 128 | 7 | Jun–Jul |
| US Open | ATP + WTA | 128 / 128 | 7 | Aug–Sep |
| Indian Wells | ATP + WTA | 96 / 96 | 7 | Mar |
| Miami | ATP + WTA | 96 / 96 | 7 | Mar |
| Madrid | ATP + WTA | 96 / 96 | 7 | Apr–May |
| Rome | ATP + WTA | 96 / 96 | 7 | May |
| Canada (men Toronto, women Montreal in 2027) | ATP + WTA | 96 / 96 | 7 | Jul–Aug |
| Cincinnati | ATP + WTA | 96 / 96 | 7 | Aug |
| Monte-Carlo | ATP only | 56 | 6 | Apr |
| Shanghai | ATP only | 96 | 7 | Oct |
| Paris | ATP only | 56 | 6 | Oct–Nov |
| Doha | WTA only | 56 | 6 | Feb |
| Dubai | WTA only | 56 | 6 | Feb |
| Beijing | WTA only | 96 | 7 | Sep–Oct |
| Wuhan | WTA only | 56 | 6 | Oct |
| **ATP 500s** (16 in 2027) | ATP only, unless a WTA event shares the venue and week | Mostly 32; some larger or smaller | 5–6 | Year-round |
| **WTA 500s** | WTA only, unless an ATP event shares the venue and week | Mostly 28–32; some larger | 5–6 | Year-round |

Notes
- Men play best-of-5 at Slams; everything else is best-of-3. Superbru scoring naturally gives men's Slam picks more points; that's accepted.
- **Never hard-code draw sizes.** The app reads the size from the imported draw; the table is for planning only.
- **Combined vs single-tour is set per event in the admin console.** A combined event (both tours, same venue and week) has 4 picks per round. A men-only or women-only event has **2 picks per round** (M1/M2 or W1/W2).
- 500s are created event by event from the official ATP and WTA calendars. Many weeks have several 500s running at once; each one is its own game with its own leaderboard, and all of them feed the season standings.
- Exact dates come from the official ATP/WTA/Slam calendars; enter them in the admin console when each event is created.

### 2.2 Bracket shape and rounds

Every draw is stored as a **power-of-two bracket**; byes fill the gaps.

| Draw | Bracket | Byes | Round names | R1 pickable players per half |
|---|---|---|---|---|
| 128 | 128 | 0 | R1, R2, R3, R4, QF, SF, F | 64 |
| 96 | 128 | 32 (top 32 seeds) | R1, R2, R3, R4, QF, SF, F | 32 (seeds with byes don't play R1) |
| 56 | 64 | 8 (top 8 seeds) | R1, R2, R3, QF, SF, F | 24 |
| 48 (some 500s) | 64 | 16 (top 16 seeds) | R1, R2, R3, QF, SF, F | 16 |
| 32 (most 500s) | 32 | 0 | R1, R2, QF, SF, F | 16 |
| 28 (some 500s) | 32 | 4 (top 4 seeds) | R1, R2, QF, SF, F | 12 |

Players with a bye are **not pickable in R1** (they have no match). They become pickable from R2.

### 2.3 The picks: M1, M2, W1, W2

| Pick | Meaning |
|---|---|
| **M1** | Any men's player in the **top half** of the men's draw who plays in this round |
| **M2** | Any men's player in the **bottom half** |
| **W1** | Any women's player in the **top half** of the women's draw |
| **W2** | Any women's player in the **bottom half** |

- "Top half" = draw positions 1 to N/2, i.e. the half that feeds Semi-final 1. "Bottom half" = positions N/2+1 to N, feeding Semi-final 2.
- A fresh set of picks is made every round (as in Superbru). The same player can be picked in multiple rounds.
- **Semi-finals:** M1 = one of the two players in SF1; M2 = one of the two in SF2.
- **Men-only / women-only events:** only the two picks for that tour (M1/M2 or W1/W2) in every round up to the semi-finals.
- **Final:** pick the player you believe will **win** the men's final and the women's final (either finalist), scored normally. That's 2 picks at a combined event and 1 pick at a single-tour event.

| Event type | R1 → SF | Final |
|---|---|---|
| Combined (both tours) | 4 picks per round | 2 picks (men's final, women's final) |
| Men-only or women-only | 2 picks per round | 1 pick |

### 2.4 Picking an unknown winner (delayed rounds only)

The bracket model is **player-based**. In the normal case every match in round r has two known players (or a bye), and a pick is simply "player X in match Y".

Placeholders exist **only** for delays:

- If round r opens for picking while a round r−1 match is unfinished (rain, darkness, a long day), that one side of the round-r match is shown as a **placeholder**: **"Winner of Fritz v Draper (in progress, 4-6 6-3 2-1)"**.
- You can pick the placeholder. You score whatever the eventual winner does in round r.
- **As soon as the delayed match finishes, the placeholder is replaced by the real player** in the draw and in everyone's picks. From then on it's an ordinary player pick.
- Or pick a specific player from the unfinished match instead, e.g. "Draper (if he gets through)". If he loses, the pick scores 0, and if the lock hasn't passed you get a push to change it.
- Stored as: `player_id` (normal picks, always filled once known) plus `pending_from_match_id` (set only for a placeholder pick, cleared when it resolves).

### 2.5 When picks open and lock

**One round at a time.** Rounds are run separately for each draw (men's and women's), because the two draws often start a round on different days.

- **R1 opens** as soon as the draw is published in the app.
- **Round r opens when every round r−1 match in that draw is complete.** All picks for that round use known players.
- **Round r locks 1 minute before its first match** (the earliest scheduled round-r match in that draw, from the order of play). Example: if the first men's R3 match is at 11:00, all men's R3 picks lock at 10:59.
- **Delay exception (the only time a round opens early):** if round r is scheduled to start while some round r−1 matches are still unfinished, round r opens anyway, with placeholders for the unfinished matches (§2.4). It opens as soon as the order of play listing round-r matches is published (tournaments usually post it the evening before), so there's time to pick. If no order of play is out yet, it opens 12 hours before round r's first scheduled match.
  - At Grand Slams, round 1 is spread over three days and round 2 often starts before it ends, so the delay exception will be routine there, not rare.
- Lock times come from the order of play and can be overridden by the admin. **Once a lock time passes, a `locked` flag is set permanently**, so a later schedule change (e.g. a rain delay before the first match) can't reopen picks.
- Locking is enforced **in the database** (trigger + RLS), not just hidden in the UI.
- **The moment a round locks, everyone in your lobby can see everyone else's picks for that round** (including autopicks, marked "Auto"). Before the lock, nobody sees anyone else's picks.
- Push reminders go out when a round opens, 2 hours before the lock, and 15 minutes before the lock (to anyone with picks missing).

### 2.6 Scoring (Superbru, with no negative scores)

Per picked player, per match:

| Component | Points |
|---|---|
| **Net sets**: (sets won − sets lost) × 3 | 3 per net set |
| **Net games**: for each set the player **won**, (their games − opponent's games) | 1 per net game. Games in sets the player lost don't count. |
| **Straight-sets bonus**: player won the match without dropping a set, and the match actually started | 3 |
| **Walkover** (match never started) | Scored as a 6-3 straight-sets win for the player who advances: 6-3 6-3 (best of 3) or 6-3 6-3 6-3 (best of 5). The withdrawn player scores 0. |
| **Retirement/default** (match started) | Score the **completed** sets only. The winner still gets the straight-sets bonus if they hadn't dropped a set. |
| **Floor: no negative scores** | A pick's total is never below 0. A loser who wins sets can still score points; a loser who would come out negative scores 0. (This also covers the rare winner by retirement who had dropped a set and won none.) |

Worked examples (checked by running the reference code in Appendix A):

| Result (picked player's games first) | Net sets | Games | Bonus | **Total** (after the 0 floor) |
|---|---|---|---|---|
| Won 7-6 3-6 6-0 6-4 (Superbru's own example) | 6 | 9 | 0 | **15** |
| Lost 6-7 6-3 0-6 4-6 (other side of the same match) | −6 | 3 | 0 | **0** (would be −3) |
| Won 6-4 6-4 6-4 (men, Slam) | 9 | 6 | 3 | **18** |
| Won 6-3 6-2 (women) | 6 | 7 | 3 | **16** |
| Lost 4-6 4-6 | −6 | 0 | 0 | **0** (would be −6) |
| Won 6-3 2-1 retired | 3 | 3 | 3 | **9** |
| Retired trailing 3-6 1-2 | −3 | 0 | 0 | **0** (would be −3) |
| Won 2-6 1-0 retired (dropped the only completed set) | −3 | 0 | 0 | **0** (would be −3) |
| Won 0-6 0-6 7-6 7-6 7-5 | 3 | 4 | 0 | **7** |
| Lost 6-0 6-0 6-7 6-7 5-7 | −3 | 12 | 0 | **9** (a loser can still score, and even outscore the winner) |
| Won 6-0 6-0 6-0 | 9 | 18 | 3 | **30** |
| Walkover win, best of 3 (6-3 6-3) | 6 | 6 | 3 | **15** |
| Walkover win, best of 5 (6-3 6-3 6-3) | 9 | 9 | 3 | **21** |

Other scoring rules
- **Round score** = sum of that round's picks (4 or 2, per event type). **Tournament score** = sum of rounds. **Season score** = sum of tournaments.
- Tie-breakers (default): 1) more picks whose player won their match, 2) higher score in the most recent round, 3) shared rank.
- **Autopicks for missed picks** (made automatically at the lock, shown with an "Auto" badge):
  - Take your pick for the same position (M1, M2, W1 or W2) in the previous round.
  - If that player **won**, they're picked again. If they **lost**, you get **the player who beat them**. Either way it's "the winner of the match your last pick played in", who is always in this round's match in the same half.
  - If that previous match is still unfinished (delay case), the autopick is its placeholder.
  - **Final:** from your two semi-final picks for that tour, take the one who reached the final; if both did, the one who scored more in the semi-final (M1 if tied); if neither did, the player who beat your M1 pick.
  - **Round 1** has no previous pick, so a missed R1 pick scores 0 and later rounds autopick from R2 onward once you've made a pick. (See the open question in §16.)
  - Autopicks repeat round after round, so a user who stops picking keeps riding the same path through the draw.
- All values live in a `scoring_config` JSON per tournament (Superbru values by default), so you can tweak them later, e.g. give walkover winners points.

### 2.7 Edge cases

| Situation | Handling |
|---|---|
| Withdrawal before R1, replaced by lucky loser | Draw entry updated. Anyone who picked the withdrawn player gets a "change your pick" push before the lock; after the lock, that pick scores 0 (a walkover-style outcome). |
| Match suspended overnight (rain/darkness) | Match stays `suspended`. Next round can open with a placeholder for that side (§2.4). Points post when the match completes. |
| Whole day washed out | Lock times move with the order of play automatically, unless a lock has already passed (it stays locked). |
| Result corrected after the fact | Scores are pure functions of (picks, results), so the scorer recomputes everything idempotently. |
| ESPN feed slow, down or wrong | Watchdog and escalation ladder (§6.4) keep the 4-hour maximum. Admin enters or corrects the score by hand; manual entries are flagged `source = manual` and never overwritten by the feed. |
| Bye in R1 | Not shown as pickable; bye matches are auto-resolved. |
| A user's previous pick got a walkover win | Autopick still carries them forward (they're the winner of that match). |
| Same delayed match picked as a placeholder by one user and as a specific player by another | Independent; each pick resolves on its own when the match ends. |

### 2.8 Lobbies, picks reveal and standings

- **Lobbies** are private groups joined by invite link or code (like Superbru pools). A user can be in several lobbies; their picks are the same in all of them (one set of picks per user per round).
- **Autosave:** tapping a player saves the pick immediately. The card shows "Saving…" then "Saved ✓" with the time. Changing your mind before the lock just overwrites it. There's no submit button, so nothing is lost if you close the app. If the phone is offline, the pick is queued on the device and sent as soon as it reconnects (§8). If it can't be sent before the lock, you get a clear "not saved" warning.
- **Picks reveal at lock:** the instant a round locks, a **"Lobby picks"** view opens for that round: every member's picks in a grid (rows = members, columns = M1/M2/W1/W2), with live scores filling in as matches play, plus "% of lobby that picked X". It's pushed to everyone via Supabase Realtime, so nobody has to refresh.
- **Lobby standings are always visible to every member of the lobby**: before, during and after rounds. Tabs: this round (live), this tournament, season. Each row shows rank, name, points and movement since the last round; tap a row to see that member's picks for any locked round.
- There's also a global leaderboard across all users and a season table per lobby across every event.

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Phone["iPhone (Home Screen PWA)"]
    UI[React app + service worker]
  end
  subgraph CF["Cloudflare (free)"]
    Pages[Pages: static app hosting]
    KA[Worker cron: keep-alive ping]
  end
  subgraph SB["Supabase Free"]
    Auth[Auth]
    DB[(Postgres + RLS)]
    RT[Realtime]
    EF1[Edge fn: sync-results]
    EF2[Edge fn: send-push]
    EF3[Edge fn: freshness-watchdog]
    Cron[pg_cron]
  end
  APIFY[(Backup APIs: Matchstat, tennisapi.dev, Live Tennis API, Apify)]
  ESPN[(ESPN public scoreboard JSON)]
  WIKI[(Draw source: official draw / Wikipedia)]
  UI -- loads --> Pages
  UI -- login, picks, reads --> Auth & DB
  RT -- live scores/leaderboards --> UI
  Cron -- every 5 min during play --> EF1
  EF1 -- fetch --> ESPN
  EF1 -- upsert matches, recompute scores --> DB
  DB -- events --> EF2
  EF2 -- Web Push --> UI
  Cron -- every 10 min during play --> EF3
  EF3 -- stale match --> APIFY
  EF3 -- admin alerts --> EF2
  KA -- every 2-3 days --> DB
  Admin[Admin console in the same app] -- draw import / manual results --> DB
  WIKI -. import .-> Admin
```

### 3.1 Why a PWA (and not a native app)

| Option | Cost | Mac needed | On your iPhone | Push notifications | Sharing with friends |
|---|---|---|---|---|---|
| **PWA (chosen)** | $0 | No | Home Screen icon, full screen | Yes, iOS 16.4+ once added to Home Screen | Send a link |
| React Native/Expo, no Apple program | $0 | No | Only inside the Expo Go developer app | No (server push uses APNs, which needs the paid program) | Not practical |
| Native via TestFlight/App Store | $99/yr Apple Developer Program | No (Expo EAS builds in the cloud) | Real app | Yes | TestFlight / App Store |

The PWA is built so it can be wrapped later (Capacitor or Expo) if you ever decide the $99 is worth it (see §17).

### 3.2 Repository layout

```
halfcourt/
  apps/web/                 React PWA (player app + admin console)
  packages/engine/          Pure TS: bracket math, delay placeholders, scoring, lock rules
  supabase/
    migrations/             SQL schema, RLS policies, triggers
    functions/sync-results/ ESPN ingestion (Deno)
    functions/send-push/    Web Push sender (VAPID)
    functions/freshness-watchdog/  Stale-result detection + escalation (§6.4)
    seed/                   Test tournaments, replay data
  workers/keepalive/        Cloudflare Worker cron (keeps Supabase from pausing)
  e2e/                      Playwright tests (WebKit, iPhone profiles)
  .github/workflows/        CI: lint, unit, e2e, deploy previews
```

`packages/engine` is shared by the browser, the Edge Functions and the tests, so scoring can't drift between client and server.

---

## 4. Data model (Postgres)

```sql
-- Tournaments and draws
create table tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null,              -- "Australian Open"
  season int not null,             -- 2027
  level text not null check (level in ('SLAM','1000','500')),
  format text not null check (format in ('COMBINED','ATP_ONLY','WTA_ONLY')),  -- 4 picks vs 2 picks per round
  starts_on date, ends_on date,
  timezone text not null,          -- venue tz, e.g. 'Australia/Melbourne'
  status text not null default 'setup' check (status in ('setup','open','live','complete')),
  scoring_config jsonb not null default '{"pointsPerNetSet":3,"pointsPerNetGameInSetWon":1,"straightSetsBonus":3,"walkoverPoints":0,"minPickScore":0}',
  rules_config jsonb not null default '{"lockMinutesBeforeFirstMatch":1,"earlyOpenHoursIfNoOrderOfPlay":12,"finalMode":"pick-the-winner","allowConditionalPicks":true,"autopick":"carry-forward-or-conqueror"}'
);

create table draws (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments on delete cascade,
  tour text not null check (tour in ('ATP','WTA')),
  draw_size int not null,          -- 128 / 96 / 56
  bracket_size int not null,       -- 128 / 128 / 64
  best_of int not null check (best_of in (3,5)),
  external_ref text                -- ESPN event/grouping id once matched
);

create table players (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  name_key text not null,          -- normalized for matching (no accents, lowercase, "first last")
  country char(3),
  tour text not null,
  espn_id text unique
);

create table draw_entries (        -- one row per bracket position
  draw_id uuid references draws on delete cascade,
  position int not null,           -- 1..bracket_size
  player_id uuid references players,   -- null = BYE
  seed int,
  entry_type text,                 -- Q, WC, LL, PR, ALT, SE
  primary key (draw_id, position)
);

create table matches (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid references draws on delete cascade,
  round int not null,              -- 1..log2(bracket_size)
  match_no int not null,           -- 1..bracket_size/2^round
  half text not null check (half in ('TOP','BOTTOM','FINAL')),
  player_a uuid references players,    -- known player; null only while a feeder match is unfinished
  player_b uuid references players,
  scheduled_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending','scheduled','live','suspended','completed','retired','defaulted','walkover','bye','cancelled')),
  winner char(1) check (winner in ('A','B')),
  sets jsonb not null default '[]',        -- [{"a":7,"b":6},{"a":3,"b":6},...] completed sets only
  live_set jsonb,                          -- in-progress set for display
  source text not null default 'feed' check (source in ('feed','backup','manual')),
  updated_at timestamptz default now(),
  started_at timestamptz,                  -- first time the feed showed it live
  ended_at timestamptz,                    -- when we first saw it finished (any source)
  last_feed_change_at timestamptz,         -- last time the score/status actually changed
  stale_level int not null default 0,      -- 0 ok, 1 suspected, 2 backup tried, 3 admin alerted, 4 second alert
  stale_snoozed_until timestamptz,         -- admin "it's a rain delay" snooze
  unique (draw_id, round, match_no)
);

-- Health of the ingestion job itself
create table sync_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  matches_changed int,
  error text
);

-- One window per (draw, round): opens when the previous round completes (or early on delay), locks 1 min before first match
create table pick_windows (
  draw_id uuid references draws on delete cascade,
  round int not null,
  opens_at timestamptz,
  opened_early boolean not null default false,   -- true = delay exception, placeholders allowed
  locks_at timestamptz,            -- first scheduled round-r match minus 1 minute
  locks_at_override timestamptz,
  locked boolean not null default false,   -- flipped once, never un-flipped
  autopicks_done boolean not null default false,
  primary key (draw_id, round)
);

-- Users, lobbies, picks
create table profiles (
  user_id uuid primary key references auth.users,
  display_name text not null,
  is_admin boolean not null default false,
  timezone text default 'America/Los_Angeles'
);

create table lobbies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner uuid references profiles,
  invite_code text unique not null,
  scope text not null default 'season' check (scope in ('season','tournament')),
  tournament_id uuid references tournaments
);
create table lobby_members (lobby_id uuid references lobbies on delete cascade, user_id uuid references profiles, primary key (lobby_id, user_id));

create table picks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles not null,
  tournament_id uuid references tournaments not null,
  draw_id uuid references draws not null,
  round int not null,
  pick_code text not null check (pick_code in ('M1','M2','W1','W2','MF','WF')),   -- MF/WF = final picks
  match_id uuid references matches not null,
  side char(1) not null check (side in ('A','B')),
  player_id uuid references players,            -- the picked player (normal case)
  pending_from_match_id uuid references matches, -- set ONLY for a delay placeholder pick
  is_auto boolean not null default false,       -- created by the autopick job
  updated_at timestamptz default now(),
  unique (user_id, draw_id, round, pick_code),
  check (player_id is not null or pending_from_match_id is not null)
);

create table pick_scores (
  pick_id uuid primary key references picks on delete cascade,
  points numeric not null,
  breakdown jsonb not null,            -- {netSets, gamePoints, bonus}
  final boolean not null default false,
  computed_at timestamptz default now()
);

create table push_subscriptions (
  user_id uuid references profiles,
  endpoint text primary key,
  p256dh text not null, auth text not null,
  prefs jsonb default '{"lockReminders":true,"results":true}'
);
```

Views/materialized views: `leaderboard_round`, `leaderboard_tournament`, `leaderboard_season`, `lobby_leaderboard`. Refreshed by `sync-results` after any result change (small data, so a full refresh is fine).

**Integrity checks enforced in SQL**
- `picks` insert/update trigger: rejects if the `pick_windows` row for (draw, round) isn't open yet, is `locked`, or `now() >= coalesce(locks_at_override, locks_at)`. Placeholder picks are rejected unless the window `opened_early`.
- **Window job** (`pg_cron`, every minute during a live tournament): opens windows when the previous round completes or the delay exception applies; sets `locked` at the lock time; then runs the **autopick** step for every missing pick (`is_auto = true`).
- Trigger also checks pick code ↔ half ↔ tour (M1 must be a men's TOP-half match, etc.), that W1/W2 aren't used at an ATP-only event (and vice versa), that the side isn't a bye, and that a placeholder pick is only allowed when its feeder match is genuinely unfinished.
- When a delayed match finishes, `sync-results` fills `player_id` on every placeholder pick that points at it and clears `pending_from_match_id`.
- RLS: users write only their own picks; **read other users' picks only if they share a lobby and the round's window is `locked`**; **any lobby member can read that lobby's standings at any time** (`lobby_leaderboard` exposed through a view filtered by `lobby_members`); only `is_admin` can write tournaments, draws, matches, windows.

---

## 5. Draw engine (`packages/engine`)

Pure functions, unit-tested to 100%.

- `bracketSize(drawSize)`: next power of two (96 → 128, 56 → 64).
- `matchesInRound(size, r) = size / 2^r`; `roundCount(size) = log2(size)`.
- `halfOf(size, r, m)`: TOP if `m <= matchesInRound/2`, BOTTOM otherwise, FINAL for the last round.
- `feeders(r, m)`: round 1 → positions `2m−1` and `2m`; later rounds → matches `(r−1, 2m−1)` and `(r−1, 2m)`.
- `resolveSide(match, side)`: player if known, else `{ pendingFrom: feederMatch }` (drives the "Winner of X v Y" label).
- `advance(match)`: on completion, write the winner into the parent match's side `A` (odd `m`) or `B` (even `m`).
- `pickablePool(draw, round, half)`: all players in round-r matches in that half (byes excluded), plus a placeholder for any side whose feeder match is unfinished.
- `lockTime(window, matches)`: earliest `scheduled_at` among the round's matches minus 1 minute, unless overridden.
- `windowState(draw, round, matches, now)`: closed / open / open-early (delay) / locked.
- `autopick(previousPick, matches)`: winner of the previous pick's match (or its placeholder if unfinished); semi-final → final rule from §2.6.

Byes: draw import writes `player_id = null` for bye positions; generating R1 creates `status='bye'` matches that auto-advance the seeded player.

---

## 6. Data ingestion

### 6.1 Draws (once per tournament, after the draw ceremony)

Three importers, all ending in the same **preview → validate → publish** screen:

1. **Wikipedia draw page via the MediaWiki API** (free, usually updated within hours of the draw). Parse the bracket templates (positions, seeds, Q/WC/LL markers). License is CC BY-SA, so credit it on the draw screen.
2. **Paste/CSV**: `position, name, country, seed, entry_type`. A 128-line draw takes ~15 minutes to type or clean from the official draw PDF. Always-works fallback.
3. **ESPN round-1 matchups** as a cross-check (ESPN gives matches and rounds, not bracket positions).

Validation before publish: correct count, byes only against top seeds, no duplicate players, every seed present, halves balanced.

### 6.2 Results (continuous during play)

- **Source:** `https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard` and `.../wta/scoreboard`. Matches sit under `events[].groupings[].competitions[]`, with `round.displayName` and `status.type.description` ("Scheduled", "Final", "Retired", "Canceled"). Field names for set scores, walkovers and scheduled times are **confirmed in the Phase 0 spike**. It's unofficial and undocumented: treat it as best-effort.
- **Job:** `pg_cron` → `pg_net` → Edge Function `sync-results`
  - every **5 min** while any match of a live tournament is scheduled/live (venue time ~10:00–02:00),
  - every **60 min** otherwise during a tournament, **off** between tournaments.
- **Matching ESPN → draw:** map ESPN player ids to `players.espn_id` on first sight via `name_key` (strip accents, lowercase, handle "Last, First"). Then a result for players X and Y in round r is matched to the draw match in round r whose two sides resolve to X and Y. Anything unmatched goes to an **admin review queue**; nothing is guessed silently.
- **Writes:** upsert `matches` (never over `source='manual'`), `advance()` winners, recompute `pick_windows.locks_at` from new schedule times, recompute affected `pick_scores`, refresh leaderboards, enqueue push notifications.
- **Backup feeds (all free, used only by the watchdog in §6.4 and a daily cross-check):**

| Order | Source | Free allowance | What the free tier gives | Role |
|---|---|---|---|---|
| 1 | **Matchstat "Tennis API – ATP WTA ITF"** (via RapidAPI) | 50 requests/day | Same endpoints as the paid plan, including live scores and completed results | Main backup + daily cross-check |
| 2 | **tennisapi.dev** | 500 calls/month, 10/min | Last 30 days of matches and stats; live scores on a 60-second delay. Licensed for personal/evaluation use (fine for a private, no-payment group) | Second backup |
| 3 | **Live Tennis API** (livetennisapi.com) | 100 requests/day | Live and upcoming matches with current scores. Completed results are paid, so it's only useful while a match is still showing live | Tells a frozen ESPN match apart from a real long match |
| 4 | **Apify** tennis scrapers | $5 credit/month | Flashscore/Sofascore-based results on demand | Last automatic resort |

  Budget: a stale match costs 1–3 backup calls, and the daily cross-check uses ~4 Matchstat calls (ATP + WTA, yesterday + today). Even a heavy week stays far inside 50/day. Keys live in Supabase secrets; each source has its own adapter that returns the same `MatchResult` shape, so swapping sources is one file.
- **Daily cross-check:** once a day, compare every match ESPN marked final in the last 24 hours against Matchstat. Any score mismatch goes to the admin queue (catches wrong scores, not just late ones).

### 6.4 Freshness guarantee: 4 hours maximum

**Requirement:** a finished match's points appear in the app no more than **4 hours** after the match ends. Normal case: about 5–10 minutes (5-minute polling plus ESPN's own delay).

**What's known about ESPN's latency.** ESPN publishes no SLA or latency figures. The scoreboard JSON is the feed behind espn.com's own scores, and community guides report a cache window of only seconds for its scoreboards generally. For tennis specifically, though, developers report it is inconsistent: sometimes fine, sometimes with significant delays in status updates during and after matches, varying even between matches in the same tournament. No one has published durations. So the plan treats ESPN as "usually minutes, occasionally unknown" and enforces the 4 hours itself.

**Watchdog** (Edge Function `freshness-watchdog`, run by `pg_cron` every 10 minutes while a tournament is live). It flags a match as **suspected stale** when any of these is true:

| Signal | Rule | Why it works |
|---|---|---|
| Frozen live score | Match is `live` and `last_feed_change_at` is more than **30 min** ago | A single tennis game rarely lasts that long, so a live score that hasn't moved in 30 minutes almost always means a frozen feed (or a rain delay, which auto-snoozes or the admin snoozes) |
| Next round has started | A player from this match appears `live` or `completed` in the next round while this match isn't `completed` | Proves the match ended, even if ESPN never marked it final |
| Stuck on "scheduled" | Still `scheduled` while a **later match on the same court** is `live` or `completed` | Proves this match was played but the feed never picked it up |
| Tournament-wide freeze | During scheduled play hours, **no score changes in any match** of the tournament for 30 min | The whole feed is stale even though the job runs fine |
| Job down | No `sync_runs` row with `ok = true` in the last **20 min** | The poller itself is broken. Alerts admins immediately (skips straight to the push step) |

**Escalation ladder.** Times are from when the match is flagged. Worst case, a match is flagged about **40 minutes after it really ends** (30-minute freeze rule plus up to 10 minutes until the next watchdog run). Every backup step that returns a final score applies it with `source = 'backup'` and stops the ladder; you can confirm or correct it later.

| Time since flagged | Worst case since match ended | Action |
|---|---|---|
| 0 min | ~40 min | `stale_level = 1`. Re-fetch ESPN by date for that tournament day, plus a per-match ESPN endpoint if the Phase 0 spike finds one |
| +10 min | ~50 min | `stale_level = 2`. **Matchstat** lookup for this match |
| +20 min | ~1 h | **tennisapi.dev** lookup; **Live Tennis API** check (if it still shows the match live, it's a genuinely long match, so the alarm is snoozed for 30 min) |
| +30 min | ~1 h 10 min | **Apify** scraper run for this match |
| +40 min | ~1 h 20 min | `stale_level = 3`. All four backups failed: **push to you**: "Sinner v Fritz (AO R3) may be stale. Tap to enter score." |
| +1 h 40 min | ~2 h 20 min | `stale_level = 4`. Second push plus email. Leaderboard shows a "results pending for 1 match" banner |
| — | 4 h | **Limit.** |

**Single admin (you).** No second admin. For the 4-hour limit to fail, ESPN **and** all four backup sources would have to miss the same match, **and** you'd have to miss two alerts. Overnight sessions (AO and the Asian events play overnight in California) rely on the backup chain. If it ever comes to that, the "results pending" banner tells players why.

**Rain delays:** admins can snooze a match's watchdog (`stale_snoozed_until`) with one tap from the alert. ESPN's suspended status, when present, auto-snoozes.

**Measuring it:** each match stores `ended_at` and the time points were first posted. An admin "Freshness" panel shows the median and the worst delay per tournament, so you can see whether the 4-hour limit is ever at risk.

### 6.5 Admin console (same app, admin-only routes)

- Create tournament → set dates, venue timezone, rules/scoring config.
- Import/validate/publish draws. Edit entries (late withdrawals, lucky losers).
- Match list per round with inline score entry (`6-4 3-6 7-6` text box parsed into sets), outcome (completed/retired/walkover/defaulted), and a "lock this as manual" toggle.
- Lock-time overrides per (draw, round, half).
- Review queue for unmatched feed data. "Recompute all scores" button.
- Broadcast push ("Draw is out, R1 picks open!").

---

## 7. Scoring engine

- `scorePlayer(result, side, config)` in `packages/engine` (reference code in Appendix A).
- `scorePick(pick, matches)`: normal pick → score `player_id` in its match. Placeholder pick → score whoever won the feeder match. Conditional pick whose player didn't come through → 0. Match not finished → provisional/none. Result floored at `minPickScore` (0).
- Run server-side in `sync-results` after every result change; the client uses the same function only for "live provisional points".
- Golden-file tests: one full historical Slam (all 254 singles matches) with a set of fake users' picks and hand-checked totals.

---

## 8. App screens

| Screen | Contents |
|---|---|
| **Home** | Current/next tournament card, your round score, countdown to the next lock, "picks missing" warning |
| **Picks** (main screen) | Round tabs. Four cards (M1, M2, W1, W2) at combined events, two at single-tour events; 2 or 1 in the Final. Tapping a card opens a **searchable list of every match in that half**: both sides, seeds, country flags, live state, and a "Winner of X v Y" placeholder only where the previous-round match is unfinished. Lock countdown per card. Locked cards show your pick and live score. |
| **Draw** | Bracket view per draw with your picks highlighted; zoomable by half/quarter |
| **Live** | Your four players' matches with live set scores and provisional points (Supabase Realtime) |
| **Lobby** (home of each lobby) | **Standings table** (round live / tournament / season), always visible to all members. **Lobby picks** grid for every locked round, live-updating. Invite link. |
| **Leaderboards** | Global table across all users; season table per lobby |
| **Lobbies** | Create lobby, share invite link, join by code, switch between your lobbies |
| **Settings** | Name, timezone, notification preferences, "Install on iPhone" guide |
| **Admin** | §6.5, plus the stale-match queue and Freshness panel from §6.4 |

UX notes
- All times stored in UTC, shown in the user's timezone (AO locks will land in the evening in California).
- First-launch guide for iPhone: Share → **Add to Home Screen** → open from the icon → enable notifications (push only works from the Home Screen app).
- **Autosave implementation:** each tap does an upsert on `picks` (unique per user/draw/round/pick code) with optimistic UI. Offline taps go into an IndexedDB queue that the service worker replays (Background Sync isn't available on iOS, so it also replays whenever the app is opened or regains focus). The server's lock check is the final word.
- Designed for one-handed use: bottom tab bar, large tap targets, safe-area padding for the notch/home indicator.
- Don't use the Superbru name or tournament logos; use plain event names.

---

## 9. Notifications (Web Push, free)

- VAPID keys generated once; stored as Supabase secrets.
- `send-push` Edge Function using a Web Push library; subscriptions saved per device.
- Triggers: lock reminders (12 h and 1 h before each lock if picks are missing), "your conditional pick was eliminated", your players' results, round summary, "draw published, picks open".
- iOS requirements: iOS/iPadOS 16.4 or later, app opened **from the Home Screen**, permission requested from a user tap (not on page load).

---

## 10. Security and privacy

- Supabase RLS on every table (§4). Service-role key used only in Edge Functions.
- Picks hidden from others until the round locks (stops copying), then shown to everyone in the same lobby.
- **Login:** Supabase's built-in email sender is test-only (2 emails/hour, team addresses only). Options:
  - **(default)** Email + password with email confirmation off for a private friends' game, plus Google sign-in (free),
  - or plug in a free transactional email provider via custom SMTP for magic links/password resets.
- Admin = `profiles.is_admin`, set by hand in the database for you only.
- Back up weekly: `supabase db dump` from a CI job into a private repo artifact (the free tier has no automatic backups).

---

## 11. iOS testing plan (free, no Mac)

| Layer | Tool | Cost | What it covers | When |
|---|---|---|---|---|
| Unit | Vitest on `packages/engine` | Free | Bracket math, delay placeholders, scoring, lock rules | Every commit |
| Database | Supabase CLI local stack (Docker on Windows/Linux) + SQL tests | Free | RLS, lock triggers, pick validation | Every commit |
| E2E in Safari's engine | **Playwright WebKit** with iPhone device profiles, on GitHub Actions Linux runners | Free | Full flows (sign up → pick → lock → score) in WebKit at iPhone sizes, screenshots | Every PR |
| **Real iPhone (yours)** | Cloudflare Pages preview URL per branch → Safari → Add to Home Screen | Free | Install, standalone mode, safe areas, push, real touch | Every feature |
| On-device debugging | Eruda console overlay, enabled with `?debug=1` (dev builds only) | Free | Console logs, network, storage on the phone, no Mac Web Inspector needed | As needed |
| Other iOS versions/devices | TestMu AI (formerly LambdaTest) free plan's monthly real-browser minutes; BrowserStack free trial (~30 min) | Free (limited) | Older iOS Safari (16.4, 17, 18), iPad layout | Before each launch milestone |
| Friend beta | Share the preview link with 3–5 iPhone-owning friends | Free | Real usage, confusing UI, timezone issues | Phase 5 |
| Full rehearsal | **Replay mode**: load a finished Slam, run a simulated clock through all 7 rounds | Free | Round opening/locking, delay exception, autopicks, walkovers, retirements, leaderboards end to end | Phase 5 |
| Live feed rehearsal | Point ingestion at early-January ATP/WTA events (not in the game) | Free | ESPN parsing on live data before AO | Phase 5 |
| **Frozen-feed drill** | In replay mode, freeze the simulated feed mid-match and skip a "Final" status | Free | Watchdog flags within 40 min, backup runs, admin push arrives on your iPhone, points post well inside 4 h | Phase 5, and once before each Slam |

iOS test checklist (run on your phone before every tournament)
- [ ] Add to Home Screen → launches full screen with the right icon and splash
- [ ] Login survives closing/reopening the app and a phone restart
- [ ] Notification permission prompt appears from a button tap; test push arrives on the lock screen
- [ ] Picks list scrolls smoothly with 64 matches; search works with accents (e.g. "Ruud", "Świątek" via "swiatek")
- [ ] Lock countdown is correct in your timezone; a locked card can't be changed (also try via a second device)
- [ ] Delay placeholder "Winner of X v Y" can be picked and later shows the real name
- [ ] A men-only 500 shows only M1/M2 (and 1 pick in the Final)
- [ ] Skip a round on purpose: an "Auto" pick appears at the lock and follows the carry-forward/conqueror rule
- [ ] Autosave: tap a pick, force-quit the app immediately, reopen: the pick is still there
- [ ] Offline: pick while in airplane mode → shows "waiting to save", saves automatically when back online; warns clearly if the lock passed first
- [ ] At the lock, the Lobby picks grid appears on a second phone without refreshing
- [ ] Lobby standings are visible to a member who hasn't made any picks
- [ ] Dark mode, Dynamic Type (large text), landscape doesn't break layout

If you ever go native (§17): Expo can build an iOS **Simulator** app in the cloud without an Apple account (free plan includes up to 15 iOS builds/month), and Appetize's free tier can run it in a browser for a small monthly allowance. Installing on a real iPhone, TestFlight and push still need the $99 program.

---

## 12. Build phases and timeline (part-time, solo, to AO 2027)

| Phase | Dates (2026–27) | Deliverables | Exit criteria |
|---|---|---|---|
| **0. Spike & setup** | 28 Nov – 1 Dec | GitHub repo; Supabase + Cloudflare accounts; hello-world PWA installed on your iPhone **with a working test push**; script that fetches ESPN ATP/WTA scoreboards and prints matches/sets/status; script that parses one Wikipedia Slam draw | Push works on your phone; ESPN set-score + walkover fields identified; one 128 draw parsed correctly |
| **1. Engine + schema** | 2 – 8 Dec | `packages/engine` (bracket, delay placeholders, scoring, locks, combined vs single-tour) with tests; SQL migrations, RLS, triggers | Appendix A examples pass; pick-after-lock rejected by DB |
| **2. Admin console** | 9 – 15 Dec | Create tournament; draw import (Wikipedia + CSV) with validation; manual score entry; lock overrides | You can import last US Open's draws and enter results by hand |
| **3. Player app** | 16 – 24 Dec | Auth, profiles, lobbies + invite links, Picks screen with half lists, delay placeholders, 4-pick and 2-pick layouts, Draw view, leaderboards | A friend can join a lobby and make all 4 picks on an iPhone |
| **4. Live data + push** | 26 Dec – 3 Jan | `sync-results` with matching + review queue, `pg_cron` schedule, Realtime live scores, Web Push reminders/results, keep-alive Worker, **`freshness-watchdog` + escalation ladder + 4 backup adapters + daily cross-check** | Live early-January matches flow in with no manual help; Freshness panel shows real ESPN delays |
| **5. Rehearsal & beta** | 4 – 12 Jan | Replay of a past Slam with simulated clock; frozen-feed drill; device-cloud checks; 3–5 friend beta; bug fixes; DB backup job | Full replay with correct final leaderboard (hand-checked sample); every drilled stale match posted in < 4 h |
| **Launch** | ~14 – 16 Jan | Import AO 2027 draws right after the draw ceremony; open R1 picks; push "picks open" | R1 locks on time; first results score correctly |
| **6. Post-AO: 500s and single-tour events** | Feb | Retro; fixes; bulk event creation for the 500 calendar; run Doha/Dubai and February 500s in 2-pick mode; check the admin workload of several events per week | Two single-tour events running in the same week without issues; ready for Indian Wells (early March) |

Buffer: if behind schedule, cut in this order: Draw bracket view → "% picked" stats → Google sign-in → provisional live points. **Never cut:** DB-enforced locks, manual score entry, delay placeholders.

---

## 13. Cost and free-tier limits to watch

| Service | Plan | Cost | Limits that matter here | Mitigation |
|---|---|---|---|---|
| Supabase | Free | $0 | 2 active projects; 500 MB database per project; **project pauses after ~1 week of low activity** (restorable, data kept) | Keep-alive ping every 2–3 days from a Cloudflare Worker cron; tournament weeks generate traffic anyway |
| Cloudflare Pages + Workers | Free | $0 | Workers: 100,000 requests/day, 5 cron triggers per account | Far above needs (keep-alive uses 1 cron) |
| GitHub + Actions | Free | $0 | Free CI minutes | Run Playwright on WebKit only, cache browsers |
| ESPN scoreboard JSON | Public, unofficial | $0 | No SLA or published latency; tennis updates sometimes lag; can change or block without notice | Freshness watchdog (§6.4); admin manual entry; review queue; keep polling gentle |
| Matchstat Tennis API (backup 1) | RapidAPI Free | $0 | 50 requests/day | Stale matches + daily cross-check only |
| tennisapi.dev (backup 2) | Free | $0 | 500 calls/month; personal/evaluation use | Stale matches only |
| Live Tennis API (backup 3) | Free | $0 | 100 requests/day; live data only | Stale matches only |
| Apify (backup 4) | Free | $0 | $5 monthly credit | Last resort, a few cents per use |
| Wikipedia API | Public | $0 | Be polite (User-Agent, low rate); CC BY-SA attribution | Only used once per draw |
| Email (optional) | Free tier of any SMTP provider | $0 | Daily send caps | Only needed for magic links/resets |
| Domain (optional) | — | ~$10–15/yr | — | Use the free `*.pages.dev` address instead |

Expected data size: a season is ~50 events (4 Slams, 13 1000s, ~33 500s) × ≤254 matches + picks for 50 users × ≤26 picks per event. Still only a few MB, nowhere near 500 MB.

---

## 14. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| ESPN changes/blocks the endpoint mid-Slam | Medium | High | Matchstat can stand in as the primary feed for a day or two (50 calls/day ≈ one poll every ~30 min, still well inside 4 h); manual entry screen tuned for speed |
| A free backup API shuts down or cuts its free tier | Medium | Low | Four independent backups behind one adapter interface; check them in the pre-tournament drill |
| ESPN tennis feed lags or freezes (breaks the 4-hour limit) | Medium | High | Freshness watchdog + escalation ladder (§6.4); four free backup sources; daily cross-check |
| Supabase project paused between events | High without action | Medium | Keep-alive Worker; calendar reminder before each event to check the dashboard |
| iOS push flaky (user never added to Home Screen) | Medium | Medium | Onboarding guide; in-app banner + lock countdowns don't depend on push |
| Lock-time errors from missing order-of-play times | Medium | High | Admin override; conservative default (lock at start of day's play for that round); locks never reopen |
| Admin workload with 500s (often 2–4 events in the same week, each needing a draw import) | High | Medium | Wikipedia importer + bulk event creation from the calendar; draws for 28–32 player events take minutes to check; watchdog alerts are per match, so volume stays low |
| Name-matching errors (accents, name order, same surname) | Medium | Medium | `espn_id` stored after first confirmed match; admin queue for anything ambiguous |
| Scoring disputes | Low | Medium | Per-pick breakdown visible (net sets / games / bonus), config shown on a Rules page |
| Holiday period eats Phases 3–4 | Medium | High | Cut list in §12; manual results alone are enough to run AO |

---

## 15. Definition of done for v1 (AO 2027)

- [ ] Admin imports both AO draws in < 30 minutes, including validation
- [ ] Users install on iPhone, join a lobby, and make M1/M2/W1/W2 picks from the full halves
- [ ] Rounds open one at a time, lock 1 minute before the first match, and the database rejects late changes
- [ ] Autopicks fill every missed pick at the lock
- [ ] No pick ever shows a negative score
- [ ] Delay placeholders can be picked and turn into the real player when the match ends
- [ ] Scores match Superbru's rules (all Appendix A examples pass) and normally update within ~10 minutes of a result
- [ ] **No match's points take longer than 4 hours** after it ends: watchdog, backup feed and admin alerts tested in the frozen-feed drill
- [ ] Picks autosave on tap, with offline queueing
- [ ] At each lock, every lobby member sees all members' picks immediately
- [ ] Lobby standings (round / tournament / season) visible to all lobby members at all times; global leaderboard too
- [ ] Lock-reminder and result push notifications arrive on iPhone
- [ ] Every live result can be entered or corrected manually

---

## 16. Decisions and remaining questions

**Confirmed (27 Nov 2026)**

| Topic | Decision |
|---|---|
| Payments | None in the app, ever |
| Picks per round | One player from a match in each section (half) of each draw: 4 at combined events, 2 at single-tour events |
| Final | Pick the player you think will win the men's / women's final |
| Delay picks | Placeholder ("winner of X v Y") or a specific player from the unfinished match (0 if they lose) |
| Rounds and locks | One round at a time; opens when the previous round completes; locks 1 minute before its first match; opens early only when the previous round runs into it |
| Events | Grand Slams, ATP Masters 1000s, WTA 1000s, ATP 500s, WTA 500s |
| Players | Private group, invite links |
| Negative scores | None. Each pick scores at least 0 |
| Missed picks | Autopick: previous pick if they won, otherwise the player who beat them |
| Admins | You only; free backup APIs cover overnight |

**Still open (defaults in use)**

1. **Missed pick in round 1.** There's no previous pick to carry forward. Default: **0 points, and autopicks start from round 2 onward**. Alternative: autopick the top seed playing R1 in that half.
2. **Early opening time in the delay case.** Default: opens when the order of play for that round is published, or 12 hours before its first match if none is out. OK?
3. **Lock per draw.** Default: men's and women's rounds lock separately, each 1 minute before its own first match (they often start on different days). Or should both lock together at the earlier one?
4. **Several 500s in one week.** Default: players play all of them, each with its own leaderboard, all counting toward the season.

Smaller assumptions (easy to change later): a walkover scores as a 6-3 straight-sets win; the same player can be picked in multiple rounds.

---

## 17. Optional later: App Store version

If you decide it's worth $99/yr:
1. Wrap the PWA with **Capacitor** (reuses 100% of the web code) or move the UI to Expo.
2. Build with Expo EAS or GitHub Actions macOS runners, so still no Mac.
3. Distribute via TestFlight to friends; swap Web Push for APNs.
4. Nothing in §3–§9 needs to change: the backend and engine are client-agnostic.

---

## Appendix A — Reference engine (verified)

```ts
// packages/engine/src/index.ts — bracket math + Superbru scoring. Pure functions, no I/O.

export type Half = 'TOP' | 'BOTTOM' | 'FINAL';

/** Bracket size is the next power of two >= draw size (96 -> 128, 56 -> 64). Byes fill the gap. */
export const bracketSize = (drawSize: number): number => 2 ** Math.ceil(Math.log2(drawSize));
export const roundCount = (size: number): number => Math.log2(size);            // 128 -> 7, 64 -> 6
export const matchesInRound = (size: number, r: number): number => size / 2 ** r; // r is 1-based

/** Which half of the draw a match belongs to. The final joins both halves. */
export function halfOf(size: number, r: number, m: number): Half {
  if (r === roundCount(size)) return 'FINAL';
  return m <= matchesInRound(size, r) / 2 ? 'TOP' : 'BOTTOM';
}

/** What feeds each side of match (r, m): draw positions in round 1, earlier matches after that. */
export function feeders(r: number, m: number) {
  if (r === 1) return { A: { position: 2 * m - 1 }, B: { position: 2 * m } };
  return { A: { round: r - 1, match: 2 * m - 1 }, B: { round: r - 1, match: 2 * m } };
}

/** Which match a draw position plays in a given round (for "path to the final" views). */
export const matchForPosition = (position: number, r: number): number => Math.ceil(position / 2 ** r);

export type Side = 'A' | 'B';
export interface SetScore { a: number; b: number }           // games for side A and side B
export type Outcome = 'COMPLETED' | 'RETIRED' | 'DEFAULTED' | 'WALKOVER';
export interface MatchResult {
  winner: Side;
  outcome: Outcome;
  completedSets: SetScore[];   // only finished sets; an unfinished set at retirement is left out
}
export interface ScoringConfig {
  pointsPerNetSet: number;            // Superbru: 3
  pointsPerNetGameInSetWon: number;   // Superbru: 1
  straightSetsBonus: number;          // Superbru: 3
  walkoverPoints: number;             // Superbru: 0 (no sets played, so nothing to score)
  minPickScore: number;               // HalfCourt: 0 (no negative scores)
}
export const HALFCOURT: ScoringConfig = {
  pointsPerNetSet: 3, pointsPerNetGameInSetWon: 1, straightSetsBonus: 3, walkoverPoints: 0, minPickScore: 0,
};

export interface Breakdown { netSets: number; gamePoints: number; bonus: number; total: number }

export function scorePlayer(res: MatchResult, side: Side, cfg: ScoringConfig = HALFCOURT): Breakdown {
  if (res.outcome === 'WALKOVER') {
    const total = res.winner === side ? cfg.walkoverPoints : 0;
    return { netSets: 0, gamePoints: 0, bonus: 0, total };
  }
  const opp: Side = side === 'A' ? 'B' : 'A';
  const mine = (s: SetScore) => (side === 'A' ? s.a : s.b);
  const theirs = (s: SetScore) => (opp === 'A' ? s.a : s.b);

  let won = 0, lost = 0, gamePoints = 0;
  for (const s of res.completedSets) {
    if (mine(s) > theirs(s)) { won++; gamePoints += (mine(s) - theirs(s)) * cfg.pointsPerNetGameInSetWon; }
    else lost++;
  }
  const netSets = (won - lost) * cfg.pointsPerNetSet;
  const bonus = res.winner === side && lost === 0 ? cfg.straightSetsBonus : 0; // match started, no set dropped
  return { netSets, gamePoints, bonus, total: Math.max(cfg.minPickScore, netSets + gamePoints + bonus) };
}
```

Checks that pass against this code: 96 → 128 and 56 → 64 brackets; 7 rounds for 128, 6 for 64; R1 match 32 of 128 is TOP and 33 is BOTTOM; SF1 TOP, SF2 BOTTOM, last round FINAL; position 64 → SF1, position 65 → SF2; 32 pickable R1 players per half in a 96 draw; and every row of the scoring table in §2.6.

---

## Appendix B — Sources used for this plan

- Superbru Wimbledon fantasy scoring table and pick format: superbru.com/wimbledon; Superbru news posts on Wimbledon 2019 and the 2023 draw (bands, net sets/games, walkover discussion)
- 2027 calendars: ATP 2027 calendar release (9 Masters 1000s, 7 in 12-day format); WTA 2027 calendar release (10 WTA 1000s); AO 2027 start date reporting
- Supabase docs: free plan limits, project pausing, default SMTP rate limits
- Cloudflare Workers limits; Expo docs/blog on free vs paid Apple Developer Program and EAS free plan
- iOS Web Push requirements (Apple developer docs and Web Push guides)
- ESPN tennis scoreboard JSON structure (community API documentation)
- ESPN latency: no official figures; community scoreboard-polling guides; Home Assistant TeamTracker's "Known Defects in the ESPN API" wiki (tennis status updates sometimes significantly delayed)
- Apify free plan monthly credit (Apify tennis scraper listings)
- Backup API free tiers: Matchstat Tennis API docs (RapidAPI FREE plan, 50 requests/day, same endpoints as PRO); tennisapi.dev pricing (Free: 500 calls/month, 30-day window, 60-second-delayed live scores, personal/evaluation use); livetennisapi.com (Free: 100 requests/day, live and upcoming only)
