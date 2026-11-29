import { db, json, jobAuthorized, checked, alertAdmins } from '../_shared/http.ts';
import { queryBackup } from '../_shared/backups.ts';
Deno.serve(async(req)=>{
  if(req.method!=='POST'||!jobAuthorized(req))return json({error:'Unauthorized'},401);
  const client=db();let checkedCount=0,mismatches=0;
  try{
    const matches=await checked(client.from('matches').select('*').gte('ended_at',new Date(Date.now()-86_400_000).toISOString()).in('status',['completed','retired','defaulted','walkover']).neq('source','manual'));
    const players=await checked(client.from('players').select('id,full_name'));
    for(const match of matches){const a=players.find(p=>p.id===match.player_a)?.full_name,b=players.find(p=>p.id===match.player_b)?.full_name;if(!a||!b)continue;
      // One bulk Matchstat/account-adapter response per day, reused for every match.
      const backup=await queryBackup('matchstat',{a,b},(match.scheduled_at??match.ended_at).slice(0,10),true);if(!backup?.result)continue;checkedCount++;
      const result=backup.result;if(result.winner!==match.winner||JSON.stringify(result.completedSets)!==JSON.stringify(match.sets)||result.outcome.toLowerCase()!==match.status){
        mismatches++;await checked(client.from('review_queue').upsert({external_id:`crosscheck-${match.id}`,match_id:match.id,reason:`Score disagreement: ${a} v ${b}`,payload:{feed:{winner:match.winner,sets:match.sets,status:match.status},backup:result}},{onConflict:'external_id',ignoreDuplicates:true}));
      }
    }
    if(mismatches)await alertAdmins(`${mismatches} result disagreement(s) need review in Admin. Manual results remain protected.`);
    return json({checked:checkedCount,mismatches});
  }catch(error){return json({error:error instanceof Error?error.message:'Cross-check failed'},500);}
});
