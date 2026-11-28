import {parseWikipediaDraw} from '../../../../packages/engine/src/wikipedia';
import {parseDrawCsv,validateDraw} from '../../../../packages/engine/src';
export async function importWikipedia(value:string){
  let title=value.trim();
  if(/^https?:\/\//.test(title)){const url=new URL(title);if(url.hostname!=='en.wikipedia.org'||!url.pathname.startsWith('/wiki/'))throw new Error('Use an English Wikipedia article URL or its exact page title.');title=decodeURIComponent(url.pathname.slice(6)).replaceAll('_',' ');}
  if(!title)throw new Error('Enter a Wikipedia draw page title first.');
  const url=new URL('https://en.wikipedia.org/w/api.php');
  for(const[k,v]of Object.entries({origin:'*',action:'query',prop:'revisions',rvprop:'content',rvslots:'main',format:'json',formatversion:'2',titles:title}))url.searchParams.set(k,v);
  const response=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw new Error(`Wikipedia returned ${response.status}. Try the CSV importer.`);
  const json=await response.json();const page=json.query?.pages?.[0],text=page?.revisions?.[0]?.slots?.main?.content;if(!text)throw new Error('No draw found at that page. Check the title or use CSV.');
  const entries=parseWikipediaDraw(text);const quote=(s:string)=>`"${s.replaceAll('"','""')}"`;
  return{entries,errors:validateDraw(entries),csv:'position,name,country,seed,entry_type\n'+entries.map(e=>[e.position,quote(e.name),e.country,e.seed??'',e.entryType??''].join(',')).join('\n'),source:`https://en.wikipedia.org/?curid=${page.pageid}`};
}
