#!/usr/bin/env node
/* Mirrors the card catalogs from the two Apps Script APIs into static JSON files for the installable apps.
   Writes data/<app>/index.json and data/<app>/sets/<id>.json. Runs weekly in GitHub Actions and on demand.
   Usage: node tools/mirror.js [pokemon|mtg]   (default: both) */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const APPS = {
  pokemon: {
    api: 'https://script.google.com/macros/s/AKfycbyt3aDqemX4i83Zr1yMIBBiioTDCnJz9tHDQ5LuZHPuTCsNoUIrgMrNqo_uMc33ogXJEQ/exec',
    // the index lists eras of sets; exportFamily takes an era code and returns every set in it
    groups: idx => idx.eras.map(e => ({ code: e.code, ids: e.sets.map(s => String(s.id)) })),
    setFile: id => id
  },
  mtg: {
    api: 'https://script.google.com/macros/s/AKfycbyl1mRAYefwCMJqxABU9oDKTHk5mDusGeHyNCw6rZRvtPXIlLR8cCwQ_EABndGwqTyjGg/exec',
    // the index lists families; exportFamily takes a family code and returns its sets keyed by lowercase set code
    groups: idx => idx.families.map(f => ({ code: f.code, ids: f.sets.map(s => String(s.code).toLowerCase()) })),
    setFile: id => id.toLowerCase()
  }
};
async function call(api, action, args, tries = 4) {
  const url = api + '?action=' + action + '&args=' + encodeURIComponent(JSON.stringify(args || []));
  for (let t = 1; t <= tries; t++) {
    try {
      const r = await fetch(url, { redirect: 'follow' });
      const txt = await r.text();
      let o; try { o = JSON.parse(txt); } catch (e) { throw new Error('not JSON (' + r.status + '): ' + txt.slice(0, 120)); }
      if (!o.ok) throw new Error(o.error || 'api error');
      return typeof o.data === 'string' ? JSON.parse(o.data) : o.data;
    } catch (e) {
      if (t === tries) throw e;
      await new Promise(r => setTimeout(r, 1500 * t));
    }
  }
}
function writeIfChanged(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.writeFileSync(file, text); return true;
}
async function mirror(key) {
  const app = APPS[key], dir = path.join(root, 'data', key), t0 = Date.now();
  const idx = await call(app.api, 'exportIndex');
  const groups = app.groups(idx);
  let sets = 0, changed = 0, failed = [];
  for (const g of groups) {
    let fam;
    try { fam = await call(app.api, 'exportFamily', [g.code]); } catch (e) { failed.push(g.code + ': ' + e.message); continue; }
    for (const id of Object.keys(fam.sets || {})) {
      const file = path.join(dir, 'sets', app.setFile(id) + '.json');
      // compact: one row per line keeps diffs readable without bloating the file
      const s = fam.sets[id];
      const text = '{"fields":' + JSON.stringify(s.fields) + ',"rows":[\n' + s.rows.map(r => JSON.stringify(r)).join(',\n') + '\n]}\n';
      if (writeIfChanged(file, text)) changed++;
      sets++;
    }
  }
  const stamp = { generated: idx.generated || new Date().toISOString(), sets, mirrored: new Date().toISOString() };
  writeIfChanged(path.join(dir, 'index.json'), JSON.stringify(Object.assign({}, idx, stamp), null, 1));
  console.log(key + ': ' + groups.length + ' groups, ' + sets + ' set files (' + changed + ' changed) in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s' + (failed.length ? '; FAILED ' + failed.join(' | ') : ''));
  if (failed.length > groups.length / 4) throw new Error(key + ': too many failures, keeping last good mirror');
}
(async () => {
  const which = process.argv[2] ? [process.argv[2]] : Object.keys(APPS);
  let bad = false;
  for (const k of which) { try { await mirror(k); } catch (e) { bad = true; console.error(k + ': ' + e.message); } }
  process.exit(bad ? 1 : 0);
})();
