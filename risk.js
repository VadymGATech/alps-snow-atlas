// Avalanche sheet on the backcountry map: today's EAWS danger level for the micro-region under the
// middle of the map (the level above and below the elevation line when the service splits it), its
// last 7 days, red-flag numbers from the nearest resort's forecast, and the link to the full bulletin.
// Sources: avalanche.js (EAWS via avalanche.report); forecast-data.js for the nearest resort's day.

// First sentence of the travel advice on the North American Public Avalanche Danger Scale (avalanche.org)
const TRAVEL_ADVICE = [
  null,
  'Generally safe avalanche conditions.',
  'Heightened avalanche conditions on specific terrain features.',
  'Dangerous avalanche conditions.',
  'Very dangerous avalanche conditions.',
  'Avoid all avalanche terrain.',
];
const risk = { avy: null, avyErr: null, fc: null, region: null, fcId: null };

// A resort's forecast, shared by the map's resort markers and this sheet. With no signal it's the
// last saved forecast (up to SAVED_MAX_H old).
const fcPromises = {};
function resortForecast(id) {
  let saved = null;
  const use = raw => { try { return { raw, b: build(raw) }; } catch (e) { if (saved && raw !== saved) return use(saved); throw e; } };
  fcPromises[id] ||= fetchAll(false, id, s => { saved = s; })
    .catch(e => { if (saved) return saved; throw e; })
    .then(use)
    .catch(e => { delete fcPromises[id]; throw e; });
  return fcPromises[id];
}
globalThis.resortForecast = resortForecast;
// The resort nearest the middle of the map stands in for "today's weather" there
async function nearestResort() {
  const rs = await loadResorts(), c = typeof map !== 'undefined' ? map.getCenter() : null;
  if (!c) return rs[0];
  const d = r => (r.point.lat - c.lat) ** 2 + ((r.point.lon - c.lng) * Math.cos(c.lat * Math.PI / 180)) ** 2;
  return rs.reduce((a, r) => d(r) < d(a) ? r : a);
}
globalThis.altaForecast = async () => resortForecast((await nearestResort()).id);
async function altaToday() {
  try {
    const { b } = await altaForecast();
    const p = b.periods.find(x => x.isDay && x.date === b.today) || b.periods.find(x => x.isDay);
    return { name: (await nearestResort()).name, highF: p?.tempF ?? null, fz: p?.fz ?? null, snow: b.days[0]?.snow ?? 0 };
  } catch { return null; }
}
globalThis.altaToday = altaToday;

// Today's forecast: snow, water, rain (water not falling as snow) and the daytime high
function forecastToday(b) {
  const d = b.days[0];
  if (!d) return null;
  const hs = b.allHours.filter(h => skiDay(h.t) === d.date);
  const rain = hs.reduce((s, h) => s + (h.water || 0) * (1 - (h.frac ?? 1)), 0);
  const day = b.periods.find(p => p.isDay && p.date === d.date);
  return { snow: d.snow ?? 0, water: d.water ?? 0, rain, high: day?.tempF ?? null };
}

const $r = id => document.getElementById(id);
const escR = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const compass8 = deg => deg == null ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
const chipStyle = lvl => { const g = DANGER[lvl]; return g ? `background:${g.color};color:${g.ink}${g.border ? `;box-shadow:inset 0 0 0 2px ${g.border}` : ''}` : ''; };

async function loadRisk() {
  const rg = risk.region = globalThis.avyRegion || null;
  // The last saved rating draws at once, and stays when there's no signal to fetch today's
  risk.avy = savedAvalanche(rg?.id, rg?.name); risk.avyErr = null;
  if (risk.avy) paintButton();
  try { risk.avy = await fetchAvalanche(rg?.id, rg?.name, { history: !$r('avy-sheet').hidden }); } catch (e) { risk.avyErr = e.message; }
  try { const r = await nearestResort(); risk.fcName = r.name; risk.fc = await resortForecast(r.id); } catch { risk.fc = null; }
  paintButton();
  renderRisk();
}
// The map says which region is under its middle (app.js); a new one is looked up in the same day's file
document.addEventListener('avyregion', () => { if (globalThis.avyRegion?.id !== risk.region?.id) loadRisk(); });

function paintButton() {
  // the tour list and card rate each tour against this rating (app.js)
  globalThis.avyNow = risk.avy;
  document.dispatchEvent(new Event('avychange'));
  const el = $r('avy-level');
  const lvl = risk.avy?.zone?.level;
  el.classList.toggle('stale', avyExpired(risk.avy));
  if (DANGER[lvl]) { el.textContent = `${lvl} ${DANGER[lvl].name}`; el.style.cssText = chipStyle(lvl); }
  else { el.textContent = risk.avyErr ? 'Offline' : 'No rating'; el.style.cssText = ''; }
}

function renderRisk() {
  const body = $r('avy-body');
  if (!body || $r('avy-sheet').hidden) return;
  const z = risk.avy?.zone, lvl = z?.level, g = DANGER[lvl], old = avyExpired(risk.avy);
  let h = g
    ? `<div class="avy-hero${old ? ' stale' : ''}" style="${chipStyle(lvl)}"><span class="avy-num">${lvl}</span><span class="avy-name">${g.name}</span><span class="avy-adv">${TRAVEL_ADVICE[lvl]}</span></div>`
    : `<div class="avy-hero none"><span class="avy-num">–</span><span class="avy-name">${risk.avyErr ? 'Offline' : 'No rating'}</span><span class="avy-adv">${escR(z?.name || 'Move the map over the Alps')}</span></div>`;
  $r('avy-sub').textContent = z ? `${z.name} · ${z.by}` : 'EAWS';
  // Above and below the elevation line, where the service splits the day
  if (g && z.high && z.low && z.high !== z.low) h += `<div class="avy-split"><span><i style="${chipStyle(z.high)}">${z.high}</i>Higher up</span><span><i style="${chipStyle(z.low)}">${z.low}</i>Lower down</span></div>`;
  // a saved copy (no signal): when it was saved, or the day it was for once that's over
  const at = risk.avy?.savedAt;
  if (at && g) {
    const t = new Date(at), today = new Date().toDateString() === t.toDateString();
    const when = `${today ? '' : t.toLocaleDateString([], { weekday: 'short' }) + ' '}${t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    const day = z.start ? new Date(Date.parse(/[Z+]/.test(z.start.slice(10)) ? z.start : z.start + 'Z')).toLocaleDateString([], { weekday: 'short' }) : '';
    h += `<div class="avy-saved${old ? ' old' : ''}">${ICON.wifiOff}<b>${old ? `${day}'s rating · expired` : `Saved ${when}`}</b></div>`;
  }
  if (z?.warning) h += `<div class="avy-warn">${ICON.alert}<b>Avalanche warning</b></div>`;

  const hist = (risk.avy?.history || []).slice(-7);
  if (hist.length) h += `<div class="avy-week">${hist.map((d, i) => `<div class="${i === hist.length - 1 ? 'today' : ''}"><i style="${chipStyle(d.rating)}">${d.rating ?? '–'}</i><span>${dow(d.date).slice(0, 2)}</span></div>`).join('')}</div>`;

  // four numbers, orange when they cross the red-flag line
  const tile = (hot, v, label) => `<div class="avy-stat${hot ? ' hot' : ''}"><b>${v}</b><span>${label}</span></div>`;
  const f0 = risk.fc ? forecastToday(risk.fc.b) : null;
  const tiles = [
    f0 ? tile(f0.snow >= FLAGS.newSnowIn || f0.water >= FLAGS.waterIn, `${U.snowTxt(f0.snow)}${U.metric ? ' cm' : ''}`, 'Snow today') : '',
    f0 && f0.rain >= 0.05 ? tile(true, `${U.waterTxt(f0.rain)} ${U.waterU}`, 'Rain today')
      : f0 ? tile(f0.high != null && f0.high > 32, f0.high == null ? '–' : `${U.tempTxt(f0.high)}°`, 'High today') : '',
  ].join('');
  if (tiles) h += `<div class="avy-stats">${tiles}</div><p class="avy-src muted">Today at ${escR(risk.fcName || 'the nearest resort')} (forecast)</p>`;

  h += `<a class="cta primary" href="${escR(z?.link || EAWS_MAP)}" target="_blank" rel="noopener">Full bulletin${z ? ` · ${escR(z.by)}` : ''} ${ICON.external}</a>`;
  body.innerHTML = h;
  body.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
    closeAvalanche();
    if (b.dataset.act === 'safe') { setMode('safe'); if (map.getZoom() < 12) map.easeTo({ zoom: 12.5 }); }
  });
}

// No avalanche-centre video feed in the Alps version: the section stays hidden
function loadVideos() {
  const box = $r('uac-yt');
  if (box) box.closest('.avy-video').hidden = true;
  return;
  /* eslint-disable no-unreachable */
  // No signal: no player (it would be a blank box) until the signal's back
  const sec = box.closest('.avy-video');
  if (navigator.onLine === false) {
    sec.hidden = true;
    if (!sec.dataset.wait) { sec.dataset.wait = '1'; addEventListener('online', () => { delete sec.dataset.wait; sec.hidden = false; loadVideos(); }, { once: true }); }
    return;
  }
  const f = document.createElement('iframe');
  f.src = '';
  f.title = '';
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  f.loading = 'lazy';
  box.appendChild(f);
}

function openAvalanche() {
  $r('avy-sheet').hidden = false;
  document.documentElement.classList.add('avy-open');
  renderRisk();
  if (!risk.avy?.history) loadRisk();   // the week's strip is fetched the first time the sheet opens
  loadVideos();
  $r('avy-close').focus();
}
function closeAvalanche() {
  $r('avy-sheet').hidden = true;
  document.documentElement.classList.remove('avy-open');
  if (location.hash === '#avalanche') history.replaceState(null, '', location.pathname);
  $r('avy-btn').focus();
}
globalThis.openAvalanche = openAvalanche;

$r('avy-btn').onclick = openAvalanche;
$r('avy-close').onclick = closeAvalanche;
$r('avy-sheet').addEventListener('click', e => { if (e.target.id === 'avy-sheet') closeAvalanche(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$r('avy-sheet').hidden) closeAvalanche(); });
loadRisk();
if (location.hash === '#avalanche') openAvalanche();
