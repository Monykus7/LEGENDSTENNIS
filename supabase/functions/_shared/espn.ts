import { normalizeName, type SetScore, type Status, type Tour } from '../../../packages/engine/src/index.ts';

export interface FeedMatch { id:string;eventId:string;eventName:string;groupId:string;tour:Tour;roundName:string;playerA:{id:string;name:string;key:string};playerB:{id:string;name:string;key:string};status:Status;winner?:'A'|'B';sets:SetScore[];liveSet?:SetScore;scheduledAt?:string;raw:unknown }
export function parseEspn(payload:any,tour:Tour):FeedMatch[]{
  const output:FeedMatch[]=[];
  for(const event of payload.events??[])for(const group of event.groupings??[]) {
    const groupLabel=String(group.grouping?.displayName??group.grouping?.name??'').toLowerCase();
    if(groupLabel.includes('double')||groupLabel.includes('mixed'))continue;
    for(const competition of group.competitions??[]) {
      const competitors=[...(competition.competitors??[])];
      const type=String(competition.type?.slug??competition.type?.text??groupLabel).toLowerCase();
      if(type.includes('double')||type.includes('mixed')||(tour==='ATP'&&type.includes('women'))||(tour==='WTA'&&type.includes('men')&&!type.includes('women')))continue;
      if(competitors.length!==2||competitors.some((c:any)=>!c.athlete?.displayName))continue;
      // Preserve the provider ordering; the database adapter explicitly handles reversed sides.
      const[a,b]=competitors;
      const description=String(competition.status?.type?.description??'').toLowerCase();
      const detail=String(competition.status?.type?.detail??competition.status?.type?.shortDetail??'').toLowerCase();
      let status:Status='scheduled';
      if(description.includes('walkover')||/walkover|w\/o/.test(detail))status='walkover';
      else if(description.includes('retir')||detail.includes('retir'))status='retired';
      else if(description.includes('default')||detail.includes('default'))status='defaulted';
      else if(/cancel|abandon/.test(description))status='cancelled';
      else if(/suspend|rain|delay/.test(description))status='suspended';
      else if(competition.status?.type?.completed||description==='final')status='completed';
      else if(competition.status?.type?.state==='in')status='live';
      const aSets=a.linescores??[],bSets=b.linescores??[];const sets:SetScore[]=[];let liveSet:SetScore|undefined;
      for(let i=0;i<Math.max(aSets.length,bSets.length);i++){
        const av=Number(aSets[i]?.value),bv=Number(bSets[i]?.value);if(!Number.isFinite(av)||!Number.isFinite(bv))continue;
        const hi=Math.max(av,bv),lo=Math.min(av,bv);const complete=hi===6&&lo<=4||hi===7&&(lo===5||lo===6)||hi>7&&hi-lo===2;
        if(complete)sets.push({a:av,b:bv});else liveSet={a:av,b:bv};
      }
      // A terminal result without a marked winner is queued rather than guessed.
      const winner=a.winner?'A':b.winner?'B':undefined;
      output.push({id:String(competition.id),eventId:String(event.id),eventName:String(event.name??''),groupId:String(group.id??group.grouping?.id??''),tour,roundName:competition.round?.displayName??competition.round?.name??'',playerA:{id:String(a.athlete.id??a.id),name:a.athlete.displayName,key:normalizeName(a.athlete.displayName)},playerB:{id:String(b.athlete.id??b.id),name:b.athlete.displayName,key:normalizeName(b.athlete.displayName)},status,winner,sets:status==='walkover'?[]:sets,liveSet,scheduledAt:competition.date,raw:competition});
    }
  }
  return output;
}
export function inferRound(label:string,size:number):number|null{
  const name=label.toLowerCase().replace(/[- ]/g,'');const rounds=Math.log2(size);
  if(name==='final'||name==='finals')return rounds;if(name.includes('semifinal'))return rounds-1;if(name.includes('quarterfinal'))return rounds-2;
  const n=/roundof(\d+)/.exec(name);if(n){const value=rounds-Math.log2(Number(n[1]))+1;return Number.isInteger(value)&&value>0?value:null;}
  const ordinal=/^(?:round)?(1st|first|2nd|second|3rd|third|4th|fourth)(?:round)?$/.exec(name);
  if(ordinal)return {'1st':1,first:1,'2nd':2,second:2,'3rd':3,third:3,'4th':4,fourth:4}[ordinal[1]]??null;
  const numeric=/^round([1-9])$/.exec(name);return numeric?Number(numeric[1]):null;
}
