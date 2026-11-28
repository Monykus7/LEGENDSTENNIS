interface Env { SUPABASE_URL:string;SUPABASE_ANON_KEY:string }
export default {
  async scheduled(_event:unknown,env:Env,ctx:{waitUntil:(promise:Promise<unknown>)=>void}){
    ctx.waitUntil((async()=>{const response=await fetch(`${env.SUPABASE_URL}/rest/v1/tournaments?select=id&limit=1`,{headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:`Bearer ${env.SUPABASE_ANON_KEY}`}});if(!response.ok)throw new Error(`Supabase keep-alive returned ${response.status}`);})());
  },
  fetch(){return new Response('Tennis Legends keep-alive',{headers:{'Content-Type':'text/plain'}});},
};
