-- Matches that stop early are completed for scoring, for the player who advances:
-- * the set in progress (matches.live_set) is theirs with 6 games, or 2 clear of the retiring
--   player (3-1 -> 6-1, 4-5 -> 7-5); a set at 6-6 or 5-6 (tiebreak) is 7-6;
-- * every set not started is 6-3, until they have won the match (walkovers: 6-3 in every set).
-- Applies to walkovers, retirements and defaults. The match keeps its real score.
create or replace function public.recompute_scores(p_draw uuid default null) returns int language plpgsql security definer set search_path='' as $$
declare p record; s jsonb; sets jsonb; mine int; theirs int; won int; lost int; games numeric; net numeric; bonus numeric; total numeric; cfg jsonb; side text; n int:=0;
  wk text; lk text; w int; l int; need int; have int;
begin
  for p in select picks.*,m.player_a,m.player_b,m.winner,m.status,m.sets,m.live_set,d.best_of,t.scoring_config from public.picks
    join public.matches m on m.id=picks.match_id join public.draws d on d.id=m.draw_id join public.tournaments t on t.id=picks.tournament_id
    where (p_draw is null or picks.draw_id=p_draw) and m.status in ('completed','retired','defaulted','walkover') loop
    cfg:=p.scoring_config;won:=0;lost:=0;games:=0;bonus:=0;net:=0;
    side:=case when p.player_id=p.player_a then 'A' when p.player_id=p.player_b then 'B' else null end;
    sets:=case when p.status='walkover' then '[]'::jsonb else coalesce(p.sets,'[]'::jsonb) end;
    if p.status in ('walkover','retired','defaulted') then
      wk:=case p.winner when 'A' then 'a' else 'b' end; lk:=case p.winner when 'A' then 'b' else 'a' end;
      if p.status<>'walkover' and p.live_set is not null then
        w:=coalesce((p.live_set->>wk)::int,0); l:=coalesce((p.live_set->>lk)::int,0);
        if w>0 or l>0 then
          if l>=6 then w:=7; l:=6; else w:=greatest(6,l+2); end if;
          sets:=sets||jsonb_build_array(jsonb_build_object(wk,w,lk,l));
        end if;
      end if;
      need:=ceil(coalesce(p.best_of,3)/2.0)::int;
      select count(*) into have from jsonb_array_elements(sets) e where (e.value->>wk)::int>(e.value->>lk)::int;
      while have<need loop sets:=sets||jsonb_build_array(jsonb_build_object(wk,6,lk,3)); have:=have+1; end loop;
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

select public.recompute_scores();
