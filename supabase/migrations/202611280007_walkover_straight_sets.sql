-- A walkover now scores as a 6-3 straight-sets win for the player who advances:
-- 6-3 6-3 in best-of-3 draws, 6-3 6-3 6-3 in best-of-5 draws. The withdrawn player scores 0.
-- The match itself keeps no sets; the 6-3 sets are only used for scoring.
create or replace function public.recompute_scores(p_draw uuid default null) returns int language plpgsql security definer set search_path='' as $$
declare p record; s jsonb; sets jsonb; mine int; theirs int; won int; lost int; games numeric; net numeric; bonus numeric; total numeric; cfg jsonb; side text; n int:=0;
begin
  for p in select picks.*,m.player_a,m.player_b,m.winner,m.status,m.sets,d.best_of,t.scoring_config from public.picks
    join public.matches m on m.id=picks.match_id join public.draws d on d.id=m.draw_id join public.tournaments t on t.id=picks.tournament_id
    where (p_draw is null or picks.draw_id=p_draw) and m.status in ('completed','retired','defaulted','walkover') loop
    cfg:=p.scoring_config;won:=0;lost:=0;games:=0;bonus:=0;net:=0;
    side:=case when p.player_id=p.player_a then 'A' when p.player_id=p.player_b then 'B' else null end;
    if p.status='walkover' then
      select coalesce(jsonb_agg(case when p.winner='A' then '{"a":6,"b":3}'::jsonb else '{"a":3,"b":6}'::jsonb end),'[]'::jsonb)
        into sets from generate_series(1,ceil(coalesce(p.best_of,3)/2.0)::int);
    else sets:=coalesce(p.sets,'[]'::jsonb);
    end if;
    if side is null then total:=0;
    else
      for s in select value from jsonb_array_elements(sets) loop
        mine:=(s->>case side when 'A' then 'a' else 'b' end)::int;
        theirs:=(s->>case side when 'A' then 'b' else 'a' end)::int;
        if mine>theirs then won:=won+1;games:=games+(mine-theirs)*(cfg->>'pointsPerNetGameInSetWon')::numeric;
        elsif mine<theirs then lost:=lost+1;end if;
      end loop;
      net:=(won-lost)*(cfg->>'pointsPerNetSet')::numeric;
      if side=p.winner and lost=0 then bonus:=(cfg->>'straightSetsBonus')::numeric;end if;
      total:=greatest((cfg->>'minPickScore')::numeric,net+games+bonus);
    end if;
    insert into public.pick_scores(pick_id,points,breakdown,final) values(p.id,greatest(0,total),jsonb_build_object('netSets',net,'gamePoints',games,'bonus',bonus,'total',greatest(0,total)),true)
      on conflict(pick_id) do update set points=excluded.points,breakdown=excluded.breakdown,final=true,computed_at=now();
    update public.matches set points_posted_at=coalesce(points_posted_at,now()) where id=p.match_id;
    insert into public.notification_outbox(user_id,title,body,dedupe_key) values(p.user_id,'The points are in.',format('Your %s pick earned %s points.',p.pick_code,greatest(0,total)),'result-'||p.id::text) on conflict do nothing;
    n:=n+1;
  end loop;return n;
end $$;

-- Re-score any walkovers already entered.
select public.recompute_scores();
