import { PGlite } from '@electric-sql/pglite';
import { readFile,readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
process.on('uncaughtException',error=>{console.error(error.message,error.where??'');process.exit(1);});

const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth,public to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;
-- No default table privileges: like a new Supabase project, the migrations must grant access themselves (0006).`);
for(const file of (await readdir(new URL('../supabase/migrations/',import.meta.url))).sort()){
  // PGlite supplies real PostgreSQL SQL/RLS/triggers. Supabase manages extensions and Realtime publication separately.
  const sql=(await readFile(new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8')).replace(/create extension if not exists pgcrypto;/g,'').replace(/alter publication supabase_realtime add table[^;]+;/g,'');
  try{await db.exec(sql);console.log(`PASS migration ${file}`);}catch(e){console.error(`FAIL migration ${file}: ${e.message}`);throw e;}
}
const U1='00000000-0000-4000-8000-000000000001',U2='00000000-0000-4000-8000-000000000002',U3='00000000-0000-4000-8000-000000000003';
await db.exec(`insert into auth.users(id,raw_user_meta_data) values('${U1}','{"display_name":"Alex Morgan"}'),('${U2}','{"display_name":"Jamie Chen"}'),('${U3}','{"display_name":"Outsider"}');update profiles set is_admin=true where user_id='${U1}';`);
const [{id:t}]=(await db.query(`insert into tournaments(name,season,level,format,starts_on,ends_on,timezone) values('Test Open',2027,'500','ATP_ONLY','2027-01-01','2027-01-10','UTC') returning id`)).rows;
const entries=[{position:1,name:'Player A',country:'USA',seed:1},{position:2,name:'Player B',country:'GBR'},{position:3,name:'Player C',country:'ITA',seed:2},{position:4,name:'Player D',country:'ESP'}];
const [{id:draw}]=(await db.query('select publish_draw($1,\'ATP\',3,$2::jsonb,now()+interval \'1 hour\') as id',[t,JSON.stringify(entries)])).rows;
const matches=(await db.query('select * from matches where draw_id=$1 order by round,match_no',[draw])).rows;
assert.equal(matches.length,3);console.log('PASS transactional draw import');
await db.exec(`set request.jwt.claim.sub='${U1}';set role authenticated;`);
const [{id:lobby}]=(await db.query("select create_lobby('Test Legends','Private test lobby') as id")).rows;
await db.exec('reset role');const[{invite_code:code}]=(await db.query('select invite_code from lobbies where id=$1',[lobby])).rows;
await db.exec(`set request.jwt.claim.sub='${U2}';set role authenticated;`);await db.query('select join_lobby($1)',[code]);
await db.query(`insert into picks(user_id,tournament_id,draw_id,round,pick_code,match_id,side,player_id) values($1,$2,$3,1,'M1',$4,'A',$5)`,[U2,t,draw,matches[0].id,matches[0].player_a]);
await db.exec(`set request.jwt.claim.sub='${U1}'`);
assert.equal((await db.query('select * from picks')).rows.length,0);console.log('PASS other members cannot read unlocked picks');
await assert.rejects(()=>db.query('update profiles set is_admin=true where user_id=$1',[U1]));console.log('PASS users cannot grant themselves admin');
await assert.rejects(()=>db.query(`insert into picks(user_id,tournament_id,draw_id,round,pick_code,match_id,side,player_id) values($1,$2,$3,1,'M2',$4,'A',$5)`,[U1,t,draw,matches[0].id,matches[0].player_a]));console.log('PASS incorrect pick half rejected');
await db.query('select admin_lock_round($1,1)',[draw]);assert.equal((await db.query('select * from picks')).rows.length,1);console.log('PASS picks reveal to lobby at lock');
await assert.rejects(()=>db.query(`insert into picks(user_id,tournament_id,draw_id,round,pick_code,match_id,side,player_id) values($1,$2,$3,1,'M1',$4,'A',$5)`,[U1,t,draw,matches[0].id,matches[0].player_a]));console.log('PASS database rejects late picks');
await db.exec(`set request.jwt.claim.sub='${U3}'`);assert.equal((await db.query('select * from picks')).rows.length,0);console.log('PASS outsiders cannot read locked lobby picks');
await db.exec('reset role');await db.query("select apply_result($1,'completed','A','[{\"a\":6,\"b\":3},{\"a\":6,\"b\":2}]','manual')",[matches[0].id]);await db.query('select recompute_scores($1)',[draw]);
assert.equal(Number((await db.query('select points from pick_scores')).rows[0].points),16);console.log('PASS database scoring matches TypeScript reference');
await db.query("select apply_result($1,'completed','B','[{\"a\":3,\"b\":6},{\"a\":2,\"b\":6}]','feed')",[matches[0].id]);assert.equal((await db.query('select winner from matches where id=$1',[matches[0].id])).rows[0].winner,'A');console.log('PASS feed cannot overwrite a manual result');
await db.query("update matches set status='walkover',sets='[]' where id=$1",[matches[0].id]);await db.query('select recompute_scores($1)',[draw]);
assert.equal(Number((await db.query('select points from pick_scores')).rows[0].points),15);console.log('PASS walkover scores as a 6-3 6-3 straight-sets win');
await db.query(`update matches set status='completed',sets='[{"a":6,"b":3},{"a":6,"b":2}]' where id=$1`,[matches[0].id]);await db.query('select recompute_scores($1)',[draw]);
await assert.rejects(()=>db.query('update pick_windows set locked=false where draw_id=$1 and round=1',[draw]));console.log('PASS permanent round lock');
await db.query('select maintain_windows()');console.log('PASS window maintenance job');
await db.query("update matches set scheduled_at=now()+interval '1 hour' where draw_id=$1 and round=2",[draw]);
await db.query('select maintain_windows()');
assert.equal((await db.query('select opened_early from pick_windows where draw_id=$1 and round=2',[draw])).rows[0].opened_early,true);
await db.exec(`set request.jwt.claim.sub='${U1}';set role authenticated;`);
await assert.rejects(()=>db.query(`insert into picks(user_id,tournament_id,draw_id,round,pick_code,match_id,side,player_id) values($1,$2,$3,2,'MF',$4,'B',$5)`,[U1,t,draw,matches[2].id,matches[1].player_a]));console.log('PASS unfinished matches only accept a "Winner of" pick');
await db.query(`insert into picks(user_id,tournament_id,draw_id,round,pick_code,match_id,side,pending_from_match_id) values($1,$2,$3,2,'MF',$4,'B',$5)`,[U1,t,draw,matches[2].id,matches[1].id]);
await db.exec('reset role');
await db.query("select apply_result($1,'completed','B','[{\"a\":3,\"b\":6},{\"a\":2,\"b\":6}]','manual')",[matches[1].id]);
const resolved=(await db.query('select * from picks where user_id=$1',[U1])).rows[0];assert.equal(resolved.player_id,matches[1].player_b);assert.equal(resolved.pending_from_match_id,null);console.log('PASS delayed placeholders resolve to the real winner');
await db.exec(`set request.jwt.claim.sub='${U1}';set role authenticated;`);await db.query('select admin_lock_round($1,2)',[draw]);await db.exec('reset role');
const auto=(await db.query('select * from picks where user_id=$1 and round=2',[U2])).rows[0];assert.equal(auto.is_auto,true);assert.equal(auto.player_id,matches[0].player_a);console.log('PASS final autopick follows the surviving prior pick');
const byeEntries=Array.from({length:128},(_,i)=>({position:i+1,name:i%4===1?'BYE':`Draw Player ${i+1}`,country:'USA',...(i%4===0?{seed:i/4+1}:{})}));
const[{id:byeEvent}]=(await db.query("insert into tournaments(name,season,level,format,starts_on,ends_on,timezone) values('Bye Test',2027,'1000','ATP_ONLY','2027-02-01','2027-02-10','UTC') returning id")).rows;
const[{id:byeDraw}]=(await db.query("select publish_draw($1,'ATP',3,$2::jsonb,now()+interval '1 hour') as id",[byeEvent,JSON.stringify(byeEntries)])).rows;
assert.equal(Number((await db.query("select count(*) from matches where draw_id=$1 and round=1 and status='bye'",[byeDraw])).rows[0].count),32);console.log('PASS 96-player import creates and advances 32 byes');
await db.close();console.log('Database checks passed.');
