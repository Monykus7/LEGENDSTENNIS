import {describe,it,expect} from 'vitest';
import {parseEspn,inferRound} from './espn';
const competition=(status:any={type:{description:'Final',completed:true}},a=[6,6],b=[3,2])=>({id:'m1',type:{slug:'mens-singles'},round:{displayName:'3rd Round'},status,competitors:[{id:'1',athlete:{displayName:'Jannik Sinner'},winner:true,linescores:a.map(value=>({value}))},{id:'2',athlete:{displayName:'Carlos Alcaraz'},winner:false,linescores:b.map(value=>({value}))}]});
const payload=(c:any)=>({events:[{id:'e',groupings:[{grouping:{displayName:"Men's Singles"},competitions:[c]}]}]});
describe('ESPN response normalization',()=>{
  it('reads competitor IDs when athlete.id is absent (verified public API shape)',()=>{
    const[match]=parseEspn(payload(competition()),'ATP');expect(match.playerA.id).toBe('1');expect(match.winner).toBe('A');expect(match.sets).toEqual([{a:6,b:3},{a:6,b:2}]);
  });
  it('excludes the other tour and doubles even when a scoreboard returns all groups',()=>{
    const c=competition();expect(parseEspn(payload(c),'WTA')).toHaveLength(0);c.type.slug='mens-doubles';expect(parseEspn(payload(c),'ATP')).toHaveLength(0);
  });
  it('excludes unfinished retirement sets from scoring',()=>{
    const[match]=parseEspn(payload(competition({type:{description:'Retired',completed:true}},[6,2],[3,1])),'ATP');expect(match.status).toBe('retired');expect(match.sets).toEqual([{a:6,b:3}]);expect(match.liveSet).toEqual({a:2,b:1});
  });
  it('does not guess the winner of a terminal match',()=>{const c=competition();c.competitors[0].winner=false;expect(parseEspn(payload(c),'ATP')[0].winner).toBeUndefined();});
  it('treats walkovers as zero sets and retains suspended state',()=>{
    expect(parseEspn(payload(competition({type:{description:'Final',detail:'Walkover',completed:true}})),'ATP')[0]).toMatchObject({status:'walkover',sets:[]});
    expect(parseEspn(payload(competition({type:{description:'Rain Delay'}})),'ATP')[0].status).toBe('suspended');
  });
  it('matches named rounds without treating qualifying as main-draw R1',()=>{
    expect(inferRound('3rd Round',128)).toBe(3);expect(inferRound('Round of 32',128)).toBe(3);expect(inferRound('Quarterfinal',128)).toBe(5);expect(inferRound('Semifinal',32)).toBe(4);expect(inferRound('Final',128)).toBe(7);expect(inferRound('Qualifying 1st Round',128)).toBeNull();
  });
});
