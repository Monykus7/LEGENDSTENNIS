import{useState}from'react';
import{Clock3}from'lucide-react';
import{Modal}from'./ui';
import{setDeadline}from'../lib/store';
export default function DeadlineEditor({drawId,round,locked}:{drawId:string;round:number;locked:boolean}){
  const[open,setOpen]=useState(false);const[error,setError]=useState('');const[busy,setBusy]=useState(false);
  return <><button className="small-button" disabled={locked} onClick={()=>setOpen(true)}><Clock3 size={12}/>Deadline</button>{open&&<Modal title="Set the pick deadline" subtitle="Use the order of play. The deadline is one minute before the first match." onClose={()=>setOpen(false)}><form className="form" onSubmit={e=>{e.preventDefault();const date=String(new FormData(e.currentTarget).get('deadline'));setBusy(true);setError('');void setDeadline(drawId,round,new Date(date).toISOString()).then(()=>setOpen(false)).catch(e=>setError(e.message)).finally(()=>setBusy(false));}}><label>Lock time (device local time)<input type="datetime-local" name="deadline" required/></label><p className="muted">Publishing a deadline opens picking. Unfinished prior-round matches become placeholders. Locks can never reopen.</p>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy?'Saving…':'Publish deadline'}</button></form></Modal>}</>;
}
