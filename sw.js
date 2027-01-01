// Offline shell: the app's own pages and scripts are kept in a cache made for each deploy and served
// straight from it, so the app opens at once, even with one bar, instead of asking the network first.
// worker/index.js adds the deploy's version to CACHE when it serves this file, so a deploy installs
// the new files as one set, and the next page (or a page opened seconds before) switches to it.
// /api (live forecasts and avalanche data) is never cached here; the pages keep their own last copy.
// Map tiles and map fonts go in a second cache, cache-first, so a tour viewed (or saved with "Save
// this tour's map") at home still draws with no signal on the skin track. The app's own terrain-class
// tiles (/tiles/) go in a third, kept across deploys too (in the shell cache a deploy wiped them):
// bump TERRAIN when tools/terrain_wasatch.py rebuilds them, so phones drop the old ones.
// On GitHub Pages nothing stamps a version in: bump this number with every change so phones update
const CACHE = 'alps-shell-v26';
// Big files that hardly ever change, kept across deploys. Bump STATIC when one of them changes.
const STATIC = 'alps-static-v1';
const TILES = 'alps-tiles-v1';
const TERRAIN = 'alps-terrain-v1';
const TILE_MAX = 4000;           // entries kept (about 80 KB each, so about 320 MB); the oldest go first past this
// The pages can't run without these: a deploy installs with all of them or not at all
const SHELL = [
  './', 'home.css', 'backcountry', 'backcountry.css', 'app.css', 'app.js', 'dem.js', 'tile-worker.js',
  'risk.js', 'runs.js', 'open.js', 'avalanche.js', 'forecast', 'forecast.css', 'forecast.js', 'forecast-data.js', 'snow.js', 'units.js',
  'snowbars.js', 'daytypes.js', 'skis.js', 'theme.js', 'resorts', 'resorts.css', 'resorts.js', 'data/resorts.json', 'data/openmap.json',
];
// Nice to have offline: one missing doesn't stop the update
const EXTRA = [
  'img/days/bluebird.svg', 'img/days/bluebird-pow.svg', 'img/days/choppy.svg', 'img/days/cold.svg', 'img/days/dusting.svg',
  'img/days/flat.svg', 'img/days/flurries.svg', 'img/days/heavy.svg', 'img/days/icy.svg', 'img/days/leftover.svg',
  'img/days/mixed.svg', 'img/days/powder.svg', 'img/days/rain.svg', 'img/days/slush.svg', 'img/days/spring.svg',
  'img/days/storm.svg', 'img/days/sunny.svg', 'img/days/wind.svg',
  'badge.svg', 'manifest.webmanifest', 'icon-192.png',
];
const BASE = new URL('./', location.href).pathname;   // '/' on Cloudflare, '/alps-snow-atlas/' on GitHub Pages
const isTile = u => /^[abc]\.tile\.opentopomap\.org$/.test(u.hostname) || u.hostname === 'server.arcgisonline.com' || u.hostname === 'tiles.opensnowmap.org' || u.hostname === 'tile.waymarkedtrails.org' || u.hostname === 'demotiles.maplibre.org'
  || (u.hostname === 's3.amazonaws.com' && u.pathname.startsWith('/elevation-tiles-prod/'));
const isTerrain = u => u.origin === location.origin && u.pathname.startsWith(BASE + 'tiles/');
const isStatic = p => /^(lib\/|img\/relief\/|data\/(eaws_alps\.geojson|runs\.json)$)/.test(p);

// The site answers a page's .html address with a redirect to its short one (/resorts.html -> /resorts),
// and Safari won't show a page a service worker hands it with a redirect inside ("Response served by
// service worker has redirections"), so the cache keeps a plain copy without it
const bare = async r => new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
const plain = r => r.redirected ? bare(r) : r;

async function install() {
  const had = await caches.has(CACHE), c = await caches.open(CACHE);
  const add = async path => {
    const r = await fetch(path, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    await c.put(path, await plain(r));
  };
  try {
    await Promise.all(SHELL.map(add));
  } catch (e) {
    if (!had) await caches.delete(CACHE);   // no half-filled copy left on the phone
    throw e;
  }
  await Promise.allSettled(EXTRA.map(add));
  // Bring the big files over from the copy before STATIC existed instead of downloading them again
  const s = await caches.open(STATIC);
  for (const k of await caches.keys()) {
    if (!k.startsWith('alps-shell-') || k === CACHE) continue;
    const old = await caches.open(k);
    for (const q of await old.keys()) {
      if (isStatic(new URL(q.url).pathname.slice(BASE.length)) && !await s.match(q)) await old.match(q).then(r => s.put(q, r)).catch(() => {});
    }
  }
  await self.skipWaiting();
}
self.addEventListener('install', e => e.waitUntil(install()));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => ![CACHE, STATIC, TILES, TERRAIN].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())));

const flying = new Map();   // the map and its shading workers ask for the same tile at once: one download for all
let puts = 0;
async function trim(c, max) {
  const keys = await c.keys();
  if (keys.length > max) await Promise.all(keys.slice(0, keys.length - Math.floor(max * 0.9)).map(k => c.delete(k)));
}
// Keep a copy. A full phone must never cost the page the file it just downloaded: make room for next time
async function keep(c, name, req, r) {
  try { await c.put(req, await plain(r)); }
  catch { if (name === TILES) await c.keys().then(k => trim(c, Math.floor(k.length * 0.75))).catch(() => {}); return; }
  // Phones stop an idle worker within a minute, which resets the count, so look on its first save too
  if (name === TILES && puts++ % 300 === 0) await trim(c, TILE_MAX).catch(() => {});
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url), own = u.origin === location.origin;
  const path = own && u.pathname.startsWith(BASE) ? u.pathname.slice(BASE.length) : null;
  if (own ? path == null || path.startsWith('api/') : !isTile(u)) return;
  const name = !own ? TILES : isTerrain(u) ? TERRAIN : isStatic(path) ? STATIC : CACHE;
  // A page's address can carry ?r=verbier etc., and an old link its .html, so a page matches its one
  // saved copy without them; it is handed over as a fresh response so the address bar keeps the address asked for
  const nav = e.request.mode === 'navigate';
  const key = nav ? new URL(BASE + path.replace(/(^|\/)index\.html$|\.html$/, '$1'), location.origin).href : e.request;
  e.respondWith((async () => {
    let c, hit;
    try { c = await caches.open(name); hit = await c.match(key); } catch { /* storage unavailable: the network */ }
    if (hit) return nav ? bare(hit) : hit;
    // no-cache: Pages lets the browser keep a file 10 min, and an old one saved here would stay until the next deploy
    if (!own) {
      let p = flying.get(u.href);
      if (p) return (await p).clone();
      p = fetch(u.href);
      flying.set(u.href, p);
      const first = (async () => { try { return (await p).clone(); } finally { flying.delete(u.href); } })();
      const r = await first;
      if (r.ok && c) e.waitUntil(keep(c, name, key, r.clone()));
      return r;
    }
    const r = await fetch(e.request, nav ? {} : { cache: 'no-cache' });
    if (r.ok && c) e.waitUntil(keep(c, name, key, r.clone()));
    return r;
  })());
});
