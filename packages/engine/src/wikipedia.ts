import { type DrawEntry } from './index.ts';

/** Parse named first-round positions from tennis bracket templates, preserving nested wikitext. */
export function parseWikipediaDraw(wikitext:string):DrawEntry[]{
  const templates:string[]=[];const starts:number[]=[];
  for(let i=0;i<wikitext.length-1;i++){
    if(wikitext.slice(i,i+2)==='{{'){starts.push(i);i++;}
    else if(wikitext.slice(i,i+2)==='}}'){const start=starts.pop();if(start!==undefined){const template=wikitext.slice(start+2,i);if(/^[^|\n]*TeamBracket[^|\n]*Tennis/i.test(template))templates.push(template);}i++;}
  }
  const parsed=templates.map(template=>{
    const fields:string[]=[];let depth=0,start=0;
    for(let i=0;i<template.length;i++){
      if(template.slice(i,i+2)==='{{'||template.slice(i,i+2)==='[['){depth++;i++;}
      else if(template.slice(i,i+2)==='}}'||template.slice(i,i+2)===']]'){depth--;i++;}
      else if(template[i]==='|'&&depth===0){fields.push(template.slice(start,i));start=i+1;}
    }fields.push(template.slice(start));
    const params=new Map(fields.slice(1).map(field=>{const equal=field.indexOf('=');return equal<0?['','']:[field.slice(0,equal).trim().replace(/(RD\d+-(?:team|seed))0+(\d+)/, '$1$2'),field.slice(equal+1).trim()];}));
    const numbers=[...params.keys()].flatMap(key=>{const match=/^RD1-team(\d+)$/.exec(key);return match?[Number(match[1])]:[];}).sort((a,b)=>a-b);
    return numbers.map(position=>{
      const raw=params.get(`RD1-team${position}`)??'';
      const country=/\{\{(?:flagicon|flag)\|\s*([^|}]+)/i.exec(raw)?.[1]?.trim()??'';
      const athlete=/\{\{flagathlete\|\s*([^|}]+)\|\s*([^|}]+)/i.exec(raw);
      const name=(athlete?.[1]??raw).replace(/<!--[^]*?-->/g,'').replace(/<ref[^]*?<\/ref>/gi,'').replace(/<ref[^>]*\/>/gi,'').replace(/\{\{(?:flagicon|flag)\|[^]*?\}\}/gi,'').replace(/\[\[([^|\]]+)(?:\|[^\]]+)?\]\]/g,'$1').replace(/\{\{[^{}]*\|([^{}|]+)\}\}/g,'$1').replace(/<[^>]+>/g,'').replace(/'{2,}/g,'').replace(/&nbsp;/g,' ').trim();
      const seedRaw=params.get(`RD1-seed${position}`)??'';const seed=/^\d+$/.test(seedRaw)?Number(seedRaw):undefined;
      
      return{position,name:/^bye$/i.test(name)?'BYE':name||'TBD',country:athlete?.[2]?.trim()??country,seed,entryType:!seed&&/^(Q|WC|LL|PR|ALT|SE)$/.test(seedRaw)?seedRaw:undefined};
    });
  }).filter(entries=>entries.length>=4);
  if(!parsed.length)throw new Error('No supported tennis bracket templates were found. Use the CSV importer for this page.');
  const size=Math.max(...parsed.map(p=>p.length));const sections=parsed.filter(p=>p.length===size);
  if(sections.some(s=>s.some(e=>e.name==='TBD')))throw new Error('The draw has empty player positions. Complete them using CSV before publishing.');
  // Larger section templates precede the smaller final-round summary on Wikipedia.
  return sections.flatMap((section,i)=>section.map(e=>({...e,position:i*size+e.position})));
}
