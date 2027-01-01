/* Ski runs on the 3D map: tap one for its steepness profile. Lines from OpenStreetMap and heights from the
 * Swiss and French national surveys, put together by tools/ski_runs.py into data/runs.json.
 * The top half is plain maths (tools/test_runs.js); the bottom half is the map and the card.
 */
'use strict';

const RUN_WIN = 50;    // metres: "steepest" is the steepest stretch this long, not a single bump
// Steepness bands: the edges are the usual limits for a blue (25% = 14°) and a red (40% = 22°) run
const RUN_BANDS = [[0, '#ffe9a3', 'under 8°'], [8, '#fdb84e', '8–14°'], [14, '#f4702c', '14–22°'], [22, '#cf2323', '22–30°'], [30, '#8a0f4e', '30°+']];
const RUN_DIFF = { n: ['Green', '#2f9e44'], e: ['Blue', '#1c6fd6'], i: ['Red', '#d9262e'], a: ['Black', '#15171a'], x: ['Expert', '#15171a'], f: ['Freeride', '#e8a100'], '': ['Unrated', '#7a8694'] };
const RUN_SRC = ['swisstopo survey, 2 m grid', 'IGN survey (France)', 'coarse 30 m heights, so short steep pitches read too gentle'];

const runDeg = grade => Math.atan(grade) * 180 / Math.PI;
const runBand = deg => { let k = 0; while (k + 1 < RUN_BANDS.length && deg >= RUN_BANDS[k + 1][0]) k++; return k; };

// Google's polyline encoding, 5 decimals → [[lon, lat], …]
function runLine(s) {
  const out = [];
  let i = 0, la = 0, lo = 0;
  const next = () => { let b, sh = 0, r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { la += next(); lo += next(); out.push([lo / 1e5, la / 1e5]); }
  return out;
}

// Everything the card shows, from the heights (z, metres) spaced `step` metres apart on the ground
function runStats(z, step) {
  const n = z.length, k = Math.min(n - 1, Math.max(1, Math.round(RUN_WIN / step)));
  let max = -1, at = 0, len = 0, up = 0;
  for (let i = 0; i + k < n; i++) { const g = Math.abs(z[i] - z[i + k]) / (k * step); if (g > max) { max = g; at = i; } }
  // the angle at a point: over the RUN_WIN metres around it, so it never reads above the steepest stretch
  const deg = z.map((_, i) => { const a = Math.max(0, Math.min(n - 1 - k, i - (k >> 1))); return runDeg(Math.abs(z[a] - z[a + k]) / (k * step)); });
  const share = RUN_BANDS.map(() => 0);
  for (let i = 1; i < n; i++) {
    const dz = z[i] - z[i - 1];
    len += Math.hypot(step, dz);
    if (dz > 0) up += dz;
    share[runBand(deg[i])] += 1 / (n - 1);
  }
  return { deg, share, max: runDeg(max), maxPct: max * 100, from: at, to: at + k, avg: runDeg(Math.abs(z[0] - z[n - 1]) / (step * (n - 1))), len, up, top: Math.max(...z), low: Math.min(...z), drop: Math.max(...z) - Math.min(...z) };
}
// The compass direction the run mostly heads: the way down is the way the slope faces
function runFacing(line) {
  let x = 0, y = 0;
  const c = Math.cos(line[0][1] * Math.PI / 180);
  x = (line.at(-1)[0] - line[0][0]) * c; y = line.at(-1)[1] - line[0][1];
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(x, y) * 180 / Math.PI + 360) % 360) / 45) % 8];
}

/* ---------- map and card (not in the tests) ---------- */
if (typeof map !== 'undefined') (() => {
  const card = document.getElementById('run-card'), canvas = () => map.getCanvas();
  // the card sits at the side on big screens and on a phone held sideways (backcountry.css), else at the bottom
  const wide = matchMedia('(min-width: 900px), (max-height: 500px)'), hover = matchMedia('(hover: hover)');
  const empty = { type: 'FeatureCollection', features: [] };
  let runs = null, picked = null, pts = null, settle = null;
  const byId = new Map();

  const setData = (id, features) => map.getSource(id)?.setData(features ? { type: 'FeatureCollection', features } : empty);
  const feat = (type, coordinates, properties = {}) => ({ type: 'Feature', geometry: { type, coordinates }, properties });

  const init = () => {
    const top = map.getLayer('zones-label') ? 'zones-label' : undefined;
    const W = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, a, 16, b];
    const round = { 'line-join': 'round', 'line-cap': 'round' };
    map.addSource('runs', { type: 'geojson', data: empty, attribution: 'Runs © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>; run heights: <a href="https://www.swisstopo.admin.ch" target="_blank">swisstopo</a>, <a href="https://geoservices.ign.fr" target="_blank">IGN</a>' });
    map.addSource('run-pick', { type: 'geojson', data: empty });
    map.addSource('run-dots', { type: 'geojson', data: empty });
    map.addLayer({ id: 'runs-hit', type: 'line', source: 'runs', minzoom: 11, paint: { 'line-color': '#000', 'line-width': 20, 'line-opacity': 0 } }, top);
    map.addLayer({ id: 'run-pick-case', type: 'line', source: 'run-pick', layout: round, paint: { 'line-color': '#0b0f14', 'line-width': W(8, 15) } }, top);
    map.addLayer({ id: 'run-pick-line', type: 'line', source: 'run-pick', layout: round, paint: { 'line-color': ['get', 'c'], 'line-width': W(5, 10) } }, top);
    map.addLayer({ id: 'run-dots', type: 'circle', source: 'run-dots', paint: {
      'circle-radius': ['match', ['get', 'k'], 'max', 6, 8], 'circle-color': ['match', ['get', 'k'], 'max', '#ffffff', '#2ee6ff'], 'circle-stroke-color': '#0b0f14', 'circle-stroke-width': 3 } });
    map.addLayer({ id: 'run-dots-label', type: 'symbol', source: 'run-dots', filter: ['has', 't'], layout: { 'text-field': ['get', 't'], 'text-font': ['Open Sans Semibold'], 'text-size': 14, 'text-offset': [0, -1.1], 'text-anchor': 'bottom', 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff', 'text-halo-color': '#0b0f14', 'text-halo-width': 2 } });
    applyLayerToggles();
    load();
  };
  // app.js adds its layers as soon as the style loads, which can be before this file has even arrived
  if (map.style && map.getLayer('pistes')) init(); else map.once('style.load', init);

  // open.js draws on these lines too
  let ready;
  globalThis.skiRuns = new Promise(r => { ready = r; });
  async function load() {
    try { const r = await fetch('data/runs.json'); if (!r.ok) throw new Error(r.status); runs = (await r.json()).runs; } catch { ready([]); return; }   // the map works without them
    for (const r of runs) { r.line = runLine(r.g); r.g = null; byId.set(r.i, r); }
    ready(runs);
    setData('runs', runs.map(r => feat('LineString', r.line, { i: r.i })));
    if (!store.get('runHint', false) && on()) { const el = document.getElementById('readout'); if (!el.textContent) { el.textContent = 'Tap a run to see how steep it is'; setTimeout(() => { if (/^Tap a run/.test(el.textContent)) el.textContent = ''; }, 9000); } }
  }
  const on = () => map.getLayer('runs-hit') && map.getLayoutProperty('runs-hit', 'visibility') !== 'none';

  // The run nearest the tap, within a fingertip
  function runAt(p) {
    if (!runs || !on()) return null;
    const R = hover.matches ? 8 : 16;
    const ids = new Set(map.queryRenderedFeatures([[p.x - R, p.y - R], [p.x + R, p.y + R]], { layers: ['runs-hit'] }).map(f => f.properties.i));
    // measured on the ground, not the screen: the map's own hit test reads the drawn mountains, project() can lag them
    const g = map.unproject(p), kx = 111320 * Math.cos(g.lat * Math.PI / 180), ky = 110574;
    let best = null, bd = Infinity;
    for (const id of ids) {
      const l = byId.get(id).line;
      for (let i = 1; i < l.length; i++) {
        const ax = (l[i - 1][0] - g.lng) * kx, ay = (l[i - 1][1] - g.lat) * ky, dx = (l[i][0] - l[i - 1][0]) * kx, dy = (l[i][1] - l[i - 1][1]) * ky, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < bd) { bd = d; best = byId.get(id); }
      }
    }
    return best;
  }
  map.on('click', e => {
    if (globalThis.openLiftAt?.(e.point)) return;   // a lift, not a run
    const r = runAt(e.point);
    if (r) pick(r); else if (picked) close();
  });
  map.on('movestart', e => { if (e.originalEvent && settle) { map.off('idle', settle); settle = null; } });
  let moving = 0;
  map.on('mousemove', e => {
    if (!hover.matches || !runs || e.originalEvent.buttons) return;
    cancelAnimationFrame(moving);
    moving = requestAnimationFrame(() => { canvas().style.cursor = runAt(e.point) ? 'pointer' : ''; });
  });

  function pick(r) {
    picked = r; store.set('runHint', true);
    closeMenu();
    if (Array.isArray(r.z)) { let v = 0; r.h10 = r.z.map(d => (v += d) / 10); r.z = null; }
    const z = r.h10, step = r.l / (z.length - 1);
    r.s ||= runStats(z, step);
    // the run's points on the map, one per height
    pts = [];
    let seg = 0, d0 = 0, d1 = haversine(r.line[0], r.line[1]);
    const total = r.line.slice(1).reduce((s, c, i) => s + haversine(r.line[i], c), 0);
    for (let i = 0; i < z.length; i++) {
      const d = total * i / (z.length - 1);
      while (d > d1 && seg < r.line.length - 2) { seg++; d0 = d1; d1 += haversine(r.line[seg], r.line[seg + 1]); }
      const t = d1 > d0 ? Math.min(1, (d - d0) / (d1 - d0)) : 0, a = r.line[seg], b = r.line[seg + 1];
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    const parts = [];
    for (let i = 1, from = 0; i < z.length; i++) {
      const c = runBand(r.s.deg[i]);
      if (i === z.length - 1 || runBand(r.s.deg[i + 1]) !== c) { parts.push(feat('LineString', pts.slice(from, i + 1), { c: RUN_BANDS[c][1] })); from = i; }
    }
    setData('run-pick', parts);
    draw(r, step);
    dots();
    // bring it into view above the card, only when part of it is hidden
    const b = pts.reduce((b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])], [180, 90, -180, -90]);
    const box = canvas().getBoundingClientRect(), h = Math.min(card.offsetHeight + 24, box.height - 200);
    const pad = wide.matches ? { top: 80, bottom: 40, left: Math.min(430, box.width * 0.55), right: 80 } : { top: 80, bottom: h, left: 30, right: 74 };
    const hidden = pts.some(c => { const p = map.project(c); return p.x < pad.left || p.x > box.width - pad.right || p.y < pad.top || p.y > box.height - pad.bottom; });
    if (!hidden) return;
    // MapLibre fits the run as if the ground were flat. Once the mountains there are drawn, slide it clear of
    // the card if it still pokes under it, unless a finger has moved the map since
    if (settle) map.off('idle', settle);
    const token = settle = () => {
      if (settle !== token) return;
      if (map.isMoving()) { setTimeout(token, 500); return; }
      map.off('idle', token); settle = null;
      if (picked !== r) return;
      const q = pts.map(c => map.project(c)), ys = q.map(p => p.y), xs = q.map(p => p.x);
      const over = (lo, hi, a, b) => hi - lo > b - a ? (lo + hi - a - b) / 2 : lo < a ? lo - a : hi > b ? hi - b : 0;
      const dx = over(Math.min(...xs), Math.max(...xs), pad.left, box.width - pad.right), dy = over(Math.min(...ys), Math.max(...ys), pad.top, box.height - pad.bottom);
      if (Math.hypot(dx, dy) > 8) map.panBy([dx, dy], { duration: 300 });
    };
    map.on('idle', token);
    setTimeout(token, 3000);   // 'idle' can wait a long time on a slow tile server
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, pitch: map.getPitch(), bearing: map.getBearing(), maxZoom: 15.5, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 800 });
  }
  function close() {
    picked = null; pts = null;
    card.hidden = true; document.body.classList.remove('run-open');
    setData('run-pick'); setData('run-dots');
  }
  addEventListener('keydown', e => { if (e.key === 'Escape' && picked) close(); });
  document.getElementById('menu-btn').addEventListener('click', () => { if (picked) close(); });   // they open in the same place
  document.querySelector('[data-layer="pistes"]')?.addEventListener('click', () => { if (!on()) close(); });

  // The white dot marks the steepest stretch; the blue one follows a finger on the profile
  function dots(i) {
    const s = picked.s, f = [feat('Point', pts[(s.from + s.to) >> 1], { k: 'max', ...(i == null && { t: `${Math.round(s.max)}°` }) })];
    if (i != null) f.push(feat('Point', pts[i], { k: 'at', t: `${Math.round(s.deg[i])}°` }));
    setData('run-dots', f);
  }

  const dist = m => U.metric ? (m < 1000 ? `${fmt(m / 10) * 10} m` : `${fmt(m / 1000, 1)} km`) : `${fmt(m / 1609.344, m < 1609 ? 2 : 1)} mi`;
  const ht = m => `${elv(m)} ${U.elevU}`;

  function draw(r, step) {
    const s = r.s, z = r.h10, n = z.length, [dn, dc] = RUN_DIFF[r.d] || RUN_DIFF[''];
    const W = 340, H = 104, L = 4, R = 4, T = 14, B = 4, span = Math.max(s.drop, 40);
    const X = i => L + i / (n - 1) * (W - L - R), Y = v => T + (1 - (v - s.low) / span) * (H - T - B);
    let fills = '';
    for (let i = 1, from = 0; i < n; i++) {
      const c = runBand(s.deg[i]);
      if (i < n - 1 && runBand(s.deg[i + 1]) === c) continue;
      let d = `M${X(from).toFixed(1)} ${H - B}`;
      for (let j = from; j <= i; j++) d += `L${X(j).toFixed(1)} ${Y(z[j]).toFixed(1)}`;
      fills += `<path d="${d}L${X(i).toFixed(1)} ${H - B}Z" fill="${RUN_BANDS[c][1]}"/>`;
      from = i;
    }
    const line = z.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    const title = r.n || (r.r ? `Run ${r.r}` : 'Unnamed run');
    const tags = [globalThis.openTag?.(r.i), r.raw && 'Not groomed', r.lit && 'Floodlit', `Heads ${runFacing(r.line)}`].filter(Boolean).join(' · ');
    const used = RUN_BANDS.map((b, k) => [b, s.share[k]]).filter(([, v]) => v >= 0.005);
    const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    card.style.setProperty('--run', dc);
    card.innerHTML = `
      <header><i class="run-chip">${esc(r.r && r.r.length <= 4 ? r.r : '')}</i><div><h2>${esc(title)}</h2><small>${dn} · ${tags}</small></div>
        <button type="button" class="icon-btn" aria-label="Close">${ICON.close}</button></header>
      <div class="run-stats">
        ${stat(`${Math.round(s.max)}°<small>${Math.round(s.maxPct)}%</small>`, `Steepest ${U.metric ? '50 m' : '160 ft'}`)}
        ${stat(`${Math.round(s.avg)}°`, 'Average')}${stat(ht(s.drop), 'Drop')}${stat(dist(s.len), 'Length')}
      </div>
      <p class="run-at" aria-live="polite"></p>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" tabindex="0" role="slider" aria-label="Steepness along the run" aria-valuemin="0" aria-valuemax="${n - 1}">
        ${fills}<polyline points="${line}" class="run-ln"/>
        <path class="run-max" d="M${X(s.from).toFixed(1)} ${T - 8}H${X(s.to).toFixed(1)}"/>
        <path class="run-x" d=""/></svg>
      <div class="run-key">${used.map(([b, v]) => `<span><i style="background:${b[1]}"></i>${b[2]} <em>${v < 0.01 ? '<1' : Math.round(v * 100)}%</em></span>`).join('')}</div>
      <p class="run-src">Angle along the run as drawn on OpenStreetMap. Heights: ${RUN_SRC[r.h]}.</p>`;
    card.hidden = false; document.body.classList.add('run-open');
    card.querySelector('header button').onclick = close;

    // slide a finger (or the arrow keys) along the profile
    const svg = card.querySelector('svg[role]'), at = card.querySelector('.run-at'), x = card.querySelector('.run-x');
    const idle = `Top ${ht(z[0])}, bottom ${ht(z[n - 1])}`;
    let cur = null;
    const show = i => {
      cur = i;
      at.textContent = i == null ? idle : `${Math.round(s.deg[i])}° (${Math.round(Math.tan(s.deg[i] * Math.PI / 180) * 100)}%) at ${ht(z[i])}, ${dist(i * step)} down the run`;
      x.setAttribute('d', i == null ? '' : `M${X(i).toFixed(1)} ${T - 8}V${H - B}`);
      svg.setAttribute('aria-valuenow', i ?? 0); svg.setAttribute('aria-valuetext', at.textContent);
      if (picked === r) dots(i);
    };
    show(null);
    const from = e => { const b = svg.getBoundingClientRect(); show(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - R) * (n - 1))))); };
    svg.onpointerdown = e => { svg.setPointerCapture(e.pointerId); from(e); };
    svg.onpointermove = e => { if (e.pointerType === 'mouse' || e.buttons) from(e); };
    svg.onpointerleave = e => { if (e.pointerType === 'mouse') show(null); };
    svg.onkeydown = e => {
      const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); show(Math.max(0, Math.min(n - 1, (cur ?? (d > 0 ? -1 : n)) + d)));
    };
  }
})();
