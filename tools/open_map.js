/* Builds data/openmap.json: which lines on the map belong to each run and lift in a resort's open / closed list.
 *
 *   node tools/open_map.js [avoriaz …]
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

const STOP = new Set(('de du des d l la le les a au aux the i partie piste express telesiege teleski telecabine tapis corde snowpark ' +
  'bleue bleu rouge noire noir verte vert black superieure superieur inferieure inferieur intermediaire haut haute bas basse').split(' '));
// Names match when the same words are left: no accents, articles, plurals, double letters, colours, "upper" and "lower", or lift type codes
const words = s => openPlain(s).replace(/^\d+ (?!glisse)/, '').replace(/^piste \w ?\//, '').replace(/([a-z])(\d)/g, '$1 $2').replace(/^(tk|ts|td|tc|tlc|tph|tsd|tsf) ?\d* /, '').replace(/\bii\b/, '2')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !STOP.has(w)).map(w => w.replace(/([a-z])\1/g, '$1').replace(/[sx]$/, '')).sort().join(' ');
const COLOUR = { green: 'ne', blue: 'ne', red: 'i', black: 'ax' };
const BELOW = [/superieure?|haute?\b/, /intermediaire/, /inferieure?|basse?\b/], level = it => BELOW.findIndex(r => r.test(openPlain(it.n)));
// how many letters apart
function apart(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c; }
  return p[b.length];
}

function overpass([w, s, e, n]) {
  const p = at('tools/.cache', `open_${[w, s, e, n].join('_')}.json`);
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
const all = Object.values(cfg).map(c => c.box), area = [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...all.map(b => b[i])));
const osm = overpass(area).map(e => ({ i: e.id, n: e.tags.name || '', t: e.tags.aerialway || e.tags.railway || 'park', seats: +e.tags['aerialway:occupancy'] || 0, line: e.geometry.map(p => [p.lon, p.lat]) })).filter(e => e.n);
(async () => {
const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cfg);
const lists = await Promise.all(ids.map(id => require('./open_fetch.js').readOpen(cfg[id].page)));
for (const [n, id] of ids.entries()) {
  const c = cfg[id], items = lists[n];
  const inside = l => { const m = l.line[l.line.length >> 1]; return m[0] > c.box[0] && m[0] < c.box[2] && m[1] > c.box[1] && m[1] < c.box[3]; };
  const pool = { run: runs.map(r => ({ i: r.i, n: r.n || '', d: r.d, top: r.z[0], line: runLine(r.g) })).filter(r => r.n && inside(r)), lift: osm.filter(e => e.t !== 'park' && inside(e)), park: osm.filter(e => e.t === 'park' && inside(e)) };
  const on = {}, lines = new Map();
  console.log('\n##', id);
  const carpet = it => /tapis|fil.?neige/i.test(it.n);
  const find = it => {
    const alias = c.alias[openKey(it)], w = words(it.n), P = pool[it.k];
    if (alias) { const f = l => alias.some(a => openPlain(a) === openPlain(l.n)); return [P.filter(f).length ? P.filter(f) : pool.run.filter(f), 'by alias ']; }   // a small park can be drawn as a run
    if (!w) return [[], ''];
    const fits = l => it.k !== 'lift' || carpet(it) === (l.t === 'magic_carpet') || !P.some(o => o !== l && words(o.n) === words(l.n));
    const same = P.filter(l => words(l.n) === w && fits(l));
    return same.length ? [same, 'by name  '] : [w.length > 5 ? P.filter(l => !/\d/.test(w + l.n) && apart(words(l.n), w) <= (w.length > 9 ? 2 : 1)) : [], 'by guess '];
  };
  for (const it of items) {
    if (!pool[it.k]) continue;
    const key = openKey(it);
    let [hit, how] = find(it);
    if (it.k === 'run' && how !== 'by alias ') {
      // the same name in several colours: each takes the lines of its own colour
      const kin = items.filter(o => o.k === 'run' && words(o.n) === words(it.n));
      if (new Set(kin.map(o => COLOUR[o.d])).size > 1) hit = hit.filter(l => COLOUR[it.d]?.includes(l.d));
      // upper and lower parts: told apart by height when there is one line for each, else they share the lines
      const parts = kin.filter(o => o.d === it.d && level(o) >= 0).sort((a, b) => level(a) - level(b));
      if (parts.length > 1 && parts.length === hit.length && parts.includes(it)) hit = [hit.sort((a, b) => b.top - a.top)[parts.indexOf(it)]];
    }
    if (it.k === 'run' && hit.some(l => COLOUR[it.d]?.includes(l.d))) hit = hit.filter(l => COLOUR[it.d]?.includes(l.d));   // better unmarked than marked wrong
    if (!hit.length) { console.log('no line  ', key, it.d); continue; }
    const odd = it.k === 'run' && hit.filter(l => l.d && !COLOUR[it.d]?.includes(l.d));
    if (how !== 'by name  ' || odd?.length || process.env.ALL) console.log(how, key, '=', [...new Set(hit.map(l => l.n))].join(', '), odd?.length ? `(check: the map says ${odd.map(l => l.d)}, the list ${it.d})` : '');
    on[key] = [...new Set([...(on[key] || []), ...hit.map(l => l.i)])];
    for (const l of hit) if (l.t) lines.set(l.i, { i: l.i, t: l.t, ...(l.seats && { seats: l.seats }), g: encode(l.line) });
  }
  const used = new Set(Object.values(on).flat());
  console.log('left out by the list: lifts', pool.lift.filter(l => !used.has(l.i)).map(l => l.n).join(', '), '| runs', [...new Set(pool.run.filter(l => !used.has(l.i)).map(l => l.n + ':' + l.d))].join(', '));
  old.resorts[id] = { name: c.name, area: c.area, covers: c.covers, page: c.page, box: c.box, on, lines: [...lines.values()] };
}
old.what = 'Which map lines belong to each run and lift in a resort\'s open list. on: run ids are those of runs.json, the rest are in lines. Lines © OpenStreetMap contributors (ODbL).';
fs.writeFileSync(file, JSON.stringify(old));
console.log(Math.round(fs.statSync(file).size / 1024), 'KB');
})();
