/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any[] };
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));
// Activate a new version only when the user taps Refresh in the app (sent by registerSW's update()).
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')void self.skipWaiting();});
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  let payload={title:'Tennis Legends',body:'Your next round awaits.',url:'/'};
  try{payload={...payload,...event.data?.json()};}catch{payload.body=event.data?.text()??payload.body;}
  const url=new URL(payload.url,self.location.origin);if(url.origin!==self.location.origin)payload.url='/';
  event.waitUntil(self.registration.showNotification(payload.title,{body:payload.body,icon:'/icon-192.png',badge:'/icon-192.png',data:{url:payload.url}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=clients[0];if(client){await client.focus();client.postMessage({type:'OPEN_NOTIFICATION',url:event.notification.data?.url??'/'});}else await self.clients.openWindow(event.notification.data?.url??'/');})());
});
