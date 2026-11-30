import { useEffect, useRef, type ReactNode } from 'react';
import { X, ArrowUpRight, LoaderCircle, Check, LockKeyhole, CloudOff, CircleAlert } from 'lucide-react';
import { gameNow, useGame, type SaveState } from '../lib/store';
import type { PickWindow, Match, Player } from '../../../../packages/engine/src';
import { expectedOpening, lockTime, windowState } from '../../../../packages/engine/src';
const when=(t:number)=>new Date(t).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
/** Exact opening date and time when known; otherwise the latest it can open; otherwise what it waits for. */
export function openingText(win:PickWindow|undefined,matches:Match[],now=gameNow()):string{
  if(!win)return 'Opens after the previous round';
  const o=expectedOpening(win,matches);
  if(!o)return 'Opens as soon as the previous round finishes';
  if(o.exact||o.at<=now)return `Opens ${when(Math.max(o.at,now))}`;
  return `Opens by ${when(o.at)}, sooner if the previous round finishes`;
}

export function TennisBall({size=24,className=''}:{size?:number;className?:string}){return <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true"><circle cx="20" cy="20" r="18" fill="currentColor"/><path d="M5 10c17 5 17 15 8 26M29 4c-8 11-7 21 8 25" stroke="var(--ball-seam, #163c2b)" strokeWidth="1.7"/></svg>;}
export const initials=(name:string)=>name.split(' ').filter(Boolean).map(n=>n[0]).slice(0,2).join('');
const countryCodes:Record<string,string>={ITA:'IT',ESP:'ES',SRB:'RS',USA:'US',GBR:'GB',NOR:'NO',RUS:'RU',AUS:'AU',FRA:'FR',CZE:'CZ',GER:'DE',DEN:'DK',GRE:'GR',CAN:'CA',POL:'PL',ARG:'AR',BUL:'BG',BRA:'BR',BLR:'BY',KAZ:'KZ',CHN:'CN',UKR:'UA',CRO:'HR',TUN:'TN',LAT:'LV',JPN:'JP',SUI:'CH'};
// Windows has no flag emoji: it draws the two letters instead ("RS" for Serbia), which reads like a wrong country. Show no emoji there; the 3-letter code beside it carries the country.
const noFlagEmoji=typeof navigator!=='undefined'&&/Windows/i.test(navigator.userAgent);
export function Flag({country,codeShown=false}:{country:string;codeShown?:boolean}){const code=countryCodes[country];if(noFlagEmoji||!code)return codeShown?null:<span className="flag-code" title={country}>{country}</span>;return <span className="flag" title={country} aria-label={country}>{[...code].map(c=>String.fromCodePoint(127397+c.charCodeAt(0))).join('')}</span>;}
export function Avatar({name,small=false,color=0}:{name:string;small?:boolean;color?:number}){return <span className={`avatar color-${color%5}${small?' small':''}`} aria-hidden="true">{initials(name)}</span>;}
export function Modal({title,subtitle,children,onClose,wide=false}:{title:string;subtitle?:string;children:ReactNode;onClose:()=>void;wide?:boolean}){
  const ref=useRef<HTMLDivElement>(null);const closeRef=useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{const previous=document.activeElement as HTMLElement;const previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';if(!ref.current?.contains(document.activeElement))ref.current?.focus();const handle=(e:KeyboardEvent)=>{if(e.key==='Escape')closeRef.current();if(e.key==='Tab'){const items=ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href],[tabindex="0"]');if(!items?.length)return;const first=items[0],last=items[items.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};document.addEventListener('keydown',handle);return()=>{document.body.style.overflow=previousOverflow;document.removeEventListener('keydown',handle);previous?.focus();};},[]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className={`modal ${wide?'wide':''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" tabIndex={-1} ref={ref}><div className="modal-header"><div><h2 id="modal-title">{title}</h2>{subtitle&&<p>{subtitle}</p>}</div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={20}/></button></div>{children}</div></div>;
}
export function Empty({title,description,children}:{title:string;description:string;children?:ReactNode}){return <div className="empty-state"><TennisBall size={44}/><h3>{title}</h3><p>{description}</p>{children}</div>;}
export function SectionHeader({title,subtitle,action,onAction}:{title:string;subtitle?:string;action?:string;onAction?:()=>void}){return <div className="section-heading"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action&&<button className="text-button" onClick={onAction}>{action}<ArrowUpRight size={16}/></button>}</div>;}
export function SaveBadge({status='saved'}:{status?:SaveState}){const Icon=status==='saving'?LoaderCircle:status==='queued'?CloudOff:status==='failed'?CircleAlert:Check;return <span className={`save-badge ${status}`}><Icon size={12} className={status==='saving'?'spin':''}/>{status==='saving'?'Saving…':status==='queued'?'Waiting to save':status==='failed'?'Not saved':'Saved'}</span>;}
export function Countdown({window:win,matches,now}:{window?:PickWindow;matches:Match[];now:number}){
  if(!win)return <span>Not open yet</span>;
  const status=windowState(win,matches,now);if(status==='locked')return <span className="countdown"><LockKeyhole size={12}/>Picks locked</span>;
  if(status==='closed')return <span>{openingText(win,matches,now)}</span>;
  const end=lockTime(win,matches);if(!end)return <span>Awaiting schedule</span>;
  const diff=Math.max(0,end-now),h=Math.floor(diff/3_600_000),m=Math.floor(diff%3_600_000/60_000),s=Math.floor(diff%60_000/1000);
  return <span className="countdown">{h>=24?`${Math.floor(h/24)}d ${h%24}h`:`${String(h).padStart(2,'0')}h ${String(m).padStart(2,'0')}m ${String(s).padStart(2,'0')}s`}</span>;
}
export function localDate(value:string,timezone:string,options:Intl.DateTimeFormatOptions={month:'short',day:'numeric'}){try{return new Intl.DateTimeFormat('en-US',{...options,timeZone:timezone}).format(new Date(value.length===10?`${value}T12:00:00Z`:value));}catch{return value;}}
export function PlayerName({player,fallback='To be decided'}:{player?:Player;fallback?:string}){return <span>{player&&<Flag country={player.country}/>} {player?.name??fallback}{player?.seed&&<sup className="seed">{player.seed}</sup>}</span>;}
export function useNow(){const{epoch,demo}=useGame();const ref=useRef(gameNow());ref.current=demo?ref.current:Date.now();return{epoch,demo};}
