-- Server operations are transactional RPCs. Only service_role may invoke result/scoring/import jobs.
create function public.apply_result(p_id uuid,p_status text,p_winner text,p_sets jsonb,p_source text default 'feed',p_live_set jsonb default null,p_scheduled timestamptz default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare m public.matches; parent_id uuid; advancing uuid; terminal boolean;
begin
  select * into m from public.matches where id=p_id for update;
  if not found then raise exception 'Unknown match'; end if;
  if m.source='manual' and p_source<>'manual' then return false; end if;
  terminal:=p_status in ('completed','retired','defaulted','walkover','bye');
  if terminal and p_winner not in ('A','B') then raise exception 'A terminal result needs a winner'; end if;
  if terminal and (m.player_a is null or m.player_b is null) and p_status<>'bye' then raise exception 'Both players must be known'; end if;
  if m.status=p_status and m.winner is not distinct from p_winner and m.sets=p_sets and m.live_set is not distinct from p_live_set and (p_scheduled is null or m.scheduled_at=p_scheduled) and m.source=p_source then return false; end if;
  update public.matches set status=p_status,winner=p_winner,sets=p_sets,live_set=p_live_set,source=p_source,
    scheduled_at=coalesce(p_scheduled,scheduled_at),updated_at=now(),last_feed_change_at=now(),
    started_at=case when p_status in ('live','completed','retired','defaulted') then coalesce(started_at,now()) else started_at end,
    ended_at=case when terminal then coalesce(ended_at,now()) else null end,
    stale_level=0,backup_step=0,stale_flagged_at=null where id=p_id;
  if terminal then
    advancing:=case p_winner when 'A' then m.player_a else m.player_b end;
    select id into parent_id from public.matches where draw_id=m.draw_id and round=m.round+1 and match_no=(m.match_no+1)/2;
    -- Never silently overwrite a downstream match that has already started after a winner correction.
    if parent_id is not null and exists(select 1 from public.matches where id=parent_id and status in ('live','completed','retired','defaulted','walkover') and (case when m.match_no%2=1 then player_a else player_b end) is distinct from advancing) then
      raise exception 'Downstream match has started; review the bracket before correcting its feeder winner';
    end if;
    update public.matches set player_a=case when m.match_no%2=1 then advancing else player_a end,
      player_b=case when m.match_no%2=0 then advancing else player_b end where id=parent_id;
    update public.picks set player_id=advancing,pending_from_match_id=null where pending_from_match_id=p_id;
  end if;
  return true;
end $$;

create function public.recompute_scores(p_draw uuid default null) returns int language plpgsql security definer set search_path='' as $$
declare p record; s jsonb; mine int; theirs int; won int; lost int; games numeric; net numeric; bonus numeric; total numeric; cfg jsonb; side text; n int:=0;
begin
  for p in select picks.*,m.player_a,m.player_b,m.winner,m.status,m.sets,t.scoring_config from public.picks
    join public.matches m on m.id=picks.match_id join public.tournaments t on t.id=picks.tournament_id
    where (p_draw is null or picks.draw_id=p_draw) and m.status in ('completed','retired','defaulted','walkover') loop
    cfg:=p.scoring_config;won:=0;lost:=0;games:=0;bonus:=0;net:=0;
    side:=case when p.player_id=p.player_a then 'A' when p.player_id=p.player_b then 'B' else null end;
    if side is null then total:=0;
    elsif p.status='walkover' then total:=case when side=p.winner then (cfg->>'walkoverPoints')::numeric else 0 end;
    else
      for s in select value from jsonb_array_elements(p.sets) loop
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

create function public.fill_autopicks(p_draw uuid,p_round int) returns void language plpgsql security definer set search_path='' as $$
declare d public.draws; u record; code text; prev public.picks; m public.matches; parent public.matches; pid uuid; feeder uuid; codes text[]; window_row public.pick_windows;
begin
  select * into window_row from public.pick_windows where draw_id=p_draw and round=p_round for update;
  if not found or not window_row.locked or window_row.autopicks_done then return;end if;
  select * into d from public.draws where id=p_draw;
  codes:=case when p_round=log(2,d.bracket_size)::int then array[case d.tour when 'ATP' then 'MF' else 'WF' end]
    when d.tour='ATP' then array['M1','M2'] else array['W1','W2'] end;
  if p_round>1 then
    for u in select user_id from public.profiles loop
      foreach code in array codes loop
        if exists(select 1 from public.picks where user_id=u.user_id and draw_id=p_draw and round=p_round and pick_code=code) then continue;end if;
        -- Final: surviving previous pick first, then higher SF points, then M1/W1. If neither survived use first pick's conqueror.
        select p.* into prev from public.picks p join public.matches pm on pm.id=p.match_id left join public.pick_scores ps on ps.pick_id=p.id
          where p.user_id=u.user_id and p.draw_id=p_draw and p.round=p_round-1 and (p.pick_code=code or right(code,1)='F')
          order by case when right(code,1)='F' and p.player_id=case pm.winner when 'A' then pm.player_a else pm.player_b end then 0 else 1 end,
            case when right(code,1)='F' and p.player_id=case pm.winner when 'A' then pm.player_a else pm.player_b end then coalesce(ps.points,0) else 0 end desc,p.pick_code limit 1;
        if not found then continue;end if;
        select * into m from public.matches where id=prev.match_id;
        select * into parent from public.matches where draw_id=p_draw and round=p_round and match_no=(m.match_no+1)/2;
        if not found then continue;end if;
        if m.status in ('completed','retired','defaulted','walkover','bye') then pid:=case m.winner when 'A' then m.player_a else m.player_b end;feeder:=null;
        else pid:=null;feeder:=m.id;end if;
        if pid is null and feeder is null then continue;end if;
        insert into public.picks(user_id,tournament_id,draw_id,round,pick_code,match_id,side,player_id,pending_from_match_id,is_auto)
          values(u.user_id,d.tournament_id,p_draw,p_round,code,parent.id,case when m.match_no%2=1 then 'A' else 'B' end,pid,feeder,true) on conflict do nothing;
      end loop;
    end loop;
  end if;
  update public.pick_windows set autopicks_done=true where draw_id=p_draw and round=p_round;
end $$;

create function public.maintain_windows() returns void language plpgsql security definer set search_path='' as $$
declare w record; earliest timestamptz; previous_done boolean; actual_lock timestamptz; should_open timestamptz; missing int;
begin
  perform pg_advisory_xact_lock(78235498);
  for w in select pw.*,d.bracket_size,d.tour,t.status tournament_status from public.pick_windows pw join public.draws d on d.id=pw.draw_id join public.tournaments t on t.id=d.tournament_id where t.status in ('open','live') order by pw.draw_id,pw.round loop
    perform pg_advisory_xact_lock(hashtext(w.draw_id::text),w.round);
    if not w.locked then
      select min(scheduled_at) into earliest from public.matches where draw_id=w.draw_id and round=w.round and status not in ('bye','cancelled');
      earliest:=coalesce(earliest,w.locks_at_override+interval '1 minute');
      if earliest is not null then update public.pick_windows set locks_at=earliest-interval '1 minute' where draw_id=w.draw_id and round=w.round and not locked;end if;
      select not exists(select 1 from public.matches where draw_id=w.draw_id and round=w.round-1 and status not in ('completed','retired','defaulted','walkover','bye')) into previous_done;
      if w.opens_at is null then
        should_open:=case when w.round=1 or previous_done then now() when earliest is not null then coalesce(w.order_published_at,earliest-interval '12 hours') else null end;
        if should_open is not null and should_open<=now() then
          update public.pick_windows set opens_at=should_open,opened_early=(w.round>1 and not previous_done) where draw_id=w.draw_id and round=w.round;
          insert into public.notification_outbox(user_id,title,body,dedupe_key) select user_id,'Your next round is open.',format('%s round %s is ready for your picks.',w.tour,w.round),'open-'||w.draw_id::text||'-'||w.round||'-'||user_id::text from public.profiles on conflict do nothing;
        end if;
      end if;
      actual_lock:=coalesce(w.locks_at_override,earliest-interval '1 minute',w.locks_at);
      if actual_lock<=now() then update public.pick_windows set locked=true where draw_id=w.draw_id and round=w.round;
      elsif actual_lock<=now()+interval '2 hours' then
        insert into public.notification_outbox(user_id,title,body,dedupe_key)
        select pr.user_id,'Your lineup needs you.',format('%s round %s picks lock soon.',w.tour,w.round),
          'reminder-'||w.draw_id::text||'-'||w.round||'-'||case when actual_lock<=now()+interval '15 minutes' then '15m' else '2h' end||'-'||pr.user_id::text
        from public.profiles pr where (select count(*) from public.picks p where p.user_id=pr.user_id and p.draw_id=w.draw_id and p.round=w.round)<case when w.round=log(2,w.bracket_size)::int then 1 else 2 end on conflict do nothing;
      end if;
    end if;
    perform public.fill_autopicks(w.draw_id,w.round);
  end loop;
end $$;
create function public.admin_lock_round(p_draw uuid,p_round int) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required';end if;
  perform pg_advisory_xact_lock(hashtext(p_draw::text),p_round);
  update public.pick_windows set locked=true where draw_id=p_draw and round=p_round;
  perform public.fill_autopicks(p_draw,p_round);
end $$;
create function public.reserve_backup(p_provider text,p_daily_limit int,p_monthly_limit int default null) returns boolean language plpgsql security definer set search_path='' as $$
declare n int;month_calls int;
begin
  perform pg_advisory_xact_lock(hashtext(p_provider));
  select coalesce(sum(calls),0) into month_calls from public.backup_usage where provider=p_provider and day>=date_trunc('month',current_date)::date;
  if p_monthly_limit is not null and month_calls>=p_monthly_limit then return false;end if;
  insert into public.backup_usage(provider,day,calls) values(p_provider,current_date,1) on conflict(provider,day) do update set calls=public.backup_usage.calls+1 where public.backup_usage.calls<p_daily_limit returning calls into n;
  return n is not null;
end $$;

revoke all on function public.apply_result(uuid,text,text,jsonb,text,jsonb,timestamptz),public.recompute_scores(uuid),public.fill_autopicks(uuid,int),public.maintain_windows(),public.admin_lock_round(uuid,int),public.reserve_backup(text,int,int) from public;
grant execute on function public.apply_result(uuid,text,text,jsonb,text,jsonb,timestamptz),public.recompute_scores(uuid),public.fill_autopicks(uuid,int),public.maintain_windows(),public.reserve_backup(text,int,int) to service_role;
grant execute on function public.admin_lock_round(uuid,int) to authenticated;
