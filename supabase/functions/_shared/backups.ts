import { checked,db,fetchJson } from './http.ts';
import { normalizeName,parseScore,type MatchResult } from '@engine';

export type BackupProvider='matchstat'|'tennisapi'|'livetennis'|'apify';
export interface BackupResult { result?:MatchResult;confirmedLive?:boolean;provider:BackupProvider }
const dayCache=new Map<string,{at:number;payload:any}>();
// Provider account URLs differ by subscription/product. Set the documented account endpoint in secrets.
// Every adapter accepts native score fields or the stable normalized response documented in README.
export async function queryBackup(provider:BackupProvider,names:{a:string;b:string},date:string,bulk=false):Promise<BackupResult|null>{
  const prefix=provider.toUpperCase();const endpoint=Deno.env.get(`${prefix}_URL`),key=Deno.env.get(`${prefix}_KEY`);
  if(!endpoint||!key)return null;
  const cacheKey=`${provider}-${date}`;const cached=bulk?dayCache.get(cacheKey):null;
  if(!cached||Date.now()-cached.at>60_000){
    const allowed=await checked(db().rpc('reserve_backup',{p_provider:provider,p_daily_limit:provider==='matchstat'?45:provider==='livetennis'?90:provider==='apify'?5:20,p_monthly_limit:provider==='tennisapi'?450:provider==='apify'?40:null}));
    if(!allowed)return null;
  }
  const url=new URL(endpoint);if(url.protocol!=='https:')throw new Error('Backup endpoints must use HTTPS');
  url.searchParams.set('date',date);if(!bulk){url.searchParams.set('player_a',names.a);url.searchParams.set('player_b',names.b);}
  const headers:Record<string,string>=provider==='matchstat'?{'X-RapidAPI-Key':key,'X-RapidAPI-Host':url.host}:{Authorization:`Bearer ${key}`};
  if(provider==='livetennis')headers['X-API-Key']=key;
  const payload=cached&&Date.now()-cached.at<=60_000?cached.payload:await fetchJson(url.toString(),headers);
  if(bulk)dayCache.set(cacheKey,{at:Date.now(),payload});
  const rows=Array.isArray(payload)?payload:Array.isArray(payload.matches)?payload.matches:Array.isArray(payload.data)?payload.data:Array.isArray(payload.events)?payload.events:[payload];
  const a=normalizeName(names.a),b=normalizeName(names.b);
  const candidates=rows.flatMap((row:any)=>{
    const one=row.player_a?.name??row.player1?.name??row.homeTeam?.name??row.playerA;
    const two=row.player_b?.name??row.player2?.name??row.awayTeam?.name??row.playerB;
    if(typeof one!=='string'||typeof two!=='string')return[];
    const x=normalizeName(one),y=normalizeName(two);if(!((x===a&&y===b)||(x===b&&y===a)))return[];return[{row,reversed:x!==a}];
  });
  if(candidates.length!==1)return null;const{row,reversed}=candidates[0];
  const status=String(row.status?.type??row.status??'').toLowerCase();
  if(['live','inprogress','in progress'].includes(status))return{provider,confirmedLive:true};
  if(provider==='livetennis')return null; // Free Live Tennis API is only a live-state cross-check.
  if(!['completed','final','finished','retired','walkover','defaulted'].includes(status))return null;
  const rawSets=row.completedSets??row.sets??(typeof row.score==='string'?row.score.trim().split(/\s+/).map((t:string)=>t.replace(/\(\d+\)$/,'').split(/[-–]/)):null);if(!Array.isArray(rawSets))return null;
  const sets=rawSets.map((s:any)=>({a:Number(s.a??s[0]),b:Number(s.b??s[1])}));
  if(sets.some(s=>!Number.isInteger(s.a)||!Number.isInteger(s.b)))return null;
  // A retirement can end mid-set: keep that set apart, so scoring can finish it automatically.
  const done=(s:{a:number;b:number})=>{const hi=Math.max(s.a,s.b),lo=Math.min(s.a,s.b);return hi===6&&lo<=4||hi===7&&(lo===5||lo===6)||hi>7&&hi-lo===2;};
  const stopped=status==='retired'||status==='defaulted';const last=sets.at(-1);
  const partial=stopped&&last&&!done(last)?last:undefined;if(partial)sets.pop();
  const validated=status==='walkover'?[]:parseScore(sets.map(s=>`${s.a}-${s.b}`).join(' '));
  const unfinishedSet=partial&&(partial.a||partial.b)?(reversed?{a:partial.b,b:partial.a}:partial):undefined;
  const rawWinner=row.winner===1||row.winner==='A'?'A':row.winner===2||row.winner==='B'?'B':null;
  if(!rawWinner)return null;
  return{provider,result:{winner:reversed?(rawWinner==='A'?'B':'A'):rawWinner,outcome:status==='walkover'?'WALKOVER':status==='retired'?'RETIRED':status==='defaulted'?'DEFAULTED':'COMPLETED',completedSets:reversed?validated.map(s=>({a:s.b,b:s.a})):validated,unfinishedSet}};
}
