-- Delay picks: only the "Winner of X v Y" placeholder can be chosen; whoever wins is picked automatically.
create or replace function public.guard_pick() returns trigger language plpgsql set search_path='' as $$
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
    -- Delay picks are "Winner of X v Y" only: the winner is filled in automatically. Backing one specific player is not allowed.
    if new.pending_from_match_id is null or new.pending_from_match_id<>f.id then raise exception 'For an unfinished match, pick its winner'; end if;
    new.player_id:=null;
  end if;
  new.updated_at:=now();return new;
end $$;
