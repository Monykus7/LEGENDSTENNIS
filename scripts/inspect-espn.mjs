const date = process.argv[2] ?? new Date().toISOString().slice(0,10).replaceAll('-','');
for (const tour of ['atp','wta']) {
  const response=await fetch(`https://site.api.espn.com/apis/site/v2/sports/tennis/${tour}/scoreboard?dates=${date}`,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error(`ESPN ${response.status}`);
  const json=await response.json();
  const competitions=(json.events??[]).flatMap(e=>(e.groupings??[]).flatMap(g=>g.competitions??[]));
  console.log(JSON.stringify({tour,date,events:json.events?.map(e=>({id:e.id,name:e.name,groups:e.groupings?.map(g=>({id:g.id,name:g.grouping?.displayName??g.grouping?.name}))})),sample:competitions.slice(0,2)},null,2));
}
