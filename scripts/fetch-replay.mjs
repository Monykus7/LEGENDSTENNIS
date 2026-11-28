import{parseEspn,inferRound}from'../supabase/functions/_shared/espn.ts';
import{writeFile,mkdir}from'node:fs/promises';
const url='https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard?dates=20250126';
const response=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw new Error(`ESPN HTTP ${response.status}`);const payload=await response.json();
const matches=['ATP','WTA'].flatMap(tour=>parseEspn(payload,tour).filter(m=>m.eventId==='154-2025'&&inferRound(m.roundName,128)&&m.winner).map(m=>({id:m.id,tour,round:inferRound(m.roundName,128),playerA:m.playerA.name,playerB:m.playerB.name,winner:m.winner,status:m.status,sets:m.sets})));
await mkdir(new URL('../supabase/seed/',import.meta.url),{recursive:true});
await writeFile(new URL('../supabase/seed/australian-open-2025.json',import.meta.url),JSON.stringify({source:url,retrievedAt:new Date().toISOString(),tournament:'Australian Open 2025',matches},null,2)+'\n');
console.log(JSON.stringify({matches:matches.length,men:matches.filter(m=>m.tour==='ATP').length,women:matches.filter(m=>m.tour==='WTA').length,finals:matches.filter(m=>m.round===7)},null,2));
