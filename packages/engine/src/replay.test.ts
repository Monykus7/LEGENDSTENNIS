import{describe,it,expect}from'vitest';
import historical from '../../../supabase/seed/australian-open-2025.json';
import{scorePlayer,normalizeName,type MatchResult,type Outcome,type Side}from'./index';
describe('historical Australian Open 2025 rehearsal',()=>{
  it('includes every main-draw singles match in both tours',()=>{
    expect(historical.matches).toHaveLength(254);
    for(const tour of['ATP','WTA']){const matches=historical.matches.filter(m=>m.tour===tour);expect(matches).toHaveLength(127);for(let round=1;round<=7;round++)expect(matches.filter(m=>m.round===round)).toHaveLength(128/2**round);}
  });
  it('hand-checked final score breakdowns match the reference rules',()=>{
    const men=historical.matches.find(m=>m.tour==='ATP'&&m.round===7)!;
    expect(scorePlayer({winner:men.winner as Side,outcome:'COMPLETED',completedSets:men.sets},'B')).toEqual({netSets:9,gamePoints:7,bonus:3,total:19});
    const women=historical.matches.find(m=>m.tour==='WTA'&&m.round===7)!;
    expect(scorePlayer({winner:'A',outcome:'COMPLETED',completedSets:women.sets},'A')).toEqual({netSets:3,gamePoints:5,bonus:0,total:8});
    expect(scorePlayer({winner:'A',outcome:'COMPLETED',completedSets:women.sets},'B').total).toBe(1);
  });
  it('replays every result idempotently without negative points',()=>{
    const run=()=>historical.matches.flatMap(m=>{const result:MatchResult={winner:m.winner as Side,outcome:m.status.toUpperCase() as Outcome,completedSets:m.sets};return(['A','B'] as const).map(side=>scorePlayer(result,side).total);});
    const scores=run();expect(scores).toHaveLength(508);expect(Math.min(...scores)).toBeGreaterThanOrEqual(0);expect(scores).toEqual(run());
  });
  it('follows a first-round pick through conquerors to the final',()=>{
    for(const tour of['ATP','WTA']){
      const all=historical.matches.filter(m=>m.tour===tour);let player=all.find(m=>m.round===1)!.playerA;let points=0;
      for(let round=1;round<=7;round++){
        const match=all.find(m=>m.round===round&&[m.playerA,m.playerB].includes(player));expect(match).toBeDefined();
        if(!match)throw new Error('Missing historical path');const side=match.playerA===player?'A':'B';
        points+=scorePlayer({winner:match.winner as Side,outcome:match.status.toUpperCase() as Outcome,completedSets:match.sets},side).total;
        player=match.winner==='A'?match.playerA:match.playerB;
      }
      expect(points).toBeGreaterThan(0);expect(normalizeName(player)).toBe(tour==='ATP'?'jannik sinner':'madison keys');
    }
  });
});
