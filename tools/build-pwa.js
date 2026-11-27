#!/usr/bin/env node
/* Builds the installable web apps from the Apps Script page sources.
   Usage: node tools/build-pwa.js <pokemon page.html> <mtg page.html>
   Output: pokemon/ and mtg/ (index.html, sw.js, manifest.webmanifest, icons). */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const root = path.join(__dirname, '..');
const [pokeSrc, mtgSrc] = process.argv.slice(2);
if (!pokeSrc || !mtgSrc) { console.error('usage: build-pwa.js <pokemon page.html> <mtg page.html>'); process.exit(1); }
const VERSION = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const APPS = {
  pokemon: {
    src: pokeSrc, name: 'Pokémon Collection', short: 'Pokémon', color: '#e3350d', pinKey: 'pk_pin', pinInArgs: true,
    api: 'https://script.google.com/macros/s/AKfycbyt3aDqemX4i83Zr1yMIBBiioTDCnJz9tHDQ5LuZHPuTCsNoUIrgMrNqo_uMc33ogXJEQ/exec',
    writes: ['apiAdd', 'apiAddMany', 'apiSetQty', 'apiAddSealed', 'apiSetSealedPaid'],
    patches: [
      // a set comes from the static mirror first, the sheet second
      ["    return run('apiSet', id).then(function(json){",
       "    return staticJson('sets/'+id+'.json').catch(function(){ return run('apiSet', id); }).then(function(json){"]
    ]
  },
  mtg: {
    src: mtgSrc, name: 'MTG Collection', short: 'MTG', color: '#14213d', pinKey: 'mtg_pin', pinInArgs: false,
    api: 'https://script.google.com/macros/s/AKfycbyl1mRAYefwCMJqxABU9oDKTHk5mDusGeHyNCw6rZRvtPXIlLR8cCwQ_EABndGwqTyjGg/exec',
    writes: ['apiAdd', 'apiSetQty', 'apiAddSealed', 'apiSetSealedPaid'],
    patches: [
      ["  return run('apiFamily', code, 'main').then(function(json){",
       "  return staticJson('sets/'+code+'.json').catch(function(){ return run('apiFamily', code, 'main'); }).then(function(json){"],
      ["    return run('apiFamily', code, 'rest').then(function(j){ return JSON.parse(j); });",
       "    return staticRest(code).catch(function(){ return run('apiFamily', code, 'rest').then(function(j){ return JSON.parse(j); }); });"],
      // the page's start: ask for the PIN first
      ["\nload();\n</script>", "\nstartApp();\n</script>"]
    ]
  }
};

const GATE_CSS = `
  .gate { position:fixed; inset:0; background:var(--bg,#f6f7fb); z-index:60; display:none; align-items:center; justify-content:center; padding:20px; }
  .gate.show { display:flex; }
  .gatebox { background:#fff; border-radius:16px; padding:28px 22px; width:100%; max-width:360px; text-align:center; box-shadow:0 8px 30px rgba(0,0,0,.12); }
  .gatebox h1 { margin:0 0 6px; font-size:20px; }
  .gatebox p { margin:0 0 16px; color:#6b7280; }
  .gatebox input { width:100%; font-size:28px; letter-spacing:10px; text-align:center; padding:10px; border:1px solid #e5e7eb; border-radius:10px; margin-bottom:12px; }
  .gatebox button { width:100%; font-size:16px; padding:12px; border:0; border-radius:10px; background:#14213d; color:#fff; font-weight:600; }
  .gatebox .err { color:#b91c1c; min-height:20px; margin-top:8px; font-size:13px; }
`;
const GATE_HTML = `<div class="gate" id="gate"><div class="gatebox">
  <h1>MTG Collection</h1>
  <p>Enter the PIN to open the collection.</p>
  <input id="pin" inputmode="numeric" autocomplete="off" placeholder="····">
  <button id="pingo">Open</button>
  <div class="err" id="pinerr"></div>
</div></div>
`;
const GATE_JS = `
/* ---------- PIN gate ---------- */
function showGate(err){ $('gate').classList.add('show'); $('pinerr').textContent=err||''; setTimeout(function(){ try{ $('pin').focus(); }catch(e){} },50); }
function tryPin(){ var p=$('pin').value.trim(); if(!p) return; S.pin=p; S.typedPin=true; try{ localStorage.setItem(PIN_KEY,p); }catch(e){} $('gate').classList.remove('show'); load(); }
function storeClear(){ try{ Object.keys(localStorage).forEach(function(k){ if(k.indexOf(STORE)===0) localStorage.removeItem(k); }); }catch(e){} }
function pinExpired(){ S.pin=''; try{ localStorage.removeItem(PIN_KEY); }catch(x){} S.fam={}; storeClear(); showGate('That PIN is not right. Try again.'); }
$('pingo').onclick=tryPin; $('pin').addEventListener('keydown', function(e){ if(e.key==='Enter') tryPin(); });
function startApp(){ var p=''; try{ p=localStorage.getItem(PIN_KEY)||''; }catch(e){} if(p){ S.pin=p; load(); } else showGate(''); }
`;

function clientJs(app, key) {
  return `
/* ---------- API client (installable app) ---------- */
var API_URL=${JSON.stringify(app.api)}, PIN_KEY=${JSON.stringify(app.pinKey)}, DATA_BASE='../data/${key}/', APP_VERSION=${JSON.stringify(VERSION)};
var API_WRITES=${JSON.stringify(Object.fromEntries(app.writes.map(w => [w, 1])))};
function apiCall(fn, args, write){
  var pin=S.pin||'';
  var p = write
    ? fetch(API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body: JSON.stringify({action:fn, args:args, pin:pin}), redirect:'follow'})
    : fetch(API_URL+'?action='+encodeURIComponent(fn)+'&pin='+encodeURIComponent(pin)+'&args='+encodeURIComponent(JSON.stringify(args)), {redirect:'follow'});
  return p.then(function(r){ return r.json(); }).then(function(o){
    if(!o || !o.ok){ var msg=o && o.error ? o.error : 'No reply from the sheet'; if(/Wrong PIN/i.test(msg) && typeof pinExpired==='function') pinExpired(); throw new Error(msg); }
    return o.data;
  });
}
function run(fn){ var args=[].slice.call(arguments,1); ${app.pinInArgs ? 'args=[S.pin].concat(args);' : ''} return apiCall(fn, args, !!API_WRITES[fn]); }
/* static mirror of the catalog (published weekly to this site); any miss falls back to the sheet */
function staticJson(rel){ return fetch(DATA_BASE+rel, {cache:'no-cache'}).then(function(r){ if(!r.ok) throw new Error('no static copy'); return r.text(); }); }
function staticRest(code){
  var f=famById(code); if(!f) return Promise.reject(new Error('no family'));
  var others=f.sets.map(function(s){ return String(s.code).toLowerCase(); }).filter(function(c){ return c!==code; });
  return Promise.all(others.map(function(c){ return staticJson('sets/'+c+'.json').then(function(t){ return JSON.parse(t); }); }))
    .then(function(parts){ var out={fields: parts.length?parts[0].fields:[], rows:[]}; parts.forEach(function(p){ out.rows=out.rows.concat(p.rows); }); return out; });
}
if(navigator.serviceWorker){ window.addEventListener('load', function(){ navigator.serviceWorker.register('./sw.js').catch(function(){}); }); }
`;
}

function build(key) {
  const app = APPS[key];
  let html = fs.readFileSync(app.src, 'utf8');
  // head additions
  const head = `<link rel="manifest" href="./manifest.webmanifest">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="${app.short}">
<link rel="apple-touch-icon" href="./apple-touch-icon.png">
<link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png">
`;
  html = html.replace('<title>', head + '<title>');
  // replace the google.script.run bridge
  const runRe = /\nfunction run\(fn\)\{[^\n]*\n/;
  if (!runRe.test(html)) throw new Error(key + ': run() not found');
  html = html.replace(runRe, '\n' + clientJs(app, key));
  if (key === 'mtg') {
    html = html.replace('</style>', GATE_CSS + '</style>');
    html = html.replace('<body>\n', '<body>\n' + GATE_HTML);
    html = html.replace('\nload();\n</script>', '\n' + GATE_JS + '\nload();\n</script>');
  }
  for (const [a, b] of app.patches) {
    if (html.split(a).length !== 2) throw new Error(key + ': patch target not unique: ' + a.slice(0, 60));
    html = html.replace(a, b);
  }
  if (/google\.script\.run/.test(html)) throw new Error(key + ': google.script.run still referenced');
  const dir = path.join(root, key);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  fs.writeFileSync(path.join(dir, 'manifest.webmanifest'), JSON.stringify({
    name: app.name, short_name: app.short, start_url: './', scope: './', display: 'standalone', background_color: '#ffffff', theme_color: app.color,
    icons: [{ src: './icon-192.png', sizes: '192x192', type: 'image/png' }, { src: './icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }]
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'sw.js'), `/* ${app.name} service worker, build ${VERSION} */
var SHELL='shell-${VERSION}', DATA='data-v1';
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
`);
  console.log(key, 'built', (html.length / 1024).toFixed(0) + ' KB, gzip ' + (zlib.gzipSync(html).length / 1024).toFixed(0) + ' KB');
}
build('pokemon'); build('mtg');
