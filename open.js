/* What's open now, on the 3D map: each run and lift coloured by the resort's own open / closed list.
 * The list names runs and lifts; data/openmap.json (tools/open_map.js) says which lines on the map those are.
 * A resort takes part when it has an entry there. The top half is plain text work (tools/test_open.js).
 */
'use strict';

const OPEN_STALE = 20 * 60e3;       // ask again after this long
const OPEN_OLD = 90 * 60e3;           // past this the colours are marked as old

// The lists, refreshed by .github/workflows/open-status.yml: the resort's own site can't be read from another page
const OPEN_FEED = 'https://raw.githubusercontent.com/vadymgatech/alps-snow-atlas/live/';
// "Check now" asks for fresh lists. To switch from GitHub to Cloudflare: deploy worker/index.js and put its address here,
// 'https://alps-snow-atlas.<name>.workers.dev'. It answers at once and needs no key
const OPEN_WORKER = '';
const OPEN_REPO = 'https://api.github.com/repos/VadymGATech/alps-snow-atlas';
const OPEN_KEY_PAGE = 'https://github.com/settings/personal-access-tokens/new?name=Snow+app&description=Lets+the+Check+now+button+start+the+open+runs+check&target_name=VadymGATech&expires_in=366&actions=write';

const openPlain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
// How a listed run or lift is looked up: its kind and plain name, "run|la crete"
const openKey = it => `${it.k}|${openPlain(it.n)}`;
// The list writes "Td4 mossettes" and "1 glisse"; the map shows "Mossettes"
function openName(it) {
  let n = it.k === 'lift' ? it.n.replace(/^\d+ |^(tk|ts|td|tc|tlc|tph|tsd|tsf)\s?\d*\s+/i, '') : it.n.replace(/^\d+ (?!glisse)/, '');
  if (it.k === 'link') n = n.replace(/\s*-\s*/, ' – ').replace(/\p{L}[\p{L}']*/gu, w => /^(via|les|la|le|secteur)$/i.test(w) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1));
  n = n.replace(/\bchatel\b/gi, 'Châtel').replace(/\bcubore\b/i, 'Cuboré');
  return n[0].toUpperCase() + n.slice(1);
}
// What to draw for a line: the map has one line for some runs the resort lists in parts, so those can be part open
const openMix = its => its.every(i => i.s === its[0].s) ? its[0].s : 'part';
const openCount = (items, k) => { const l = items.filter(i => i.k === k); return [l.filter(i => i.s === 'open').length, l.length]; };

const openGet = async (url, opt) => { const r = await fetch(url, { cache: 'no-store', ...opt }); if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r; };
// The lists as last saved: { id: { at, items } }, without the ones that don't answer
async function openLists(ids, get) {
  const out = {};
  await Promise.all(ids.map(async id => { try { const d = await (await get(id)).json(); if (d.items?.length) out[id] = d; } catch { /* the others still count */ } }));
  return out;
}
const openSaved = ids => openLists(ids, id => openGet(`${OPEN_FEED}${id}.json`));
// Start the check on GitHub, wait until it has saved new lists, and read them past GitHub's five-minute file cache
async function openCheck(ids, key) {
  if (OPEN_WORKER) return openLists(ids, id => openGet(`${OPEN_WORKER}/api/open/${id}`));
  const head = { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json' };
  const mark = async () => (await (await openGet(`${OPEN_REPO}/git/ref/heads/live`, { headers: head })).json()).object.sha;
  const before = await mark();
  await openGet(`${OPEN_REPO}/actions/workflows/open-status.yml/dispatches`, { method: 'POST', headers: head, body: '{"ref":"main"}' });
  for (const end = Date.now() + 120e3; Date.now() < end;) {
    await new Promise(r => setTimeout(r, 4000));
    const now = await mark().catch(e => { if (e.status === 401) throw e; return before; });   // a dropped signal is no reason to stop
    if (now !== before) return openLists(ids, id => openGet(`${OPEN_REPO}/contents/${id}.json?ref=${now}`, { headers: { ...head, Accept: 'application/vnd.github.raw+json' } }));
  }
  throw new Error('GitHub took too long');
}

/* ---------- map and card (not in the tests) ---------- */
if (typeof map !== 'undefined') (async () => {
  const btn = document.getElementById('open-btn'), card = document.getElementById('open-card');
  let cfg;
  try { const r = await fetch('data/openmap.json'); if (!r.ok) throw new Error(r.status); cfg = (await r.json()).resorts; } catch { return; }
  const WORD = { open: 'Open', soon: 'Not open yet', closed: 'Closed', part: 'Part open' }, ICO = { open: '✓', soon: '◷', closed: '✕' };
  const RUN_COLOUR = { green: '#2f9e44', blue: '#1c6fd6', red: '#d9262e', black: '#15171a' };
  const esc1 = s => esc(s), q = new URLSearchParams(location.search);
  const S = { on: false, id: null, got: null, items: [], byLine: new Map(), more: false };
  const area = id => Object.keys(cfg).filter(k => cfg[k].area === cfg[id].area), covers = id => Object.keys(cfg).find(k => cfg[k].covers.includes(id));

  const near = () => {   // the resort in the middle of the screen
    const c = map.getCenter(), off = id => { const b = cfg[id].box; return Math.hypot((c.lng - (b[0] + b[2]) / 2) * .7, c.lat - (b[1] + b[3]) / 2); };
    return map.getZoom() > 9.5 && Object.keys(cfg).filter(id => off(id) < .09).sort((a, b) => off(a) - off(b))[0];
  };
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
    const W = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, a, 16, b], is = s => s === 'soon' ? ['in', ['get', 's'], ['literal', ['soon', 'part']]] : ['==', ['get', 's'], s], lift = ['==', ['get', 'k'], 'lift'];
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
    const feats = [], runs = new Map((await globalThis.skiRuns).map(r => [r.i, r])), line = new Map();
    S.byLine = new Map(); S.items = [];
    for (const [id, g] of Object.entries(S.got || {})) {
      const own = new Map(cfg[id].lines.map(l => [l.i, l]));
      for (const src of g.items) {
        const it = { ...src, id, at: [] };
        S.items.push(it);
        for (const i of cfg[id].on[openKey(it)] || []) {
          const l = runs.get(i)?.line || (own.get(i) && runLine(own.get(i).g));
          if (!l) continue;
          it.at.push(l); line.set(i, l);
          S.byLine.set(i, [...(S.byLine.get(i) || []), it]);
        }
      }
    }
    for (const [i, its] of S.byLine) {
      const it = its[0], name = its.length > 1 && runs.get(i)?.n || openName(it);
      feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: line.get(i) }, properties: { i, k: it.k, s: openMix(its), n: name, c: it.k === 'lift' ? '#2ee6ff' : it.k === 'park' ? '#e8a100' : RUN_COLOUR[it.d] || '#7a8694' } });
    }
    // the plain piste picture would show every run in full colour, closed ones too
    map.getSource('open').setData({ type: 'FeatureCollection', features: feats });
    map.setPaintProperty('pistes', 'raster-opacity', S.on && feats.length ? 0.3 : 1);
  }

  /* ----- the card ----- */
  const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const row = it => { const n = S.items.indexOf(it); return `<li><button type="button" data-n="${n}"${it.at.length ? '' : ' disabled'}><i class="op-${it.s}" aria-label="${WORD[it.s]}">${ICO[it.s]}</i>${it.k === 'run' ? `<u style="background:${RUN_COLOUR[it.d] || '#7a8694'}"></u>` : ''}<span>${esc1(openName(it))}</span><em>${it.at.length || it.k === 'link' ? esc1(it.h || '') : 'not on the map'}</em></button></li>`; };
  const setup = () => `<form class="op-key-form"><b>${store.get('openKey', '') ? 'Put in a new key' : 'Set up once: a GitHub key'}</b>
    <ol><li><a href="${OPEN_KEY_PAGE}" target="_blank" rel="noopener">Open GitHub’s key page</a> and sign in. The name and permission are filled in.</li>
      <li>Under Repository access, pick <b>Only select repositories</b>, then <b>alps-snow-atlas</b>.</li>
      <li>Press <b>Generate token</b>, copy it and paste it here.</li></ol>
    <div><input type="password" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="GitHub key" placeholder="github_pat_…" required><button type="submit">Save</button></div>
    <small>It stays on this phone and can only start this app’s checks.</small></form>`;
  const openOf = l => l.filter(i => i.s === 'open').length;
  const keepScroll = f => { const t = card.querySelector('.op-list')?.scrollTop, o = [...card.querySelectorAll('details[open]')].map(d => d.dataset.id), had = !!card.querySelector('.op-list'); f(); const l = card.querySelector('.op-list'); if (l && had) { l.querySelectorAll('details').forEach(d => { d.open = o.includes(d.dataset.id); }); l.scrollTop = t; } };
  function draw() { keepScroll(drawCard); }
  function drawCard() {
    const g = S.got, at = g && Math.min(...Object.values(g).map(d => d.at)), old = g && Date.now() - at > OPEN_OLD;
    const when = !g ? 'No lists yet' : old ? `Old lists, checked ${ago(at)}` : `Checked at ${clock(at)}`;
    const head = `<header><div><h2>${esc1(cfg[S.id].area)}</h2><small class="${old || !g ? 'op-old' : ''}" role="status">${S.busy ? (S.read && Date.now() - S.read < 1500 ? 'Loading…' : 'Checking, about half a minute…') : when}</small></div>
      <button type="button" class="op-check" data-act="check"${S.busy ? ' disabled' : ''}>Check now</button>
      <button type="button" class="icon-btn" data-act="close" aria-label="Close">${ICON.close}</button></header>${S.note ? `<p class="op-note op-warn">${esc1(S.note)}</p>` : ''}${S.setup ? setup() : ''}`;
    if (!g) { card.innerHTML = head; return; }
    const [lo, ln] = openCount(S.items, 'lift'), [ro, rn] = openCount(S.items, 'run'), rank = { open: 0, soon: 1, closed: 2 };
    const byState = l => l.sort((a, b) => rank[a.s] - rank[b.s]), ids = Object.keys(g).sort((a, b) => (b === S.id) - (a === S.id) || cfg[a].name.localeCompare(cfg[b].name));
    const resort = id => {
      const all = S.items.filter(i => i.id === id), links = byState(all.filter(i => i.k === 'link')), rest = all.filter(i => i.k !== 'link');
      const [a, b] = openCount(all, 'lift'), [c, d] = openCount(all, 'run');
      return `<details data-id="${id}"${id === S.id ? ' open' : ''}><summary><b>${esc1(cfg[id].name)}</b><span>${a}/${b} lifts · ${c}/${d} runs</span></summary>
        ${links.length ? `<h3>Ways across</h3><ul>${links.map(row).join('')}</ul>` : ''}
        ${[...new Set(rest.map(i => i.a))].map(s => { const l = rest.filter(i => i.a === s); return `<h3>${esc1(openName({ n: s }))} <small>${openOf(l)} of ${l.length} open</small></h3><ul>${['lift', 'run', 'park', 'tour'].flatMap(k => byState(l.filter(i => i.k === k))).map(row).join('')}</ul>`; }).join('')}
        <p class="op-note">From <a href="${esc1(cfg[id].page)}" target="_blank" rel="noopener">the resort’s own list</a>.</p></details>`;
    };
    card.innerHTML = `${head}
      <div class="op-sum"><span><b>${lo}</b>/${ln} lifts</span><span><b>${ro}</b>/${rn} runs</span><button type="button" data-act="more" aria-expanded="${S.more}">${S.more ? 'Hide list' : 'Show list'}</button></div>
      <div class="op-key"><span><i class="k-run"></i>Open run</span><span><i class="k-lift"></i>Open lift</span><span><i class="k-soon"></i>Not yet / part</span><span><i class="op-closed">✕</i>Closed</span></div>
      ${S.more ? `<div class="op-list">${ids.map(resort).join('')}<p class="op-note">Signs and ropes on the mountain come first.${store.get('openKey', '') && !OPEN_WORKER ? ' <button type="button" class="op-link" data-act="forget">Change the GitHub key</button>' : ''}</p></div>` : ''}`;
  }
  card.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'close') hide();
    else if (b.dataset.act === 'more') { S.more = !S.more; draw(); }
    else if (b.dataset.act === 'check') check();
    else if (b.dataset.act === 'forget') { store.set('openKey', ''); S.setup = true; draw(); }
    else if (b.dataset.n) { S.more = innerWidth >= 900; draw(); fly(S.items[b.dataset.n]); }
  });
  card.addEventListener('submit', e => {
    e.preventDefault();
    const v = card.querySelector('input').value.trim();
    if (v) { store.set('openKey', v); check(); }
  });
  const fitTo = (pts, opt) => { const b = new maplibregl.LngLatBounds(); pts.forEach(p => b.extend(p)); map.fitBounds(b, { padding: innerWidth < 900 ? { top: 90, left: 16, right: 16, bottom: 160 } : { top: 80, left: 440, right: 90, bottom: 60 }, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 800, ...opt }); };
  let pop;
  function tell(its, at) {
    pop?.remove();
    pop = new maplibregl.Popup({ closeButton: false, className: 'open-pop', offset: 12 }).setLngLat(at).setHTML(its.map(it => `<p><b>${esc1(openName(it))}</b><span class="op-${it.s}">${WORD[it.s]}</span>${it.h ? `<small>${esc1(it.h.replace('-', ' to '))}</small>` : ''}</p>`).join('')).addTo(map);
  }
  function fly(it) { if (!it.at.length) return; const l = it.at[0]; fitTo(it.at.flat(), { maxZoom: 15, pitch: map.getPitch(), bearing: map.getBearing() }); tell([it], l[l.length >> 1]); }

  // runs.js asks: is this tap on a lift, and what to say about a run
  globalThis.openLiftAt = p => {
    if (!S.on || !map.getLayer('open-lift-hit')) return false;
    const R = 4, f = map.queryRenderedFeatures([[p.x - R, p.y - R], [p.x + R, p.y + R]], { layers: ['open-lift-hit'] })[0], its = f && S.byLine.get(f.properties.i);
    if (!its) return false;
    tell(its, map.unproject(p));
    return true;
  };
  globalThis.openTag = i => { const its = S.on && S.byLine.get(i); return its && WORD[openMix(its)]; };

  /* ----- on and off ----- */
  async function load() {
    const id = S.id;
    S.busy = true; S.failed = false; S.read = Date.now(); draw();
    let got;
    got = await openSaved(area(id)); S.failed = !Object.keys(got).length;
    await take(id, got);
  }
  // Keep the newest list of each resort, whether just read or saved on this phone
  async function take(id, got) {
    const key = 'open.' + cfg[id].area, kept = store.get(key, {});
    for (const k of area(id)) if (kept[k] && !(got[k]?.at >= kept[k].at)) got[k] = kept[k];
    if (Object.keys(got).length) store.set(key, got); else got = null;
    S.busy = false;
    if (!S.on || cfg[S.id].area !== cfg[id].area) return;
    S.got = got;
    await paint(); draw();
  }
  async function check() {
    const key = store.get('openKey', '');
    if (!OPEN_WORKER && !key) { S.setup = true; draw(); card.querySelector('input')?.focus({ preventScroll: true }); return; }
    const id = S.id;
    S.busy = true; S.note = ''; S.setup = false; draw();
    let got = {};
    try {
      got = await openCheck(area(id), key);
      const n = area(id).filter(k => Date.now() - (got[k]?.at || 0) > 10 * 60e3).length;   // pages that couldn't be read keep their old list
      S.note = n ? `${n} of ${area(id).length} resort lists didn’t answer, so those are older.` : '';
      S.failed = false;
    } catch (e) {
      S.note = [401, 403, 404].includes(e.status) ? 'GitHub turned the key down. It may have expired, or not cover this app.' : e.status ? `GitHub answered with an error (${e.status}). Try again in a minute.` : /too long/.test(e.message) ? 'GitHub is taking too long. Try again in a minute.' : 'No connection. These are the last lists.';
      S.setup = [401, 403, 404].includes(e.status);
    }
    await take(id, got);
  }
  function show(id, flat) {
    S.on = true; S.id = id; S.got = null; S.note = ''; S.setup = false;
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.on && !S.busy && Date.now() - (S.read || 0) > OPEN_STALE) load(); });
  const start = () => { map.on('moveend', place); place(); if (q.get('open') && covers(q.get('r'))) show(covers(q.get('r')), true); };
  if (map.style && map.getLayer('runs-hit')) start(); else { const t = setInterval(() => { if (map.getLayer?.('runs-hit')) { clearInterval(t); start(); } }, 100); }
})();
