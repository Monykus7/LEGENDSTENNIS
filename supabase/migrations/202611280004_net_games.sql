-- Leaderboards show Net Games (sum of each pick's gamePoints: net games in sets the picked player won)
-- alongside points for "This round" and "Tournament".
drop function if exists public.public_scores();
create function public.public_scores() returns table(user_id uuid,tournament_id uuid,round int,points numeric,wins bigint,net_games numeric)
language sql stable security definer set search_path='' as $$
  select p.user_id,p.tournament_id,p.round,sum(s.points),
    count(*) filter(where p.player_id=case m.winner when 'A' then m.player_a when 'B' then m.player_b end),
    coalesce(sum((s.breakdown->>'gamePoints')::numeric),0)
  from public.picks p join public.pick_scores s on s.pick_id=p.id join public.matches m on m.id=p.match_id
  where auth.uid() is not null group by p.user_id,p.tournament_id,p.round;
$$;
revoke all on function public.public_scores() from public;
grant execute on function public.public_scores() to authenticated;
