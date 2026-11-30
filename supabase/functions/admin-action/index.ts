import { db,json,cors,adminAuthorized,checked } from '../_shared/http.ts';
import { normalizeName,parseScore,parseUnfinishedSet,validateDraw,generateBracket,type Draw,type DrawEntry } from '@engine';

Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return json({error:'POST required'},405);
  if(!await adminAuthorized(req))return json({error:'Admin access required'},403);
  const client=db();
  try{
    const body=await req.json();
    if(body.action==='health'){
      const lastSync=await checked(client.from('sync_runs').select('*').order('started_at',{ascending:false}).limit(1));
      const alerts=await checked(client.from('review_queue').select('*').is('resolved_at',null).order('created_at',{ascending:false}).limit(100));
      const fresh=await checked(client.from('matches').select('ended_at,points_posted_at').not('points_posted_at','is',null).not('ended_at','is',null));
      const delays=fresh.map(m=>Math.max(0,Date.parse(m.points_posted_at)-Date.parse(m.ended_at))).sort((a,b)=>a-b);
      return json({lastSync:lastSync[0]??null,alerts,freshness:{medianMs:delays[Math.floor(delays.length/2)]??null,worstMs:delays.at(-1)??null}});
    }
    if(body.action==='result'){
      const input=body.match;const match=await checked(client.from('matches').select('*,draws(best_of)').eq('id',input.id).single());
      if(!['completed','retired','defaulted','walkover'].includes(input.status)||!['A','B'].includes(input.winner))throw new Error('Invalid result outcome or winner');
      if(!Array.isArray(input.sets)||input.sets.length>5)throw new Error('Invalid completed sets');
      const sets=input.status==='walkover'?[]:parseScore(input.sets.map((s:any)=>`${s.a}-${s.b}`).join(' '));
      const required=Math.ceil(match.draws.best_of/2);const won=sets.filter(s=>input.winner==='A'?s.a>s.b:s.b>s.a).length;
      if(input.status==='completed'&&(won!==required||sets.length-won>=required||sets.length>match.draws.best_of))throw new Error('Completed result must match best-of format');
      if(input.status==='completed'&&sets.length){const last=sets.at(-1)!;if((input.winner==='A'?last.a:last.b)<(input.winner==='A'?last.b:last.a))throw new Error('Winner must win the last set');}
      const live=['retired','defaulted'].includes(input.status)&&input.liveSet?parseUnfinishedSet(`${Number(input.liveSet.a)}-${Number(input.liveSet.b)}`)??null:null;
      await checked(client.rpc('apply_result',{p_id:input.id,p_status:input.status,p_winner:input.winner,p_sets:sets,p_source:'manual',p_live_set:live}));
      await checked(client.rpc('recompute_scores',{p_draw:match.draw_id}));await checked(client.rpc('maintain_windows'));
      return json({ok:true});
    }
    if(body.action==='snooze'){
      await checked(client.from('matches').update({stale_snoozed_until:new Date(Date.now()+30*60_000).toISOString()}).eq('id',body.matchId));return json({ok:true});
    }
    if(body.action==='recompute'){await checked(client.rpc('recompute_scores'));return json({ok:true});}
    if(body.action==='window'){
      const date=new Date(body.locksAt);if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now())throw new Error('Choose a future lock deadline');
      await checked(client.from('pick_windows').update({locks_at_override:date.toISOString(),order_published_at:new Date().toISOString()}).eq('draw_id',body.drawId).eq('round',body.round).eq('locked',false));await checked(client.rpc('maintain_windows'));return json({ok:true});
    }
    if(body.action==='import-draw'){
      const entries=body.entries as DrawEntry[];if(!Array.isArray(entries))throw new Error('Expected draw entries');
      const errors=validateDraw(entries);if(errors.length)throw new Error(errors.join(' '));
      if(!['ATP','WTA'].includes(body.tour)||![3,5].includes(body.bestOf))throw new Error('Invalid tour or match format');
      // The RPC publishes the complete bracket and windows in one transaction.
      const first=new Date(body.firstMatchAt);if(!Number.isFinite(first.getTime())||first.getTime()<=Date.now())throw new Error('A future first-match time is required.');
      const id=await checked(client.rpc('publish_draw',{p_tournament:body.tournamentId,p_tour:body.tour,p_best_of:body.bestOf,p_entries:entries.map(e=>({...e,nameKey:normalizeName(e.name)})),p_first_match:first.toISOString()}));
      return json({ok:true,drawId:id});
    }
    return json({error:'Unknown admin action'},400);
  }catch(error){return json({error:error instanceof Error?error.message:'Admin action failed'},400);}
});
