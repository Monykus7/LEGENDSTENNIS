import { db,json,jobAuthorized,checked,fetchJson,alertAdmins } from '../_shared/http.ts';
import { parseEspn,inferRound,type FeedMatch } from '../_shared/espn.ts';
import {normalizeName} from '@engine';

Deno.serve(async(req)=>{
  if(req.method!=='POST')return json({error:'POST required'},405);
  if(!jobAuthorized(req))return json({error:'Unauthorized'},401);
  const client=db();let runId:number|undefined;
  try{
    const run=await checked(client.from('sync_runs').insert({}).select('id').single());runId=run.id;
    const tournaments=await checked(client.from('tournaments').select('id,name,timezone,starts_on,ends_on').in('status',['open','live']));
    if(!tournaments.length){await checked(client.from('sync_runs').update({finished_at:new Date().toISOString(),ok:true,matches_changed:0}).eq('id',runId));return json({changed:0,reason:'No active tournaments'});}
    const draws=await checked(client.from('draws').select('*').in('tournament_id',tournaments.map(t=>t.id)));
    const players=await checked(client.from('players').select('*'));
    const matches=await checked(client.from('matches').select('*').in('draw_id',draws.map(d=>d.id)));
    let changed=0,queued=0;
    // Venue dates, plus yesterday for overnight completions.
    const dates=new Set<string>();for(const t of tournaments)for(const delta of[0,-86_400_000]){const date=new Intl.DateTimeFormat('en-CA',{timeZone:t.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+delta));dates.add(date.replaceAll('-',''));}
    for(const tour of['ATP','WTA'] as const){
      if(!draws.some(d=>d.tour===tour))continue;
      for(const date of dates){
        const payload=await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/tennis/${tour.toLowerCase()}/scoreboard?dates=${date}`);
        for(const result of parseEspn(payload,tour)){
          const candidatesA=players.filter(p=>p.tour===tour&&(p.espn_id===result.playerA.id||!p.espn_id&&p.name_key===result.playerA.key));
          const candidatesB=players.filter(p=>p.tour===tour&&(p.espn_id===result.playerB.id||!p.espn_id&&p.name_key===result.playerB.key));
          // Ignore unrelated events; ambiguous or potentially relevant unmatched rows require review.
          if(!candidatesA.length&&!candidatesB.length)continue;
          const a=candidatesA.length===1?candidatesA[0]:null,b=candidatesB.length===1?candidatesB[0]:null;
          const eligible=draws.filter(d=>d.tour===tour&&(d.external_ref?d.external_ref===result.eventId:tournaments.some(t=>t.id===d.tournament_id&&normalizeName(t.name)===normalizeName(result.eventName))));
          const found=a&&b?matches.filter(m=>eligible.some(d=>d.id===m.draw_id&&inferRound(result.roundName,d.bracket_size)===m.round)&&((m.player_a===a.id&&m.player_b===b.id)||(m.player_a===b.id&&m.player_b===a.id))):[];
          if(found.length!==1||(['completed','retired','defaulted','walkover'].includes(result.status)&&!result.winner)){
            await checked(client.from('review_queue').upsert({external_id:`espn-${tour}-${result.id}`,reason:`Unmatched ${result.playerA.name} v ${result.playerB.name} (${result.roundName})`,payload:result.raw},{onConflict:'external_id',ignoreDuplicates:true}));queued++;continue;
          }
          const match=found[0];if(match.source==='manual')continue;
          const reversed=match.player_a!==a!.id;
          const winner=result.winner?(reversed?(result.winner==='A'?'B':'A'):result.winner):null;
          const sets=reversed?result.sets.map(s=>({a:s.b,b:s.a})):result.sets;
          const live=result.liveSet?(reversed?{a:result.liveSet.b,b:result.liveSet.a}:result.liveSet):null;
          const applied=await checked(client.rpc('apply_result',{p_id:match.id,p_status:result.status,p_winner:winner,p_sets:sets,p_source:'feed',p_live_set:live,p_scheduled:result.scheduledAt??null}));
          if(applied)changed++;
          if(!a!.espn_id)await checked(client.from('players').update({espn_id:result.playerA.id}).eq('id',a!.id));
          if(!b!.espn_id)await checked(client.from('players').update({espn_id:result.playerB.id}).eq('id',b!.id));
        }
      }
    }
    await checked(client.rpc('recompute_scores'));await checked(client.rpc('maintain_windows'));
    await checked(client.from('sync_runs').update({finished_at:new Date().toISOString(),ok:true,matches_changed:changed}).eq('id',runId));
    return json({changed,queued});
  }catch(error){const message=error instanceof Error?error.message:'Sync failed';if(runId)await client.from('sync_runs').update({finished_at:new Date().toISOString(),ok:false,error:message}).eq('id',runId);await alertAdmins(`Result sync failed: ${message}`);return json({error:message},500);}
});
