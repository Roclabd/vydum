// Cache only Vite's immutable, same-origin build assets. Sessions, prompts,
// drafts, publication URLs and custom sprites must never enter this cache.
const prefix = 'vydum-static-';
const cacheName = prefix + '1';
const isAsset = /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css|woff2|webp|png|svg)$/;
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys()) {
      if(name.startsWith(prefix) && name!==cacheName)await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request = event.request;
  const url = new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||!isAsset.test(url.pathname)||request.headers.has('range'))return;
  event.respondWith((async()=>{
    let cache;
    try {
      cache=await caches.open(cacheName);
      const stored=await cache.match(request);
      if(stored)return stored;
    } catch { /* The browser may disable storage. */ }
    const response=await fetch(request);
    if(cache&&response.ok&&!response.redirected&&response.headers.get('cache-control')?.includes('immutable')){
      try {
        await cache.put(request,response.clone());
        const keys=await cache.keys();
        if(keys.length>80)await Promise.all(keys.slice(0,-80).map(key=>cache.delete(key)));
      } catch { /* A full cache must not block a game. */ }
    }
    return response;
  })());
});
