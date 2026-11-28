create function public.publish_draw(p_tournament uuid,p_tour text,p_best_of int,p_entries jsonb,p_first_match timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_draw_id uuid; bracket int; count_players int; item jsonb; pid uuid; a uuid; b uuid; r int; m int; match_count int; match_half text; normal_name text; winner text; mid uuid;
begin
  bracket:=jsonb_array_length(p_entries);
  if bracket not in (2,4,8,16,32,64,128,256) then raise exception 'Invalid bracket size';end if;
  if exists(select 1 from public.draws where tournament_id=p_tournament and tour=p_tour) then raise exception 'A draw already exists for this tournament and tour';end if;
  if not exists(select 1 from public.tournaments where id=p_tournament and (format='COMBINED' or format=case p_tour when 'ATP' then 'ATP_ONLY' else 'WTA_ONLY' end)) then raise exception 'Tour does not match the tournament format';end if;
  select count(*) into count_players from jsonb_array_elements(p_entries) e where upper(e->>'name')<>'BYE';
  insert into public.draws(tournament_id,tour,draw_size,bracket_size,best_of) values(p_tournament,p_tour,count_players,bracket,p_best_of) returning id into v_draw_id;
  for item in select value from jsonb_array_elements(p_entries) loop
    pid:=null;
    if upper(item->>'name')<>'BYE' then
      normal_name:=coalesce(item->>'nameKey',lower(regexp_replace(translate(item->>'name','áàâäãåéèêëíìîïóòôöõúùûüýÿñçšžřčďěňťůąęłńśźż','aaaaaaeeeeiiiiooooouuuuyyncszrcdentuaelnszz'),'[^a-zA-Z0-9 ]','','g')));
      insert into public.players(full_name,name_key,country,tour) values(item->>'name',normal_name,item->>'country',p_tour)
        on conflict(tour,name_key) do update set country=excluded.country returning id into pid;
    end if;
    insert into public.draw_entries(draw_id,position,player_id,seed,entry_type) values(v_draw_id,(item->>'position')::int,pid,(item->>'seed')::int,item->>'entryType');
  end loop;
  for r in 1..log(2,bracket)::int loop
    insert into public.pick_windows(draw_id,round,opens_at,locks_at) values(v_draw_id,r,case when r=1 then now() end,case when r=1 and p_first_match is not null then p_first_match-interval '1 minute' end);
    match_count:=bracket/(2^r)::int;
    for m in 1..match_count loop
      a:=null;b:=null;winner:=null;
      if r=1 then
        select player_id into a from public.draw_entries e where e.draw_id=v_draw_id and position=2*m-1;
        select player_id into b from public.draw_entries e where e.draw_id=v_draw_id and position=2*m;
        if a is null or b is null then winner:=case when a is not null then 'A' when b is not null then 'B' end;end if;
      end if;
      match_half:=case when match_count=1 then 'FINAL' when m<=match_count/2 then 'TOP' else 'BOTTOM' end;
      insert into public.matches(draw_id,round,match_no,half,player_a,player_b,status,winner,scheduled_at)
        values(v_draw_id,r,m,match_half,a,b,case when r=1 and winner is not null then 'bye' when r=1 and p_first_match is not null then 'scheduled' else 'pending' end,winner,case when r=1 then p_first_match end);
    end loop;
  end loop;
  for item in select to_jsonb(mm) from public.matches mm where mm.draw_id=v_draw_id and mm.status='bye' loop
    update public.matches set player_a=case when (item->>'match_no')::int%2=1 then (case item->>'winner' when 'A' then item->>'player_a' else item->>'player_b' end)::uuid else player_a end,
      player_b=case when (item->>'match_no')::int%2=0 then (case item->>'winner' when 'A' then item->>'player_a' else item->>'player_b' end)::uuid else player_b end
      where public.matches.draw_id=v_draw_id and round=2 and match_no=((item->>'match_no')::int+1)/2;
  end loop;
  update public.tournaments set status='open' where id=p_tournament and status='setup';return v_draw_id;
end $$;
revoke all on function public.publish_draw(uuid,text,int,jsonb,timestamptz) from public;
grant execute on function public.publish_draw(uuid,text,int,jsonb,timestamptz) to service_role;
