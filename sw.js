'use strict';
const RELEASE='0.4.0';
const ROOT=new URL(self.registration.scope);
const CACHE='lifebase-release:'+ROOT.pathname+':'+RELEASE;
const ASSETS=['index.html','app-v040.js','cloud-v040.js','style-v040.css','update-v040.js','xv-sunset-v040.jpg','manifest.json','icon-192.png','icon-512.png'];
const url=name=>new URL(name,ROOT).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try{
  const responses=await Promise.all(ASSETS.map(async name=>{const r=await fetch(url(name),{cache:'reload',redirect:'error'});if(!r.ok)throw Error('Asset unavailable: '+name);if(name==='index.html'&&!(await r.clone().text()).includes('name="lifebase-release" content="'+RELEASE+'"'))throw Error('Release mismatch');return [url(name),r]}));
  await Promise.all(responses.map(([key,r])=>cache.put(key,r)));
 }catch(e){await caches.delete(CACHE);throw e}
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{if(event.data?.type==='VERSION'&&event.ports[0])event.ports[0].postMessage({release:RELEASE})});
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==ROOT.origin||!u.pathname.startsWith(ROOT.pathname))return;
 const isEntry=event.request.mode==='navigate'&&(u.pathname===ROOT.pathname||u.pathname===ROOT.pathname+'index.html');
 const asset=ASSETS.find(name=>u.pathname===new URL(name,ROOT).pathname);
 if(!isEntry&&!asset)return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE);const key=url(isEntry?'index.html':asset);return await cache.match(key)||fetch(event.request,{cache:'reload'})})());
});
