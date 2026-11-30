import { useSyncExternalStore } from 'react';
import { get, set, del } from 'idb-keyval';
import { supabase } from './supabase';
import { createDemo, DEMO_NOW, type GameData, type Profile, type Lobby } from './demo';
import { advance, autopick, currentRound, generateBracket, halfForCode, isFinished, LEGENDS, normalizeName, pickCodes, resolvePendingPicks, roundName, scorePick, tourForCode, windowState, type Candidate, type Draw, type DrawEntry, type Match, type Pick, type PickCode, type Tournament } from '../../../../packages/engine/src';

export type Page = 'overview'|'picks'|'draw'|'live'|'lobbies'|'leaderboard'|'settings'|'admin';
export type SaveState = 'saved'|'saving'|'queued'|'failed';
interface State { data: GameData; demo: boolean; profile: Profile | null; page: Page; tournamentId: string; round: number; lobbyId: string; loading: boolean; error: string; online: boolean; saveStates: Record<string, SaveState>; toast: string; epoch: number; notifications: boolean }
const EMPTY: GameData = { tournaments:[], draws:[], players:[], matches:[], windows:[], picks:[], lobbies:[], memberships:[], profiles:[] };
const STORAGE = 'tennis-legends-demo-v1';
function restored(): Partial<State> {
  try { return JSON.parse(localStorage.getItem(STORAGE) ?? '{}'); } catch { return {}; }
}
const initial = !supabase ? restored() : {};
let state: State = { data:createDemo(), demo:!supabase, profile:!supabase ? createDemo().profiles[0] : null, page:'overview', tournamentId:'ao-2027', round:3, lobbyId:'legends-lounge', loading:!!supabase, error:'', online:navigator.onLine, saveStates:{}, toast:'', epoch:Date.now(), notifications:false, ...initial };
const listeners = new Set<()=>void>();
const emit = (patch: Partial<State>, persist = true) => {
  state = { ...state, ...patch }; listeners.forEach(l=>l());
  if (state.demo && persist) {
    try { localStorage.setItem(STORAGE, JSON.stringify({ data:state.data, profile:state.profile, tournamentId:state.tournamentId, round:state.round, lobbyId:state.lobbyId, epoch:state.epoch, saveStates:state.saveStates, notifications:state.notifications })); } catch { /* A full/private storage must not discard the in-memory session. */ }
  }
};
export const useGame = () => useSyncExternalStore(listener=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; },()=>state);
export const gameNow = () => state.demo ? DEMO_NOW + Date.now() - state.epoch : Date.now();
export const getState = () => state;
export function notify(message: string) { emit({ toast:message }, false); window.setTimeout(()=>{ if (state.toast === message) emit({ toast:'' },false); },4500); }
// The round shown by default follows the tournament's current round until the user picks a round tab.
let roundPinned=false;
export const navigate = (page: Page) => {
  // Opening My picks always starts on the round currently being played.
  if(page==='picks'){roundPinned=false;emit({ page, round:currentRoundFor(state.tournamentId) },false);}
  else emit({ page },false);
  window.scrollTo({top:0,behavior:'smooth'});
};
export function currentRoundFor(id: string, data=state.data){const draws=data.draws.filter(d=>d.tournamentId===id);return currentRound(draws,data.windows,data.matches,gameNow());}
export function roundLabel(id: string, round: number, data=state.data){const draw=data.draws.find(d=>d.tournamentId===id);return draw?roundName(draw.bracketSize,round):`Round ${round}`;}
export function selectTournament(id: string) {
  roundPinned=false;
  emit({ tournamentId:id, round:currentRoundFor(id) });
}
export const selectRound = (round: number) => { roundPinned=true; emit({ round }); };
/** Go back to following the current round (used by the home screen). */
export const followCurrentRound = () => { roundPinned=false; emit({ round:currentRoundFor(state.tournamentId) }); };
export const selectLobby = (lobbyId: string) => emit({ lobbyId });
export function exploreDemo() { const data=createDemo(); emit({ demo:true,data,profile:data.profiles[0],loading:false,error:'',epoch:Date.now(),tournamentId:'ao-2027',round:3,lobbyId:'legends-lounge',saveStates:{} }); }
const pickPayload = (p: Pick) => ({ id:p.id,user_id:p.userId,tournament_id:p.tournamentId,draw_id:p.drawId,round:p.round,pick_code:p.code,match_id:p.matchId,side:p.side,player_id:p.playerId,pending_from_match_id:p.pendingFromMatchId??null,is_auto:false,updated_at:p.updatedAt });
const queueKey = (userId: string) => `tennis-legends-pick-queue-${userId}`;
let flushing = false;
export async function savePick(code: PickCode, candidate: Candidate) {
  if (!state.profile) return;
  const { data } = state;
  const win = data.windows.find(w=>w.drawId===candidate.match.drawId && w.round===candidate.match.round);
  if (!win || !['open','open-early'].includes(windowState(win,data.matches,gameNow()))) { notify('This round is closed. Your pick was not changed.'); return; }
  const existing = data.picks.find(p=>p.userId===state.profile!.userId && p.drawId===candidate.match.drawId && p.round===candidate.match.round && p.code===code);
  const pick: Pick = { id:existing?.id??crypto.randomUUID(),userId:state.profile.userId,tournamentId:state.tournamentId,drawId:candidate.match.drawId,round:candidate.match.round,code,matchId:candidate.match.id,side:candidate.side,playerId:candidate.player?.id??null,pendingFromMatchId:candidate.pendingFrom?.id??null,isAuto:false,updatedAt:new Date(gameNow()).toISOString() };
  const key = `${pick.drawId}-${pick.round}-${code}`;
  const next = [...data.picks.filter(p=>p.id!==pick.id),pick];
  if (state.demo) { emit({data:{...data,picks:next},saveStates:{...state.saveStates,[key]:'saved'}}); notify(`${candidate.player?.name??'Winner placeholder'} saved`); return; }
  // Persist the network queue before displaying an optimistic selection.
  const queue: Pick[] = await get(queueKey(pick.userId)) ?? [];
  await set(queueKey(pick.userId),[...queue.filter(p=>!(p.drawId===pick.drawId&&p.round===pick.round&&p.code===code)),pick]);
  emit({data:{...state.data,picks:next},saveStates:{...state.saveStates,[key]:state.online?'saving':'queued'}},false);
  await flushQueue();
}
export async function flushQueue() {
  if (!supabase || state.demo || !state.profile || !navigator.onLine || flushing) return;
  flushing=true;
  const userId=state.profile.userId;
  try {
    let queue: Pick[] = await get(queueKey(userId)) ?? [];
    while (queue.length) {
      const p=queue[0];
      if (state.profile?.userId !== userId || state.demo) break;
      const key=`${p.drawId}-${p.round}-${p.code}`;
      const { error } = await supabase.from('picks').upsert(pickPayload(p),{onConflict:'user_id,draw_id,round,pick_code'});
      if (error) {
        const transient = !navigator.onLine || /fetch|network|timeout/i.test(error.message);
        emit({saveStates:{...state.saveStates,[key]:transient?'queued':'failed'}},false);
        if (transient) break;
        notify(`Pick not saved: ${error.message}`);
      } else emit({saveStates:{...state.saveStates,[key]:'saved'}},false);
      // Reload before removal: a newer tap must never be removed by an older response.
      queue = await get(queueKey(userId)) ?? [];
      queue=queue.filter(x=>!(x.id===p.id&&x.updatedAt===p.updatedAt));
      await set(queueKey(userId),queue);
    }
  } finally { flushing=false; }
}
const mapPick = (p:any):Pick=>({id:p.id,userId:p.user_id,tournamentId:p.tournament_id,drawId:p.draw_id,round:p.round,code:p.pick_code,matchId:p.match_id,side:p.side,playerId:p.player_id,pendingFromMatchId:p.pending_from_match_id,isAuto:p.is_auto,updatedAt:p.updated_at});
let lastRemoteLoad=0;
export async function loadRemote() {
  if (!supabase || state.demo) return;
  lastRemoteLoad=Date.now();
  const tables=['tournaments','draws','players','matches','pick_windows','picks','lobbies','lobby_members','profiles'];
  const results=await Promise.all(tables.map(table=>supabase!.from(table).select('*')));
  const failed=results.find(r=>r.error);
  if(failed?.error){emit({loading:false,error:failed.error.message},false);return;}
  const [ts,ds,ps,ms,ws,picks,ls,members,profiles]=results.map(r=>r.data??[]);
  const publicResult=await supabase.rpc('public_scores');
  if(publicResult.error){emit({loading:false,error:publicResult.error.message},false);return;}
  const data:GameData={
    tournaments:ts.map((t:any)=>({id:t.id,name:t.name,season:t.season,level:t.level,format:t.format,startsOn:t.starts_on,endsOn:t.ends_on,timezone:t.timezone,status:t.status,city:t.city??'',surface:t.surface??'Hard court',scoringConfig:t.scoring_config})),
    draws:ds.map((d:any)=>({id:d.id,tournamentId:d.tournament_id,tour:d.tour,drawSize:d.draw_size,bracketSize:d.bracket_size,bestOf:d.best_of})),
    players:ps.map((p:any)=>({id:p.id,name:p.full_name,country:p.country??'',tour:p.tour,espnId:p.espn_id})),
    matches:ms.map((m:any)=>({id:m.id,drawId:m.draw_id,round:m.round,matchNo:m.match_no,half:m.half,playerA:m.player_a,playerB:m.player_b,scheduledAt:m.scheduled_at,status:m.status,winner:m.winner??undefined,sets:m.sets??[],liveSet:m.live_set,source:m.source,updatedAt:m.updated_at,court:m.court})),
    windows:ws.map((w:any)=>({drawId:w.draw_id,round:w.round,opensAt:w.opens_at,locksAt:w.locks_at,locksAtOverride:w.locks_at_override,openedEarly:w.opened_early,locked:w.locked,orderPublishedAt:w.order_published_at??undefined})),
    picks:picks.map(mapPick),lobbies:ls.map((l:any)=>({id:l.id,name:l.name,owner:l.owner,inviteCode:l.invite_code,description:l.description??'',color:l.color??'green'})),
    memberships:members.map((m:any)=>({lobbyId:m.lobby_id,userId:m.user_id})),profiles:profiles.map((p:any)=>({userId:p.user_id,displayName:p.display_name,isAdmin:p.is_admin,timezone:p.timezone})),
    publicScores:(publicResult.data??[]).map((s:any)=>({userId:s.user_id,tournamentId:s.tournament_id,round:s.round,points:Number(s.points),wins:Number(s.wins),netGames:Number(s.net_games??0)})),
  };
  // Overlay only unsent picks; the queue is isolated to the signed-in account.
  const queued:Pick[]=state.profile?await get(queueKey(state.profile.userId))??[]:[];
  for(const p of queued)data.picks=[...data.picks.filter(x=>!(x.userId===p.userId&&x.drawId===p.drawId&&x.round===p.round&&x.code===p.code)),p];
  const nextTournament=data.tournaments.some(t=>t.id===state.tournamentId)?state.tournamentId:data.tournaments[0]?.id??'';
  if(nextTournament!==state.tournamentId)roundPinned=false;
  emit({data,loading:false,error:'',round:roundPinned?state.round:currentRoundFor(nextTournament,data),tournamentId:nextTournament,lobbyId:data.lobbies.some(l=>l.id===state.lobbyId)?state.lobbyId:data.lobbies[0]?.id??'',profile:data.profiles.find(p=>p.userId===state.profile?.userId)??state.profile},false);
}
export async function authenticate(email:string,password:string,name?:string) {
  if(!supabase)throw new Error('Add Supabase credentials to .env.local first.');
  const result=name?await supabase.auth.signUp({email,password,options:{data:{display_name:name}}}):await supabase.auth.signInWithPassword({email,password});
  if(result.error)throw result.error;
  if(name&&!result.data.session)notify('Check your email to confirm your account, then sign in.');
}
export async function signOut(){ if(supabase&&!state.demo)await supabase.auth.signOut();emit({profile:null,data:EMPTY,loading:false,demo:false},false); }
export async function updateProfile(displayName:string,timezone:string){
  if(!state.profile)return;
  if(supabase&&!state.demo){const{error}=await supabase.from('profiles').update({display_name:displayName,timezone}).eq('user_id',state.profile.userId);if(error)throw error;}
  const profile={...state.profile,displayName,timezone};emit({profile,data:{...state.data,profiles:state.data.profiles.map(p=>p.userId===profile.userId?profile:p)}});notify('Profile updated');
}
export async function createLobby(name:string,description:string){
  if(!state.profile)return;
  const lobby:Lobby={id:crypto.randomUUID(),name,description,owner:state.profile.userId,inviteCode:crypto.randomUUID().slice(0,8).toUpperCase(),color:'green'};
  if(supabase&&!state.demo){const{data,error}=await supabase.rpc('create_lobby',{lobby_name:name,lobby_description:description});if(error)throw error;await loadRemote();emit({lobbyId:data},false);}
  else emit({data:{...state.data,lobbies:[...state.data.lobbies,lobby],memberships:[...state.data.memberships,{lobbyId:lobby.id,userId:state.profile.userId}]},lobbyId:lobby.id});
  notify('Your lobby is ready. Invite your friends!');
}
export async function joinLobby(code:string){
  if(!state.profile)return;
  if(supabase&&!state.demo){const{data,error}=await supabase.rpc('join_lobby',{code:code.trim().toUpperCase()});if(error)throw error;await loadRemote();emit({lobbyId:data},false);}
  else {const lobby=state.data.lobbies.find(l=>l.inviteCode===code.trim().toUpperCase());if(!lobby)throw new Error('Invite code not found. In demo mode, try BASELINE.');if(!state.data.memberships.some(m=>m.lobbyId===lobby.id&&m.userId===state.profile!.userId))emit({data:{...state.data,memberships:[...state.data.memberships,{lobbyId:lobby.id,userId:state.profile.userId}]}});emit({lobbyId:lobby.id});}
  notify('You’re in. Welcome to the lobby!');
}
export function standings(scope:'round'|'tournament'|'season',lobbyId?:string,forTournament?:string){
  const {data,round}=state;const tournamentId=forTournament??state.tournamentId;
  const ids=lobbyId?data.memberships.filter(m=>m.lobbyId===lobbyId).map(m=>m.userId):data.profiles.map(p=>p.userId);
  const rows=data.profiles.filter(p=>ids.includes(p.userId)).map(profile=>{
    const picks=data.picks.filter(p=>p.userId===profile.userId&&(scope==='season'||p.tournamentId===tournamentId)&&(scope!=='round'||p.round===round));
    const aggregates=data.publicScores?.filter(s=>s.userId===profile.userId&&(scope==='season'||s.tournamentId===tournamentId)&&(scope!=='round'||s.round===round));
    const points=aggregates?aggregates.reduce((n,s)=>n+s.points,0):picks.reduce((sum,p)=>sum+(scorePick(p,data.matches,data.tournaments.find(t=>t.id===p.tournamentId)?.scoringConfig,data.draws)?.total??0),0);
    const wins=aggregates?aggregates.reduce((n,s)=>n+s.wins,0):picks.filter(p=>{const m=data.matches.find(m=>m.id===p.matchId);return m?.winner&&(m.winner==='A'?m.playerA:m.playerB)===p.playerId;}).length;
    const netGames=aggregates?aggregates.reduce((n,s)=>n+(s.netGames??0),0):picks.reduce((sum,p)=>sum+(scorePick(p,data.matches,data.tournaments.find(t=>t.id===p.tournamentId)?.scoringConfig,data.draws)?.gamePoints??0),0);
    const recent=aggregates?aggregates.filter(s=>s.round===Math.max(0,...aggregates.map(s=>s.round))).reduce((n,s)=>n+s.points,0):picks.filter(p=>p.round===Math.max(0,...picks.map(p=>p.round))).reduce((s,p)=>s+(scorePick(p,data.matches,undefined,data.draws)?.total??0),0);
    return{...profile,points,wins,netGames,recent,rank:0};
  }).sort((a,b)=>b.points-a.points||b.wins-a.wins||b.recent-a.recent);
  rows.forEach((r,i)=>{r.rank=i&&r.points===rows[i-1].points&&r.wins===rows[i-1].wins&&r.recent===rows[i-1].recent?rows[i-1].rank:i+1;});return rows;
}
/** Top 3 (ties included) for every finished tournament, newest first, for a lobby or globally. */
export function pastWinners(lobbyId?:string){
  const {data}=state;
  const ids=lobbyId?data.memberships.filter(m=>m.lobbyId===lobbyId).map(m=>m.userId):data.profiles.map(p=>p.userId);
  const nameOf=(id:string)=>data.profiles.find(p=>p.userId===id)?.displayName??'Former member';
  const rank=(rows:{userId:string;points:number;netGames:number}[])=>{const sorted=[...rows].sort((a,b)=>b.points-a.points||b.netGames-a.netGames);const out:{userId:string;displayName:string;points:number;netGames:number;rank:number}[]=[];sorted.forEach((r,i)=>out.push({...r,displayName:nameOf(r.userId),rank:i&&r.points===sorted[i-1].points&&r.netGames===sorted[i-1].netGames?out[i-1].rank:i+1}));return out.filter(r=>r.rank<=3);};
  const live=data.tournaments.filter(t=>t.status==='complete').map(t=>({tournamentId:t.id,name:t.name,level:t.level,season:t.season,endsOn:t.endsOn,city:t.city,sample:false,podium:standings('tournament',lobbyId,t.id).filter(r=>r.rank<=3).map(r=>({userId:r.userId,displayName:r.displayName,points:r.points,netGames:r.netGames,rank:r.rank}))}));
  const stored=(data.pastResults??[]).filter(p=>!live.some(l=>l.tournamentId===p.tournamentId)).map(p=>({tournamentId:p.tournamentId,name:p.name,level:p.level,season:p.season,endsOn:p.endsOn,city:p.city,sample:!!p.sample,podium:rank(p.results.filter(r=>ids.includes(r.userId)))}));
  return [...live,...stored].filter(e=>e.podium.length).sort((a,b)=>b.endsOn.localeCompare(a.endsOn));
}
export async function updateMatch(match:Match){
  if(!state.profile?.isAdmin)throw new Error('Admin access required.');
  if(supabase&&!state.demo){const{error}=await supabase.functions.invoke('admin-action',{body:{action:'result',match:{id:match.id,sets:match.sets,winner:match.winner,status:match.status,liveSet:match.liveSet??null}}});if(error)throw error;await loadRemote();}
  else {let matches=advance(match,state.data.matches.map(m=>m.id===match.id?{...match,source:'manual' as const,updatedAt:new Date(gameNow()).toISOString()}:m));emit({data:{...state.data,matches,picks:resolvePendingPicks(state.data.picks,matches)}});}
  notify('Result saved. Points have been recalculated.');
}
export async function lockRound(drawId:string,round:number){
  if(!state.profile?.isAdmin)throw new Error('Admin access required.');
  if(supabase&&!state.demo){const{error}=await supabase.rpc('admin_lock_round',{p_draw:drawId,p_round:round});if(error)throw error;await loadRemote();}
  else {
    const draw=state.data.draws.find(d=>d.id===drawId)!;const tournament=state.data.tournaments.find(t=>t.id===draw.tournamentId)!;
    let picks=[...state.data.picks];const codes=pickCodes(tournament.format,round===Math.log2(draw.bracketSize)).filter(c=>tourForCode(c)===draw.tour);
    for(const profile of state.data.profiles)for(const code of codes){if(picks.some(p=>p.userId===profile.userId&&p.drawId===drawId&&p.round===round&&p.code===code))continue;const prior=picks.filter(p=>p.userId===profile.userId&&p.drawId===drawId&&p.round===round-1);const auto=autopick(prior,code,state.data.matches.filter(m=>m.drawId===drawId&&m.round===round),state.data.matches,tournament.scoringConfig);if(auto)picks.push({...prior[0],...auto,id:crypto.randomUUID(),updatedAt:new Date(gameNow()).toISOString()} as Pick);}
    emit({data:{...state.data,picks,windows:state.data.windows.map(w=>w.drawId===drawId&&w.round===round?{...w,locked:true}:w)}});
  }notify('Round locked. Picks revealed and autopicks applied.');
}
export async function addTournament(tournament:Tournament){
  if(supabase&&!state.demo){const{error}=await supabase.from('tournaments').insert({id:tournament.id,name:tournament.name,season:tournament.season,level:tournament.level,format:tournament.format,starts_on:tournament.startsOn,ends_on:tournament.endsOn,timezone:tournament.timezone,city:tournament.city,surface:tournament.surface,status:'setup'});if(error)throw error;await loadRemote();}
  else emit({data:{...state.data,tournaments:[...state.data.tournaments,tournament]}});notify('Tournament created. Import a draw to open picks.');
}
export async function setDeadline(drawId:string,round:number,locksAt:string){
  if(!state.profile?.isAdmin)throw new Error('Admin access required.');
  const win=state.data.windows.find(w=>w.drawId===drawId&&w.round===round);
  if(!win||windowState(win,state.data.matches,gameNow())==='locked')throw new Error('A locked deadline cannot change.');
  if(!Number.isFinite(Date.parse(locksAt))||Date.parse(locksAt)<=gameNow())throw new Error('Choose a future deadline.');
  if(supabase&&!state.demo){const{error}=await supabase.functions.invoke('admin-action',{body:{action:'window',drawId,round,locksAt}});if(error)throw error;await loadRemote();}
  else {const previous=state.data.matches.filter(m=>m.drawId===drawId&&m.round===round-1);const early=round>1&&previous.some(m=>!isFinished(m));emit({data:{...state.data,windows:state.data.windows.map(w=>w.drawId===drawId&&w.round===round?{...w,locksAtOverride:locksAt,opensAt:w.opensAt??new Date(gameNow()).toISOString(),openedEarly:early}:w)}});}
  notify('Deadline updated. The round is open for picks.');
}
export async function publishDraw(entries:DrawEntry[],tour:'ATP'|'WTA',bestOf:3|5,firstMatchAt:string){
  if(!Number.isFinite(Date.parse(firstMatchAt))||Date.parse(firstMatchAt)<=gameNow())throw new Error('The first match must start in the future.');
  if(supabase&&!state.demo){const{error}=await supabase.functions.invoke('admin-action',{body:{action:'import-draw',tournamentId:state.tournamentId,tour,bestOf,entries,firstMatchAt}});if(error)throw error;await loadRemote();}
  else {
    if(state.data.draws.some(d=>d.tournamentId===state.tournamentId&&d.tour===tour))throw new Error('A draw already exists for this tour. Create a new tournament to import safely.');
    const draw:Draw={id:crypto.randomUUID(),tournamentId:state.tournamentId,tour,drawSize:entries.filter(e=>e.name.toUpperCase()!=='BYE').length,bracketSize:entries.length,bestOf};
    const players=[...state.data.players];const positions=entries.map(e=>{if(e.name.toUpperCase()==='BYE')return{position:e.position,playerId:null};let p=players.find(p=>normalizeName(p.name)===normalizeName(e.name)&&p.tour===tour);if(!p){p={id:crypto.randomUUID(),name:e.name,country:e.country,tour,seed:e.seed};players.push(p);}return{position:e.position,playerId:p.id};});
    emit({data:{...state.data,draws:[...state.data.draws,draw],players,matches:[...state.data.matches,...generateBracket(draw,positions).map(m=>m.round===1&&m.status!=='bye'?{...m,scheduledAt:firstMatchAt,status:'scheduled' as const}:m)],windows:[...state.data.windows,{drawId:draw.id,round:1,opensAt:new Date(gameNow()).toISOString(),locksAt:new Date(Date.parse(firstMatchAt)-60_000).toISOString(),openedEarly:false,locked:false}]},round:1});
  }notify('Draw published. Round 1 picks are open.');
}
export async function enableNotifications(){
  if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window))throw new Error('Install the app on your iPhone Home Screen first, then open it and try again.');
  if(state.demo)throw new Error('Push notifications need a connected Supabase project and VAPID keys. Demo mode uses in-app notices.');
  const key=import.meta.env.VITE_VAPID_PUBLIC_KEY;if(!key)throw new Error('Configure VITE_VAPID_PUBLIC_KEY to enable push.');
  const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Notifications were not enabled. You can change this in browser settings.');
  const reg=await navigator.serviceWorker.ready;
  const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/'));const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});const json=sub.toJSON();
  const{error}=await supabase!.from('push_subscriptions').upsert({user_id:state.profile!.userId,endpoint:sub.endpoint,p256dh:json.keys?.p256dh,auth:json.keys?.auth});if(error)throw error;emit({notifications:true});notify('Notifications enabled');
}
export async function initialize(){
  window.addEventListener('online',()=>{emit({online:true},false);void flushQueue();});window.addEventListener('offline',()=>emit({online:false},false));
  window.addEventListener('focus',()=>{void flushQueue();if(!state.demo&&Date.now()-lastRemoteLoad>60_000)void loadRemote();});
  // Keep lobby data fresh without a page reload: when the app comes back to the screen (phones fire
  // visibilitychange, not focus), every minute while it is on screen, and just after each round locks,
  // so lobby picks appear at the lock.
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){void flushQueue();if(!state.demo&&Date.now()-lastRemoteLoad>30_000)void loadRemote();}});
  setInterval(()=>{if(!state.demo&&document.visibilityState==='visible'&&Date.now()-lastRemoteLoad>=55_000)void loadRemote();},15_000);
  let lockTimer:ReturnType<typeof setTimeout>|undefined;
  const scheduleLockRefresh=()=>{if(lockTimer)clearTimeout(lockTimer);if(state.demo)return;const now=Date.now();const next=state.data.windows.filter(w=>!w.locked).map(w=>Date.parse(w.locksAtOverride??w.locksAt??'')).filter(t=>Number.isFinite(t)&&t>now).sort((a,b)=>a-b)[0];if(next&&next-now<86_400_000)lockTimer=setTimeout(()=>{void loadRemote().then(scheduleLockRefresh);},next-now+3_000);};
  let scheduledFor='';listeners.add(()=>{const key=state.demo?'':state.data.windows.map(w=>`${w.drawId}${w.round}${w.locked}${w.locksAt}${w.locksAtOverride}`).join();if(key!==scheduledFor){scheduledFor=key;scheduleLockRefresh();}});
  if(!supabase)return;
  // Supabase re-announces "SIGNED_IN" whenever the tab regains focus and on token refreshes.
  // Only a real change of user (sign-in, sign-out, switching accounts) should reset the app;
  // otherwise the loading screen replaced the current page and wiped half-filled forms.
  let sessionUserId:string|null|undefined;
  const applySession=async(user:any)=>{
    const id:string|null=user?.id??null;
    if(id===sessionUserId)return;
    sessionUserId=id;
    if(!user){emit({profile:null,data:EMPTY,loading:false},false);return;}
    emit({demo:false,profile:{userId:user.id,displayName:user.user_metadata?.display_name??'Tennis fan',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,isAdmin:false},loading:true},false);
    await loadRemote();await flushQueue();
  };
  supabase.auth.onAuthStateChange((_event,session)=>{window.setTimeout(()=>{void applySession(session?.user);},0);});
  const{data:{session}}=await supabase.auth.getSession();await applySession(session?.user);
  supabase.channel('game-updates').on('postgres_changes',{event:'*',schema:'public'},()=>{if(!state.demo)void loadRemote();}).subscribe();
}
