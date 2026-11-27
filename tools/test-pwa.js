/* Exercises the built MTG installable page with a mocked network: PIN gate, bootstrap via the API, a set from the static
   mirror, the "rest" of a family from static files, a save via POST with the PIN, and a wrong PIN. */
const fs = require('fs'), path = require('path');
const { JSDOM } = require('/home/claude/pokemon-tracker/node_modules/jsdom');
const fams = [
  { code: 'mh3', name: 'Modern Horizons 3', released: '2024-06-14', icon: '', type: 'draft_innovation', printings: 4, coreNames: 2, sets: [{ code: 'MH3', name: 'Modern Horizons 3', type: 'draft_innovation', count: 3 }, { code: 'M3C', name: 'MH3 Commander', type: 'commander', count: 1 }] },
  { code: 'lea', name: 'Limited Edition Alpha', released: '1993-08-05', icon: '', type: 'core', printings: 2, coreNames: 2, sets: [{ code: 'LEA', name: 'Limited Edition Alpha', type: 'core', count: 2 }] }
];
function v(set, cn, name, rarity, finish, tcg, fam, core, type, colors) { return { display: name + ' | ' + set + ' ' + cn + (finish === 'Nonfoil' ? '' : ' | ' + finish), name, family: fam, set, cn, rarity, treatment: 'Regular', finish, core, tcg, ath: tcg, athDate: '2026-11-13', prev: tcg * 0.9, ck: null, ckbuy: tcg * 0.5, cm: null, manapool: null, tcgUrl: '', type, colors, scryfallId: 'id' + set + cn + finish, finRaw: finish === 'Nonfoil' ? 'nonfoil' : 'foil', cnSort: Number(cn) }; }
const sets = {
  mh3: [v('MH3', '1', 'Ajani, Nacatl Pariah', 'mythic', 'Nonfoil', 12, 'mh3', 1, 'Legendary Creature — Cat Warrior', 'W'), v('MH3', '1', 'Ajani, Nacatl Pariah', 'mythic', 'Foil', 25, 'mh3', 0, 'Legendary Creature — Cat Warrior', 'W'), v('MH3', '2', 'Lightning Bolt', 'rare', 'Nonfoil', 3, 'mh3', 1, 'Instant', 'R')],
  m3c: [v('M3C', '5', 'Ulalek', 'rare', 'Nonfoil', 4, 'mh3', 0, 'Legendary Creature', 'C')],
  lea: [v('LEA', '1', 'Black Lotus', 'rare', 'Nonfoil', 50000, 'lea', 1, 'Artifact', 'C'), v('LEA', '2', 'Island', 'common', 'Nonfoil', 30, 'lea', 1, 'Basic Land — Island', 'U')]
};
const fields = Object.keys(sets.mh3[0]);
const pack = list => JSON.stringify({ fields, rows: list.map(x => fields.map(f => x[f])) });
const inventory = [Object.assign({ qty: 4 }, sets.mh3[2])];
const boot = { families: fams, inventory, sealed: [], valueLog: [['2026-11-13', 100, 5, 50]], lastUpdated: 'Sat Nov 14, 3:00 AM', status: '' };

const html = fs.readFileSync(path.join(__dirname, '..', 'mtg', 'index.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://pbtoau.github.io/card-trackers/mtg/' });
const w = dom.window; w.scrollTo = () => { };
const net = [];
const PIN = '7319';
w.fetch = (url, opts) => {
  opts = opts || {}; const u = String(url); net.push((opts.method || 'GET') + ' ' + u.replace(/args=.*$/, 'args=…').slice(0, 90));
  const reply = (status, body) => Promise.resolve({ ok: status === 200, status, text: () => Promise.resolve(body), json: () => Promise.resolve(JSON.parse(body)) });
  if (u.indexOf('/data/mtg/sets/') >= 0) { const code = u.split('/sets/')[1].split('.json')[0]; return sets[code] ? reply(200, pack(sets[code])) : reply(404, 'nope'); }
  if (u.indexOf('script.google.com') < 0) return reply(404, '');
  let action, args, pin;
  if (opts.method === 'POST') { const b = JSON.parse(opts.body); action = b.action; args = b.args; pin = b.pin; }
  else { const q = new URL(u).searchParams; action = q.get('action'); args = JSON.parse(q.get('args') || '[]'); pin = q.get('pin'); }
  if (pin !== PIN) return reply(200, JSON.stringify({ ok: false, error: 'Wrong PIN' }));
  if (action === 'apiBootstrap') return reply(200, JSON.stringify({ ok: true, data: JSON.stringify(boot) }));
  if (action === 'apiAdd') return reply(200, JSON.stringify({ ok: true, data: JSON.stringify({ qty: 5 }) }));
  if (action === 'apiFamily') return reply(200, JSON.stringify({ ok: true, data: pack(sets[args[0]] || []) }));
  if (action === 'apiSealedFamily') return reply(200, JSON.stringify({ ok: true, data: '[]' }));
  return reply(200, JSON.stringify({ ok: false, error: 'Unknown action ' + action }));
};
w.navigator.serviceWorker = undefined;
for (const sc of [...w.document.querySelectorAll('script')]) w.eval(sc.textContent);
const step = (ms, f) => new Promise(r => setTimeout(() => { f(); r(); }, ms));
const $ = id => w.document.getElementById(id);
(async () => {
  await step(30, () => { console.log('gate shown at start?', $('gate').classList.contains('show'), '| net:', net.length); $('pin').value = '0000'; w.tryPin(); });
  await step(60, () => { console.log('net so far:', net.join(' ; '), '| main:', $('main').textContent.slice(0,60)); console.log('wrong pin -> gate shown again?', $('gate').classList.contains('show'), '| msg:', $('pinerr').textContent); $('pin').value = PIN; w.tryPin(); });
  await step(80, () => { console.log('home tiles:', [...w.document.querySelectorAll('.tile .v')].map(x => x.textContent).slice(0, 2).join(' | '), '| pin saved:', w.localStorage.getItem('mtg_pin') === PIN); w.location.hash = '#set/mh3'; });
  await step(120, () => { console.log('mh3 rows:', w.document.querySelectorAll('#results .row').length, '| from:', net.filter(n => /sets\//.test(n)).join(' ; ')); const row = w.document.querySelector('#results .row'); row.querySelector('.add').onclick({ stopPropagation() { } }); });
  await step(900, () => { console.log('save call:', net.filter(n => /POST/.test(n)).join(' ; ') || 'none'); w.location.hash = '#set/lea'; });
  await step(120, () => { console.log('lea rows:', w.document.querySelectorAll('#results .row').length, '| api fallbacks used:', net.filter(n => /apiFamily/.test(n)).length); });
  await step(10, () => { console.log('all net:', net.join('\n  ')); process.exit(0); });
})();
