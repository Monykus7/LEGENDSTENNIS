import {describe,it,expect} from 'vitest';
import {parseWikipediaDraw} from './wikipedia';
describe('Wikipedia bracket importer',()=>{
  it('keeps nested flags and links intact and excludes smaller final summaries',()=>{
    const section=(a:string)=>`{{4TeamBracket-Tennis3|RD1-seed1=1|RD1-team1={{flagicon|ITA}} [[${a}]]|RD1-team2=Bye|RD1-seed3=2|RD1-team3={{flagathlete|Jack Draper|GBR}}|RD1-team4=[[Taylor Fritz|T. Fritz]]}}`;
    const result=parseWikipediaDraw(section('Jannik Sinner'));
    expect(result).toHaveLength(4);expect(result[0]).toMatchObject({name:'Jannik Sinner',country:'ITA',seed:1});expect(result[1].name).toBe('BYE');expect(result[2]).toMatchObject({name:'Jack Draper',country:'GBR'});expect(result[3].name).toBe('Taylor Fritz');
  });
  it('combines equal-sized sections in source order',()=>{
    const section=(prefix:string)=>`{{4TeamBracket-Tennis3|RD1-team1=${prefix} A|RD1-team2=${prefix} B|RD1-team3=${prefix} C|RD1-team4=${prefix} D}}`;
    expect(parseWikipediaDraw(section('Top')+section('Bottom'))[4]).toMatchObject({position:5,name:'Bottom A'});
  });
  it('fails clearly for unsupported or empty brackets',()=>{expect(()=>parseWikipediaDraw('No draw')).toThrow();expect(()=>parseWikipediaDraw('{{4TeamBracket-Tennis3|RD1-team1=|RD1-team2=Bye|RD1-team3=A|RD1-team4=B}}')).toThrow();});
});
