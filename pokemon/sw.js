/* Pokémon Collection service worker, build 202611271927 */
var SHELL='shell-202611271927', DATA='data-v1';
var SHELL_FILES=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
self.addEventListener('install', function(e){ e.waitUntil(caches.open(SHELL).then(function(c){ return Promise.all(SHELL_FILES.map(function(f){ return c.add(f).catch(function(){}); })); }).then(function(){ return self.skipWaiting(); })); });
self.addEventListener('activate', function(e){ e.waitUntil(caches.keys().then(function(keys){ return Promise.all(keys.filter(function(k){ return k.indexOf('shell-')===0 && k!==SHELL; }).map(function(k){ return caches.delete(k); })); }).then(function(){ return self.clients.claim(); })); });
self.addEventListener('fetch', function(e){
  var url=new URL(e.request.url);
  if(url.origin!==location.origin || e.request.method!=='GET') return;           // the sheet's API is never cached here
  if(url.pathname.indexOf('/data/')>=0){
    // catalog files: network first (they change weekly), cached copy when offline
    e.respondWith(fetch(e.request).then(function(r){ if(r.ok){ var copy=r.clone(); caches.open(DATA).then(function(c){ c.put(e.request, copy); }); } return r; })
      .catch(function(){ return caches.match(e.request); }));
    return;
  }
  // the app shell: cached copy first, network to fill gaps
  e.respondWith(caches.match(e.request, {ignoreSearch:true}).then(function(r){ return r || fetch(e.request); }));
});
