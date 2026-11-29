-- Newer Supabase projects no longer grant table privileges to the API roles automatically.
-- Grant them explicitly. Row Level Security (enabled on every table in 0001) still decides
-- which rows a signed-in user can read or change; tables without user policies stay invisible.
grant usage on schema public to authenticated, service_role;

-- Edge Functions (service_role) run the jobs: full access, RLS bypassed by design.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;

-- Signed-in users: RLS policies limit every row.
grant select, insert, delete on all tables in schema public to authenticated;
grant update on public.tournaments, public.draws, public.players, public.draw_entries, public.matches,
  public.pick_windows, public.lobbies, public.lobby_members, public.picks, public.pick_scores,
  public.push_subscriptions, public.sync_runs, public.review_queue, public.notification_outbox,
  public.backup_usage to authenticated;
-- profiles: only these two columns are user-editable, so nobody can make themselves admin.
revoke update on public.profiles from authenticated;
grant update (display_name, timezone) on public.profiles to authenticated;
