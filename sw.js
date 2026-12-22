// Keeps the app opening fast and lets it install. Recipes always come live from Supabase.
const V='craveworthy-v1';
const SHELL=['/','/index.html','/config.js','/manifest.webmanifest','/icons/icon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open(V).then(x=>x.put(r.mode==='navigate'?'/':r,c)).catch(()=>{});return res}).catch(()=>caches.match(r).then(m=>m||caches.match('/'))));
});
