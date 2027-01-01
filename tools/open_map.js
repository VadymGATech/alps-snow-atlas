/* Builds data/openmap.json: which lines on the map belong to each run and lift in a resort's open / closed list.
 *
 *   node tools/open_map.js avoriaz
 *
 * To add a resort: give it a page, a box and (for names that don't match by themselves) aliases in tools/open_map.json,
 * "open_list": true in data/resorts.json, run this, and read what it prints: every "no line" needs an alias or isn't on OpenStreetMap.
 * Resorts not named on the command line keep what they have. Runs come from data/runs.json, so rebuild after ski_runs.py.
 * Lifts and snow parks: OpenStreetMap through Overpass (ODbL), kept in tools/.cache. After a rebuild bump CACHE in sw.js.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), at = (...p) => path.join(ROOT, ...p), json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
for (const f of ['runs.js', 'open.js']) vm.runInThisContext(fs.readFileSync(at(f), 'utf8') + `;globalThis.T = { ...globalThis.T, ${f === 'runs.js' ? 'runLine' : 'openKey, openPlain'} };`);
const { runLine, openKey, openPlain } = T;

const STOP = new Set('de du des d l la le les a au aux the'.split(' '));
// Names match when the same words are left: no accents, articles, plurals, double letters or lift type codes
const words = s => openPlain(s).replace(/([a-z])(\d)/g, '$1 $2').replace(/^(tk|ts|td|tc|tlc|tph|tsd) ?\d* /, '').replace(/^(bleue|snowpark) /, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !STOP.has(w)).map(w => w.replace(/([a-z])\1/g, '$1').replace(/s$/, '')).sort().join(' ');
const COLOUR = { green: 'ne', blue: 'ne', red: 'i', black: 'ax' };

function overpass(id, [w, s, e, n]) {
  const p = at('tools/.cache', `open_${id}.json`);
  if (fs.existsSync(p)) return json(p).elements;
  const bb = `${s},${w},${n},${e}`;
  const q = `[out:json][timeout:60];(way["aerialway"]["aerialway"!~"station|pylon|goods|zip_line"](${bb});way["railway"="funicular"](${bb});way["piste:type"="snow_park"](${bb}););out body geom;`;
  fs.mkdirSync(at('tools/.cache'), { recursive: true });
  for (let k = 0; ; k++) {
    try {
      const b = execFileSync('curl', ['-sSf', '-m', '70', '--data-urlencode', `data=${q}`, 'https://overpass.kumi.systems/api/interpreter'], { maxBuffer: 1e8 }).toString();
      const d = JSON.parse(b);
      if (d.remark) throw new Error(d.remark);
      fs.writeFileSync(p, b);
      return d.elements;
    } catch (err) { if (k === 7) throw err; console.error('  again:', err.message.split('\n')[0]); execFileSync('sleep', [String(3 + k)]); }
  }
}
// Google's polyline encoding, 5 decimals
function encode(line) {
  let out = '', last = [0, 0];
  for (const [x, y] of line) {
    const now = [Math.round(y * 1e5), Math.round(x * 1e5)];
    now.forEach((v, j) => {
      let n = v - last[j]; n = n < 0 ? ~(n << 1) : n << 1;
      for (; n >= 32; n >>= 5) out += String.fromCharCode((32 | (n & 31)) + 63);
      out += String.fromCharCode(n + 63);
    });
    last = now;
  }
  return out;
}

const cfg = json(at('tools/open_map.json')), file = at('data/openmap.json');
const old = fs.existsSync(file) ? json(file) : { resorts: {} }, runs = json(at('data/runs.json')).runs;
(async () => {
for (const id of process.argv.slice(2)) {
  const c = cfg[id], items = await require('./open_fetch.js').readOpen(c.page);
  const inside = l => { const m = l[l.length >> 1]; return m[0] > c.box[0] && m[0] < c.box[2] && m[1] > c.box[1] && m[1] < c.box[3]; };
  const osm = overpass(id, c.box).map(e => ({ i: e.id, n: e.tags.name || '', t: e.tags.aerialway || e.tags.railway || 'park', seats: +e.tags['aerialway:occupancy'] || 0, line: e.geometry.map(p => [p.lon, p.lat]) })).filter(e => e.n && inside(e.line));
  const pool = { run: runs.map(r => ({ i: r.i, n: r.n || '', d: r.d, line: runLine(r.g) })).filter(r => r.n && inside(r.line)), lift: osm.filter(e => e.t !== 'park'), park: osm.filter(e => e.t === 'park') };
  const on = {}, lines = new Map();
  for (const it of items) {
    if (!pool[it.k]) continue;
    const key = openKey(it), alias = c.alias[key];
    let hit = pool[it.k].filter(l => alias ? alias.some(a => openPlain(a) === openPlain(l.n)) : words(l.n) === words(it.n));
    if (!hit.length && alias) hit = pool.run.filter(l => alias.includes(l.n));   // a small park can be drawn as a run
    if (!hit.length) { console.log('no line  ', key); continue; }
    const odd = it.k === 'run' && hit.filter(l => l.d && !COLOUR[it.d]?.includes(l.d));
    console.log(alias ? 'by alias ' : 'by name  ', key, '=', [...new Set(hit.map(l => l.n))].join(', '), odd?.length ? `(check: the map says ${odd.map(l => l.d)}, the list ${it.d})` : '');
    on[key] = hit.map(l => l.i);
    if (it.k !== 'run') for (const l of hit) if (l.t) lines.set(l.i, { i: l.i, t: l.t, ...(l.seats && { seats: l.seats }), g: encode(l.line) });
  }
  const used = new Set(Object.values(on).flat());
  console.log('lifts on the map that the list leaves out:', pool.lift.filter(l => !used.has(l.i)).map(l => l.n).join(', ') || 'none');
  old.resorts[id] = { page: c.page, box: c.box, on, lines: [...lines.values()] };
}
old.what = 'Which map lines belong to each run and lift in a resort\'s open list. on: run ids are those of runs.json, the rest are in lines. Lines © OpenStreetMap contributors (ODbL).';
fs.writeFileSync(file, JSON.stringify(old));
console.log(Math.round(fs.statSync(file).size / 1024), 'KB');
})();
