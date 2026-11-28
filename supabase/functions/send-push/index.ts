import webpush from 'npm:web-push@3.6.7';
import { db,json,jobAuthorized,checked } from '../_shared/http.ts';

Deno.serve(async(req)=>{
  if(req.method!=='POST'||!jobAuthorized(req))return json({error:'Unauthorized'},401);
  const publicKey=Deno.env.get('VAPID_PUBLIC_KEY'),privateKey=Deno.env.get('VAPID_PRIVATE_KEY'),subject=Deno.env.get('VAPID_SUBJECT');
  if(!publicKey||!privateKey||!subject)return json({error:'VAPID keys and contact subject are not configured'},503);
  webpush.setVapidDetails(subject,publicKey,privateKey);const client=db();let delivered=0;
  try{
    const queue=await checked(client.from('notification_outbox').select('*').is('delivered_at',null).lt('attempts',5).order('created_at').limit(50));
    for(const entry of queue){
      const subscriptions=await checked(client.from('push_subscriptions').select('*').eq('user_id',entry.user_id));let failed=false;
      for(const sub of subscriptions){
        const isReminder=/^(reminder|open)-/.test(entry.dedupe_key);const isResult=entry.dedupe_key.startsWith('result-');
        if(isReminder&&sub.prefs?.lockReminders===false||isResult&&sub.prefs?.results===false)continue;
        // No private-network endpoints: subscriptions must be standard public HTTPS push services.
        const endpoint=new URL(sub.endpoint);const approved=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','wns.windows.com'];
        if(endpoint.protocol!=='https:'||!approved.some(host=>endpoint.hostname===host||endpoint.hostname.endsWith(`.${host}`))){failed=true;continue;}
        try{await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},JSON.stringify({title:entry.title,body:entry.body,url:entry.url}),{TTL:3600,timeout:10000});delivered++;}
        catch(error){const status=(error as any).statusCode;if(status===404||status===410)await client.from('push_subscriptions').delete().eq('endpoint',sub.endpoint);else failed=true;}
      }
      // Keep notifications pending if the user has no registered device yet.
      await checked(client.from('notification_outbox').update({attempts:entry.attempts+1,delivered_at:!failed&&subscriptions.length?new Date().toISOString():null,error:failed?'Push provider delivery failed':subscriptions.length?null:'No registered device'}).eq('id',entry.id));
    }
    return json({delivered});
  }catch(error){return json({error:error instanceof Error?error.message:'Push failed'},500);}
});
