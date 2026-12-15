"use strict";
// L'àmbit de registre és la pàgina de camp. El joc públic queda fora.
const versio="cardos-ancoratges-v2";
const pagina=new URL("ancoratges.html",self.location.href);
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(versio).then(cache=>cache.add(new Request(pagina,{cache:"reload"}))).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(noms=>Promise.all(noms.filter(n=>n.startsWith("cardos-ancoratges-v")&&n!==versio).map(n=>caches.delete(n)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.mode!=="navigate"||url.origin!==pagina.origin||url.pathname!==pagina.pathname)return;
  event.respondWith((async()=>{
    const cache=await caches.open(versio);
    try{
      const resposta=await fetch(event.request);
      if(resposta.ok){await cache.put(pagina,resposta.clone());return resposta;}
      return (await cache.match(pagina))||resposta;
    }catch{
      return (await cache.match(pagina))||Response.error();
    }
  })());
});
