import { db,json,jobAuthorized,checked,alertAdmins } from '../_shared/http.ts';
import { queryBackup,type BackupProvider } from '../_shared/backups.ts';

Deno.serve(async(req)=>{
  if(req.method!=='POST'||!jobAuthorized(req))return json({error:'Unauthorized'},401);
  const client=db(),now=Date.now();let flagged=0,recovered=0;
  try{
    const active=await checked(client.from('tournaments').select('id,timezone').eq('status','live'));if(!active.length)return json({flagged:0,recovered:0});
    const draws=await checked(client.from('draws').select('id,tournament_id').in('tournament_id',active.map(t=>t.id)));
    const last=await checked(client.from('sync_runs').select('started_at').eq('ok',true).order('started_at',{ascending:false}).limit(1));
    if(!last[0]||now-Date.parse(last[0].started_at)>20*60_000)await alertAdmins('The result sync has not succeeded for 20 minutes. Check the feed and enter urgent results manually.');
    const matches=await checked(client.from('matches').select('*').in('draw_id',draws.map(d=>d.id)));
    const players=await checked(client.from('players').select('id,full_name'));
    const terminal=['completed','retired','defaulted','walkover','bye'];
    for(const match of matches){
      if(terminal.includes(match.status)||match.status==='cancelled'||match.source==='manual')continue;
      if(match.stale_snoozed_until&&Date.parse(match.stale_snoozed_until)>now)continue;
      if(match.status==='suspended'){await checked(client.from('matches').update({stale_snoozed_until:new Date(now+30*60_000).toISOString()}).eq('id',match.id));continue;}
      const parent=matches.find(m=>m.draw_id===match.draw_id&&m.round===match.round+1&&m.match_no===Math.ceil(match.match_no/2));
      const nextStarted=parent&&['live',...terminal].includes(parent.status)&&[match.player_a,match.player_b].some(id=>id&&(parent.player_a===id||parent.player_b===id));
      const frozen=match.status==='live'&&now-Date.parse(match.last_feed_change_at??match.started_at??match.updated_at)>30*60_000;
      const laterOnCourt=match.status==='scheduled'&&match.court&&match.scheduled_at&&matches.some(m=>m.draw_id===match.draw_id&&m.court===match.court&&m.scheduled_at>match.scheduled_at&&['live',...terminal].includes(m.status));
      const playing=matches.filter(m=>m.draw_id===match.draw_id&&m.status==='live');const tournamentFreeze=(match.status==='live'||match.status==='scheduled'&&match.scheduled_at&&Date.parse(match.scheduled_at)<now)&&playing.length>0&&playing.every(m=>now-Date.parse(m.last_feed_change_at??m.updated_at)>30*60_000);
      if(!frozen&&!nextStarted&&!laterOnCourt&&!tournamentFreeze&&!match.stale_flagged_at)continue;
      flagged++;const first=match.stale_flagged_at?Date.parse(match.stale_flagged_at):now;const minutes=(now-first)/60_000;
      await checked(client.from('matches').update({stale_flagged_at:new Date(first).toISOString(),stale_level:minutes>=100?4:minutes>=40?3:minutes>=10?2:1}).eq('id',match.id));
      const a=players.find(p=>p.id===match.player_a)?.full_name,b=players.find(p=>p.id===match.player_b)?.full_name;if(!a||!b)continue;
      const step=minutes>=30?4:minutes>=20?3:minutes>=10?2:1;const steps:BackupProvider[]=step<=match.backup_step?[]:minutes>=30?['apify']:minutes>=20?['tennisapi','livetennis']:minutes>=10?['matchstat']:[];if(step>match.backup_step){await checked(client.from('matches').update({backup_step:step}).eq('id',match.id));if(step===1)await fetch(Deno.env.get('SUPABASE_URL')!+'/functions/v1/sync-results',{method:'POST',headers:{Authorization:req.headers.get('Authorization')!},signal:AbortSignal.timeout(20000)});}
      for(const provider of steps){try{
        const backup=await queryBackup(provider,{a,b},(match.scheduled_at??new Date().toISOString()).slice(0,10));
        if(backup?.confirmedLive){await checked(client.from('matches').update({stale_snoozed_until:new Date(now+30*60_000).toISOString()}).eq('id',match.id));break;}
        if(backup?.result){const r=backup.result;await checked(client.rpc('apply_result',{p_id:match.id,p_status:r.outcome.toLowerCase(),p_winner:r.winner,p_sets:r.completedSets,p_source:'backup',p_live_set:r.unfinishedSet??null}));await checked(client.rpc('recompute_scores',{p_draw:match.draw_id}));recovered++;break;}
      }catch(error){console.error(`Backup ${provider} failed`,error instanceof Error?error.message:'Unknown error');}}
      if(minutes>=40&&match.stale_level<(minutes>=100?4:3)){await alertAdmins(`${a} v ${b} may be stale. Open Admin → Match results to enter a score.`,match.id,minutes>=100?4:3);await checked(client.from('review_queue').upsert({external_id:`stale-${match.id}`,match_id:match.id,reason:`Stale result: ${a} v ${b}`,payload:{minutesSinceFlagged:Math.floor(minutes)}},{onConflict:'external_id',ignoreDuplicates:true}));}
      if(minutes>=100&&match.stale_level<4&&Deno.env.get('ADMIN_EMAIL_WEBHOOK')){await fetch(Deno.env.get('ADMIN_EMAIL_WEBHOOK')!,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${Deno.env.get('ADMIN_EMAIL_WEBHOOK_SECRET')??''}`},body:JSON.stringify({subject:'Tennis Legends: urgent stale result',text:`${a} v ${b} needs manual review.`}),signal:AbortSignal.timeout(10000)});}
    }
    await checked(client.rpc('maintain_windows'));return json({flagged,recovered});
  }catch(error){return json({error:error instanceof Error?error.message:'Watchdog failed'},500);}
});
