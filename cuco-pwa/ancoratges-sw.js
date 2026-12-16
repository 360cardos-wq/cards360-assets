"use strict";

// L’àmbit del registre és ancoratges.html. El joc i la resta d’activitats queden fora.
const prefix="cardos-ancoratges-v";
const versio=6;
const nomCache=prefix+versio;
const pagina=new URL("ancoratges.html",self.location.href);
const estil=new URL("../campirme-pwa/styles.css",pagina);
const motor=new URL("../engine/illusion-engine.js",pagina);
const recursos=[pagina,estil,motor];

self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(nomCache);
    await cache.addAll(recursos.map(url=>new Request(url,{cache:"reload"})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    const noms=await caches.keys();
    await Promise.all(noms.filter(nom=>nom.startsWith(prefix)&&nom!==nomCache).map(nom=>caches.delete(nom)));
    await self.clients.claim();
  })());
});

self.addEventListener("message",event=>{
  if (event.data==="ancoratges:versio") event.ports[0]?.postMessage(versio);
});

async function ambReserva(request,clau) {
  const cache=await caches.open(nomCache);
  const control=new AbortController();
  const limit=setTimeout(()=>control.abort(),2500);
  try {
    const resposta=await fetch(request,{signal:control.signal,cache:"no-cache"});
    if (!resposta.ok) return await cache.match(clau)||resposta;
    try {await cache.put(clau,resposta.clone());} catch {}
    return resposta;
  } catch {
    return await cache.match(clau)||Response.error();
  } finally {clearTimeout(limit);}
}

self.addEventListener("fetch",event=>{
  if (event.request.method!=="GET") return;
  const url=new URL(event.request.url);
  if (url.origin!==pagina.origin) return;
  if (event.request.mode==="navigate" && url.pathname===pagina.pathname) {
    event.respondWith(ambReserva(event.request,pagina));
  } else if (event.request.destination==="style" && url.pathname===estil.pathname) {
    event.respondWith(ambReserva(event.request,estil));
  } else if (event.request.destination==="script" && url.pathname===motor.pathname) {
    event.respondWith(ambReserva(event.request,motor));
  }
});
