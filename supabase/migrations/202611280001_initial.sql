-- Tennis Legends. Apply through `supabase db push` or the Supabase SQL editor.
create extension if not exists pgcrypto;

create table public.tournaments (
  id uuid primary key default gen_random_uuid(), name text not null check (length(name) between 2 and 80),
  season int not null, level text not null check (level in ('SLAM','1000','500')),
  format text not null check (format in ('COMBINED','ATP_ONLY','WTA_ONLY')),
  starts_on date not null, ends_on date not null, timezone text not null,
  city text not null default '', surface text not null default 'Hard court',
  status text not null default 'setup' check (status in ('setup','open','live','complete')),
  scoring_config jsonb not null default '{"pointsPerNetSet":3,"pointsPerNetGameInSetWon":1,"straightSetsBonus":3,"walkoverPoints":0,"minPickScore":0}',
  rules_config jsonb not null default '{"lockMinutesBeforeFirstMatch":1,"earlyOpenHoursIfNoOrderOfPlay":12}',
  check (ends_on >= starts_on)
);
create table public.draws (
  id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments on delete cascade,
  tour text not null check (tour in ('ATP','WTA')), draw_size int not null check (draw_size between 2 and 256),
  bracket_size int not null check (bracket_size in (2,4,8,16,32,64,128,256)),
  best_of int not null check (best_of in (3,5)), external_ref text,
  unique (tournament_id,tour), check (draw_size <= bracket_size and draw_size > bracket_size / 2)
);
create table public.players (
  id uuid primary key default gen_random_uuid(), full_name text not null, name_key text not null,
  country text, tour text not null check (tour in ('ATP','WTA')), espn_id text,
  unique (tour,name_key), unique (tour,espn_id)
);
create table public.draw_entries (
  draw_id uuid not null references public.draws on delete cascade, position int not null check (position>0),
  player_id uuid references public.players, seed int check (seed>0), entry_type text,
  primary key (draw_id,position), unique (draw_id,player_id)
);
create table public.matches (
  id uuid primary key default gen_random_uuid(), draw_id uuid not null references public.draws on delete cascade,
  round int not null check (round>0), match_no int not null check (match_no>0),
  half text not null check (half in ('TOP','BOTTOM','FINAL')),
  player_a uuid references public.players, player_b uuid references public.players,
  scheduled_at timestamptz, court text, status text not null default 'pending'
    check (status in ('pending','scheduled','live','suspended','completed','retired','defaulted','walkover','bye','cancelled')),
  winner char(1) check (winner in ('A','B')), sets jsonb not null default '[]', live_set jsonb,
  source text not null default 'feed' check (source in ('feed','backup','manual')),
  updated_at timestamptz not null default now(), started_at timestamptz, ended_at timestamptz,
  last_feed_change_at timestamptz, stale_flagged_at timestamptz,
  stale_level int not null default 0, backup_step int not null default 0, stale_snoozed_until timestamptz, points_posted_at timestamptz,
  unique (draw_id,round,match_no), check (player_a is null or player_b is null or player_a<>player_b)
);
create index matches_draw_round on public.matches(draw_id,round);
create index matches_watchdog on public.matches(status,last_feed_change_at);
create table public.pick_windows (
  draw_id uuid not null references public.draws on delete cascade, round int not null check (round>0),
  opens_at timestamptz, opened_early boolean not null default false, order_published_at timestamptz,
  locks_at timestamptz, locks_at_override timestamptz, locked boolean not null default false,
  autopicks_done boolean not null default false, primary key (draw_id,round)
);
create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade, display_name text not null check (length(display_name) between 2 and 50),
  is_admin boolean not null default false, timezone text not null default 'America/New_York'
);
create table public.lobbies (
  id uuid primary key default gen_random_uuid(), name text not null check (length(name) between 3 and 60),
  owner uuid not null references public.profiles, invite_code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
  description text not null default '' check (length(description)<=180), color text not null default 'green',
  scope text not null default 'season' check (scope in ('season','tournament')), tournament_id uuid references public.tournaments
);
create table public.lobby_members (
  lobby_id uuid not null references public.lobbies on delete cascade, user_id uuid not null references public.profiles on delete cascade,
  primary key (lobby_id,user_id)
);
create index lobby_members_user on public.lobby_members(user_id,lobby_id);
create table public.picks (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade,
  tournament_id uuid not null references public.tournaments on delete cascade, draw_id uuid not null references public.draws on delete cascade,
  round int not null, pick_code text not null check (pick_code in ('M1','M2','W1','W2','MF','WF')),
  match_id uuid not null references public.matches, side char(1) not null check (side in ('A','B')),
  player_id uuid references public.players, pending_from_match_id uuid references public.matches,
  is_auto boolean not null default false, updated_at timestamptz not null default now(),
  unique (user_id,draw_id,round,pick_code), check (player_id is not null or pending_from_match_id is not null),
  check (player_id is null or pending_from_match_id is null),
  foreign key (draw_id,round) references public.pick_windows(draw_id,round)
);
create index picks_match on public.picks(match_id);
create index picks_owner on public.picks(user_id,tournament_id,round);
create table public.pick_scores (
  pick_id uuid primary key references public.picks on delete cascade, points numeric not null check (points>=0),
  breakdown jsonb not null, final boolean not null default false, computed_at timestamptz not null default now()
);
create table public.push_subscriptions (
  user_id uuid not null references public.profiles on delete cascade, endpoint text primary key,
  p256dh text not null, auth text not null, prefs jsonb not null default '{"lockReminders":true,"results":true}'
);
create table public.sync_runs (
  id bigint generated always as identity primary key, started_at timestamptz not null default now(),
  finished_at timestamptz, ok boolean, matches_changed int default 0, error text
);
create table public.review_queue (
  id uuid primary key default gen_random_uuid(), match_id uuid references public.matches,
  external_id text unique, reason text not null, payload jsonb not null default '{}',
  created_at timestamptz not null default now(), resolved_at timestamptz
);
create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade,
  title text not null, body text not null, url text not null default '/', dedupe_key text unique not null,
  created_at timestamptz not null default now(), delivered_at timestamptz, attempts int not null default 0, error text
);
create table public.backup_usage (
  provider text not null, day date not null default current_date, calls int not null default 0,
  primary key(provider,day)
);

create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles where user_id=(select auth.uid()) and is_admin);
$$;
create function public.is_member(lobby uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.lobby_members where lobby_id=lobby and user_id=(select auth.uid()));
$$;
create function public.shares_lobby(other_user uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.lobby_members a join public.lobby_members b on a.lobby_id=b.lobby_id where a.user_id=(select auth.uid()) and b.user_id=other_user);
$$;
revoke all on function public.is_admin(),public.is_member(uuid),public.shares_lobby(uuid) from public;
grant execute on function public.is_admin(),public.is_member(uuid),public.shares_lobby(uuid) to authenticated;

do $$ declare t text; begin
  foreach t in array array['tournaments','draws','players','draw_entries','matches','pick_windows','profiles','lobbies','lobby_members','picks','pick_scores','push_subscriptions','sync_runs','review_queue','notification_outbox','backup_usage'] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
  foreach t in array array['tournaments','draws','players','draw_entries','matches','pick_windows'] loop
    execute format('create policy read_authenticated on public.%I for select to authenticated using (true)',t);
    execute format('create policy admin_write on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',t);
  end loop;
end $$;
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
-- Column grants prevent even the owner from promoting themselves to admin.
revoke update on public.profiles from authenticated;
grant update(display_name,timezone) on public.profiles to authenticated;
create policy lobbies_read on public.lobbies for select to authenticated using (public.is_member(id));
create policy membership_read on public.lobby_members for select to authenticated using (public.is_member(lobby_id));
create policy picks_read on public.picks for select to authenticated using (
  user_id=(select auth.uid()) or (public.shares_lobby(user_id) and exists(
    select 1 from public.pick_windows w where w.draw_id=picks.draw_id and w.round=picks.round and (w.locked or now()>=coalesce(w.locks_at_override,w.locks_at))
  ))
);
create policy picks_insert on public.picks for insert to authenticated with check (user_id=(select auth.uid()) and not is_auto);
create policy picks_update on public.picks for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy scores_read on public.pick_scores for select to authenticated using (exists(select 1 from public.picks where id=pick_id));
create policy push_own on public.push_subscriptions for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy sync_admin on public.sync_runs for select to authenticated using(public.is_admin());
create policy review_admin on public.review_queue for all to authenticated using(public.is_admin()) with check(public.is_admin());
-- Outbox and quota records are server-only. They intentionally have no client policies.

create function public.handle_signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.profiles(user_id,display_name) values(new.id,left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'),''),'Tennis fan'),50));
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.handle_signup();

create function public.guard_window() returns trigger language plpgsql set search_path='' as $$
begin
  if old.locked and not new.locked then raise exception 'A locked round can never reopen'; end if;
  if old.locked and (new.locks_at is distinct from old.locks_at or new.locks_at_override is distinct from old.locks_at_override) then raise exception 'A locked deadline cannot be changed'; end if;
  if not old.locked and clock_timestamp()>=coalesce(old.locks_at_override,old.locks_at) then
    new.locked:=true;new.locks_at:=old.locks_at;new.locks_at_override:=old.locks_at_override;
  end if;
  if new.opens_at is not null and coalesce(new.locks_at_override,new.locks_at)<=now() then new.locked:=true; end if;
  return new;
end $$;
create trigger irreversible_lock before update on public.pick_windows for each row execute function public.guard_window();

create function public.guard_pick() returns trigger language plpgsql set search_path='' as $$
declare w public.pick_windows; m public.matches; d public.draws; f public.matches; expected_half text; expected_tour text; actual_player uuid;
begin
  -- Only internal owner/service jobs may resolve placeholders or create autopicks after lock.
  if current_user in ('postgres','service_role','supabase_admin') then return new; end if;
  if tg_op='UPDATE' and (old.user_id<>new.user_id or old.draw_id<>new.draw_id or old.round<>new.round or old.pick_code<>new.pick_code or old.is_auto<>new.is_auto) then raise exception 'Pick identity is immutable'; end if;
  perform pg_advisory_xact_lock(hashtext(new.draw_id::text),new.round);
  select * into w from public.pick_windows where draw_id=new.draw_id and round=new.round;
  if not found or w.opens_at is null or clock_timestamp()<w.opens_at then raise exception 'This round is not open'; end if;
  if w.locked or coalesce(w.locks_at_override,w.locks_at) is null or clock_timestamp()>=coalesce(w.locks_at_override,w.locks_at) then raise exception 'This round is locked or has no confirmed deadline'; end if;
  select * into m from public.matches where id=new.match_id;
  select * into d from public.draws where id=new.draw_id;
  if m.draw_id<>new.draw_id or m.round<>new.round or d.tournament_id<>new.tournament_id then raise exception 'Pick does not match this draw and round'; end if;
  expected_tour:=case when left(new.pick_code,1)='M' then 'ATP' else 'WTA' end;
  expected_half:=case right(new.pick_code,1) when 'F' then 'FINAL' when '1' then 'TOP' else 'BOTTOM' end;
  if d.tour<>expected_tour or m.half<>expected_half or (right(new.pick_code,1)='F')<>(new.round=log(2,d.bracket_size)::int) then raise exception 'Pick code must match the tour, half, and final'; end if;
  if m.status in ('bye','cancelled') then raise exception 'Byes and cancelled matches are not pickable'; end if;
  actual_player:=case new.side when 'A' then m.player_a else m.player_b end;
  if new.player_id is not null and new.player_id=actual_player then
    new.pending_from_match_id:=null;
  else
    select * into f from public.matches where draw_id=d.id and round=new.round-1 and match_no=m.match_no*2-case new.side when 'A' then 1 else 0 end;
    if not found or not w.opened_early or actual_player is not null or f.status in ('completed','retired','defaulted','walkover','bye','cancelled') then raise exception 'No unfinished feeder for this pick'; end if;
    if new.pending_from_match_id is not null then
      if new.pending_from_match_id<>f.id then raise exception 'Incorrect feeder match'; end if;
    elsif new.player_id is null or (new.player_id is distinct from f.player_a and new.player_id is distinct from f.player_b) then raise exception 'Conditional player must be playing in the unfinished feeder'; end if;
  end if;
  new.updated_at:=now();return new;
end $$;
create trigger enforce_pick before insert or update on public.picks for each row execute function public.guard_pick();

create function public.create_lobby(lobby_name text,lobby_description text default '') returns uuid language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.lobbies(name,owner,description) values(trim(lobby_name),auth.uid(),trim(lobby_description)) returning id into new_id;
  insert into public.lobby_members values(new_id,auth.uid());return new_id;
end $$;
create function public.join_lobby(code text) returns uuid language plpgsql security definer set search_path='' as $$
declare lobby uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select id into lobby from public.lobbies where invite_code=upper(trim(code));
  if lobby is null then raise exception 'Invite code not found'; end if;
  insert into public.lobby_members values(lobby,auth.uid()) on conflict do nothing;return lobby;
end $$;
revoke all on function public.create_lobby(text,text),public.join_lobby(text) from public;
grant execute on function public.create_lobby(text,text),public.join_lobby(text) to authenticated;

-- Public aggregates never expose an unlocked player choice. Lobby membership is checked on the client-facing aggregate RPC.
create function public.public_scores() returns table(user_id uuid,tournament_id uuid,round int,points numeric,wins bigint)
language sql stable security definer set search_path='' as $$
  select p.user_id,p.tournament_id,p.round,sum(s.points),count(*) filter(where p.player_id=case m.winner when 'A' then m.player_a when 'B' then m.player_b end)
  from public.picks p join public.pick_scores s on s.pick_id=p.id join public.matches m on m.id=p.match_id
  where auth.uid() is not null group by p.user_id,p.tournament_id,p.round;
$$;
revoke all on function public.public_scores() from public;
grant execute on function public.public_scores() to authenticated;

-- Realtime uses the same RLS policies as ordinary reads.
alter publication supabase_realtime add table public.matches,public.pick_windows,public.picks,public.pick_scores,public.lobby_members;
