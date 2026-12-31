const VERSION = 'ssf-div-v1.0.0';
const SHELL = [
  './', './index.html', './styles.css?v=1', './app.js?v=1', './pdf.js?v=1',
  './pwa.js?v=1', './config.js?v=1', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', e=>{
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).catch(()=>{}));
});
self.addEventListener('activate', e=>{
  e.waitUntil(
    caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==VERSION).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});
self.addEventListener('fetch', e=>{
  const url = new URL(e.request.url);
  if(url.origin.includes('firebasedatabase.app') || url.protocol==='chrome-extension:') return;
  e.respondWith(
    caches.match(e.request).then(cached=>{
      const fetchPromise = fetch(e.request).then(resp=>{
        if(resp && resp.ok && e.request.method==='GET'){
          const copy = resp.clone();
          caches.open(VERSION).then(c=>c.put(e.request, copy));
        }
        return resp;
      }).catch(()=>cached);
      return cached || fetchPromise;
    })
  );
});
