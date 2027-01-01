/* What's open now, on the 3D map: each run and lift coloured by the resort's own open / closed list.
 * The list names runs and lifts; data/openmap.json (tools/open_map.js) says which lines on the map those are.
 * A resort takes part when it has an entry there. The top half is plain text work (tools/test_open.js).
 */
'use strict';

const OPEN_STALE = 20 * 60e3;       // ask again after this long
const OPEN_OLD = 90 * 60e3;           // past this the colours are marked as old

// The lists, refreshed by .github/workflows/open-status.yml: the resort's own site can't be read from another page
const OPEN_FEED = 'https://raw.githubusercontent.com/vadymgatech/alps-snow-atlas/live/';

const openPlain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
// How a listed run or lift is looked up: its kind and plain name, "run|la crete"
const openKey = it => `${it.k}|${openPlain(it.n)}`;
// The list writes "Td4 mossettes" and "1 glisse"; the map shows "Mossettes"
function openName(it) {
  let n = it.k === 'lift' ? it.n.replace(/^(tk|ts|td|tc|tlc|tph|tsd)\s?\d*\s+/i, '') : it.n;
  if (it.k === 'link') n = n.replace(/\s*-\s*/, ' – ').replace(/\p{L}[\p{L}']*/gu, w => /^(via|les|la|le|secteur)$/i.test(w) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1));
  n = n.replace(/\b(chatel)\b/i, 'Châtel').replace(/\bcubore\b/i, 'Cuboré');
  return n[0].toUpperCase() + n.slice(1);
}
const openCount = (items, k) => { const l = items.filter(i => i.k === k); return [l.filter(i => i.s === 'open').length, l.length]; };

async function openFetch(id, c) {
  const r = await fetch(`${OPEN_FEED}${id}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

/* ---------- map and card (not in the tests) ---------- */
if (typeof map !== 'undefined') (async () => {
  const btn = document.getElementById('open-btn'), card = document.getElementById('open-card');
  let cfg;
  try { const r = await fetch('data/openmap.json'); if (!r.ok) throw new Error(r.status); cfg = (await r.json()).resorts; } catch { return; }
  const WORD = { open: 'Open', soon: 'Not open yet', closed: 'Closed' }, ICO = { open: '✓', soon: '◷', closed: '✕' };
  const RUN_COLOUR = { green: '#2f9e44', blue: '#1c6fd6', red: '#d9262e', black: '#15171a' };
  const esc1 = s => esc(s), q = new URLSearchParams(location.search);
  const S = { on: false, id: null, got: null, byLine: new Map(), lifts: null, more: false };

  const near = () => { const c = map.getCenter(); return map.getZoom() > 10.5 && Object.keys(cfg).find(id => { const b = cfg[id].box; return c.lng > b[0] - .03 && c.lng < b[2] + .03 && c.lat > b[1] - .02 && c.lat < b[3] + .02; }); };
  const place = () => { btn.hidden = !S.on && !near(); };

  /* ----- the drawing ----- */
  const images = () => {
    const mk = (name, w, draw) => { if (map.hasImage(name)) return; const c = document.createElement('canvas'); c.width = c.height = w * 2; const g = c.getContext('2d'); g.scale(2, 2); g.lineCap = g.lineJoin = 'round'; draw(g); map.addImage(name, g.getImageData(0, 0, w * 2, w * 2), { pixelRatio: 2 }); };
    const stroke = (g, c, w, pts) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (const [i, p] of pts.entries()) i % 2 ? g.lineTo(...p) : g.moveTo(...p); g.stroke(); };
    mk('open-x', 18, g => { g.fillStyle = '#c5161d'; g.beginPath(); g.arc(9, 9, 8, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); stroke(g, '#fff', 2.4, [[6, 6], [12, 12], [12, 6], [6, 12]]); });
    mk('open-chev', 14, g => stroke(g, '#fff', 2.4, [[5, 3], [9, 7], [9, 7], [5, 11]]));
  };
  const LAYERS = ['open-dim', 'open-case', 'open-closed', 'open-run', 'open-soon', 'open-chev', 'open-x', 'open-label', 'open-lift-hit'];
  function layers() {
    if (map.getLayer('open-case')) return;
    images();
    map.addSource('open', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Lifts © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' });
    const top = map.getLayer('run-pick-case') ? 'run-pick-case' : undefined, round = { 'line-join': 'round', 'line-cap': 'round' };
    const W = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, a, 16, b], is = s => ['==', ['get', 's'], s], lift = ['==', ['get', 'k'], 'lift'];
    // open: solid, in the run's own colour on white (lifts bright on dark); closed: thin and grey under red crosses
    map.addLayer({ id: 'open-dim', type: 'line', source: 'open', filter: is('closed'), layout: round, paint: { 'line-color': '#15181d', 'line-width': W(4, 10), 'line-opacity': 0.75 } }, top);
    map.addLayer({ id: 'open-case', type: 'line', source: 'open', filter: ['!', is('closed')], layout: round, paint: { 'line-color': ['case', is('soon'), '#ffb020', lift, '#06121c', '#ffffff'], 'line-width': W(5, 13) } }, top);
    map.addLayer({ id: 'open-closed', type: 'line', source: 'open', filter: is('closed'), paint: { 'line-color': '#c3c8d0', 'line-width': W(2, 5), 'line-dasharray': [1.4, 1.4] } }, top);
    map.addLayer({ id: 'open-run', type: 'line', source: 'open', filter: is('open'), layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': W(3, 8) } }, top);
    map.addLayer({ id: 'open-soon', type: 'line', source: 'open', filter: is('soon'), paint: { 'line-color': ['get', 'c'], 'line-width': W(2.5, 7), 'line-dasharray': [1.6, 1.2] } }, top);
    map.addLayer({ id: 'open-chev', type: 'symbol', source: 'open', minzoom: 13, filter: is('open'), layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'open-chev', 'icon-size': W(0.5, 0.95), 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } }, top);
    map.addLayer({ id: 'open-x', type: 'symbol', source: 'open', filter: is('closed'), layout: { 'symbol-placement': 'line-center', 'icon-image': 'open-x', 'icon-size': W(0.6, 1.1), 'icon-rotation-alignment': 'viewport', 'icon-allow-overlap': true, 'icon-ignore-placement': true } }, top);
    map.addLayer({ id: 'open-label', type: 'symbol', source: 'open', minzoom: 12.6, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'n'], 'text-font': ['Open Sans Semibold'], 'text-size': W(11, 14), 'text-offset': [0, -0.95], 'text-max-angle': 35 }, paint: { 'text-color': ['case', is('closed'), '#ffb4b4', is('soon'), '#ffd98a', '#ffffff'], 'text-halo-color': '#06121c', 'text-halo-width': 1.8 } }, top);
    map.addLayer({ id: 'open-lift-hit', type: 'line', source: 'open', filter: lift, paint: { 'line-color': '#000', 'line-width': 20, 'line-opacity': 0 } }, top);
  }
  async function paint() {
    const c = cfg[S.id], feats = [];
    S.byLine = new Map();
    if (S.got) {
      const runs = new Map((await globalThis.skiRuns).map(r => [r.i, r.line])), own = new Map(c.lines.map(l => [l.i, l]));
      for (const it of S.got.items) {
        it.ids = c.on[openKey(it)] || [];
        for (const i of it.ids) {
          const line = runs.get(i) || (own.get(i) && runLine(own.get(i).g));
          if (!line) continue;
          it.at ||= []; it.at.push(line);
          S.byLine.set(i, it);
          feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: { i, k: it.k, s: it.s, n: openName(it), c: it.k === 'lift' ? '#2ee6ff' : it.k === 'park' ? '#e8a100' : RUN_COLOUR[it.d] || '#7a8694' } });
        }
      }
    }
    // the plain piste picture would show every run in full colour, closed ones too
    map.getSource('open').setData({ type: 'FeatureCollection', features: feats });
    map.setPaintProperty('pistes', 'raster-opacity', S.on && feats.length ? 0.3 : 1);
  }

  /* ----- the card ----- */
  const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const row = it => { const n = S.got.items.indexOf(it); return `<li><button type="button" data-n="${n}"${it.at ? '' : ' disabled'}><i class="op-${it.s}" aria-label="${WORD[it.s]}">${ICO[it.s]}</i>${it.k === 'run' ? `<u style="background:${RUN_COLOUR[it.d] || '#7a8694'}"></u>` : ''}<span>${esc1(openName(it))}</span><em>${it.at || it.k === 'link' ? esc1(it.h || '') : 'not on the map'}</em></button></li>`; };
  function draw() {
    const g = S.got, name = allResorts?.find(r => r.id === S.id)?.name || S.id, page = esc1(cfg[S.id].page);
    const old = g && Date.now() - g.at > OPEN_OLD;
    const head = `<header><div><h2>${esc1(name)}</h2><small class="${old || S.failed ? 'op-old' : ''}">${S.busy ? 'Checking…' : g ? `${old ? 'Old list, from' : S.failed ? 'No connection. List from' : 'Resort list,'} ${old ? ago(g.at) : clock(g.at)}` : 'The resort’s list didn’t load'}</small></div>
      <button type="button" class="icon-btn" data-act="close" aria-label="Close">${ICON.close}</button></header>`;
    if (!g) { card.innerHTML = `${head}${S.busy ? '' : `<p class="op-note"><button type="button" data-act="again">Try again</button> <a href="${page}" target="_blank" rel="noopener">Open the resort’s page</a></p>`}`; return; }
    const [lo, ln] = openCount(g.items, 'lift'), [ro, rn] = openCount(g.items, 'run');
    const areas = [...new Set(g.items.map(i => i.a))], rank = { open: 0, soon: 1, closed: 2 };
    const links = g.items.filter(i => i.k === 'link').sort((a, b) => rank[a.s] - rank[b.s]);
    card.innerHTML = `${head}
      <div class="op-sum"><span><b>${lo}</b>/${ln} lifts</span><span><b>${ro}</b>/${rn} runs</span><button type="button" data-act="more" aria-expanded="${S.more}">${S.more ? 'Hide list' : 'Show list'}</button></div>
      <div class="op-key"><span><i class="k-run"></i>Open run</span><span><i class="k-lift"></i>Open lift</span><span><i class="k-soon"></i>Not open yet</span><span><i class="op-closed">✕</i>Closed</span></div>
      ${S.more ? `<div class="op-list">${links.length ? `<h3>Ways to the next resorts</h3><ul>${links.map(row).join('')}</ul>` : ''}
        ${areas.map(a => { const l = g.items.filter(i => i.a === a && i.k !== 'link'); return `<h3>${esc1(a)} <small>${l.filter(i => i.s === 'open').length} of ${l.length} open</small></h3><ul>${['lift', 'run', 'park', 'tour'].flatMap(k => l.filter(i => i.k === k).sort((x, y) => rank[x.s] - rank[y.s])).map(row).join('')}</ul>`; }).join('')}
        <p class="op-note">From <a href="${page}" target="_blank" rel="noopener">the resort’s own list</a>. Signs and ropes on the mountain come first.</p></div>` : ''}`;
  }
  card.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'close') hide();
    else if (b.dataset.act === 'more') { S.more = !S.more; draw(); }
    else if (b.dataset.act === 'again') load();
    else if (b.dataset.n) { S.more = innerWidth >= 900; draw(); fly(S.got.items[b.dataset.n]); }
  });
  const fitTo = (pts, opt) => { const b = new maplibregl.LngLatBounds(); pts.forEach(p => b.extend(p)); map.fitBounds(b, { padding: innerWidth < 900 ? { top: 90, left: 16, right: 16, bottom: 160 } : { top: 80, left: 440, right: 90, bottom: 60 }, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 800, ...opt }); };
  let pop;
  function tell(it, at) {
    pop?.remove();
    pop = new maplibregl.Popup({ closeButton: false, className: 'open-pop', offset: 12 }).setLngLat(at).setHTML(`<b>${esc1(openName(it))}</b><span class="op-${it.s}">${WORD[it.s]}</span>${it.h ? `<small>${esc1(it.h.replace('-', ' to '))}</small>` : ''}`).addTo(map);
  }
  function fly(it) { if (!it.at) return; const l = it.at[0]; fitTo(it.at.flat(), { maxZoom: 15, pitch: map.getPitch(), bearing: map.getBearing() }); tell(it, l[l.length >> 1]); }

  // runs.js asks: is this tap on a lift, and what to say about a run
  globalThis.openLiftAt = p => {
    if (!S.on || !map.getLayer('open-lift-hit')) return false;
    const R = 4, f = map.queryRenderedFeatures([[p.x - R, p.y - R], [p.x + R, p.y + R]], { layers: ['open-lift-hit'] })[0], it = f && S.byLine.get(f.properties.i);
    if (!it) return false;
    tell(it, map.unproject(p));
    return true;
  };
  globalThis.openTag = i => { const it = S.on && S.byLine.get(i); return it && WORD[it.s]; };

  /* ----- on and off ----- */
  async function load() {
    const id = S.id;
    S.busy = true; S.failed = false; draw();
    let got = null;
    try { got = await openFetch(id, cfg[id]); store.set('open.' + id, got); } catch { got = store.get('open.' + id, null); S.failed = true; }
    if (S.id !== id || !S.on) return;
    S.busy = false; S.got = got;
    await paint(); draw();
  }
  function show(id, flat) {
    S.on = true; S.id = id; S.got = null;
    for (const l of ['zones-fill', 'zones-line', 'zones-label']) map.getLayer(l) && map.setLayoutProperty(l, 'visibility', 'none');   // the danger wash hides the colours
    layers(); LAYERS.forEach(l => map.setLayoutProperty(l, 'visibility', 'visible'));
    closeMenu();
    card.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.body.classList.add('open-on'); place();
    // straight down and north up, like the paper piste map; tilting still works
    if (flat) fitTo(cfg[id].lines.filter(l => l.t !== 'park').flatMap(l => runLine(l.g)), { pitch: 0, bearing: 0 });
    load();
  }
  function hide() {
    S.on = false; pop?.remove();
    LAYERS.forEach(l => map.setLayoutProperty(l, 'visibility', 'none'));
    map.setPaintProperty('pistes', 'raster-opacity', 1);
    applyLayerToggles();
    card.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.body.classList.remove('open-on'); place();
  }
  btn.onclick = () => { if (S.on) hide(); else show(near(), true); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.on && !S.busy && Date.now() - (S.got?.at || 0) > OPEN_STALE) load(); });
  const start = () => { map.on('moveend', place); place(); if (q.get('open') && cfg[q.get('r')]) show(q.get('r'), true); };
  if (map.style && map.getLayer('runs-hit')) start(); else { const t = setInterval(() => { if (map.getLayer?.('runs-hit')) { clearInterval(t); start(); } }, 100); }
})();
