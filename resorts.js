// Resorts list: one card per resort, like a favourites page, each with the same next 15 days as its
// forecast page (snowbars.js), what fell before today off to the left, and its mountains in shaded
// relief behind (img/relief, tools/resort_relief.py). A card with a 6"+ day in the next 5 glows orange
// and its 6"+ days snow. Starred resorts sort to the top; each card opens that resort's full forecast
// (forecast?r=<id>). Data and maths come from forecast-data.js.
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ft = v => Math.round(v).toLocaleString('en-US');

const FAV_KEY = 'alps.favResorts';
const favs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; } };
const setFavs = f => { try { localStorage.setItem(FAV_KEY, JSON.stringify(f)); } catch { /* private mode: stars just don't stick */ } };

// Which pass group's resorts the list shows (chips above the list); 'All' shows every group
const GROUP_KEY = 'alps.resortGroup';
let group = (() => { try { return localStorage.getItem(GROUP_KEY); } catch { return null; } })();
let resorts = [];
const got = {};   // id -> { raw, b } or { error }

const order = () => {
  const f = favs();
  return [...resorts].sort((a, b) => (f.includes(b.id) - f.includes(a.id)) || resorts.indexOf(a) - resorts.indexOf(b));
};
const shortDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function cardBody(r) {
  const x = got[r.id];
  if (!x) return '<div class="rc-wait" aria-busy="true"><div class="skeleton" style="height:360px"></div></div>';
  if (x.error) return `<div class="banner warn rc-wait">${ICON.alert}<div><b>Forecast unavailable</b>${esc(x.error)}</div></div>`;
  return x.html ||= next15(x.b, pastDays(x.raw, x.b), { stacked: true });
}
const powSoon = r => got[r.id]?.b?.days.slice(0, 5).some(d => isPow(d.snow));

function groups() {
  const f = favs();
  return [...(f.length ? ['Starred'] : []), ...new Set(resorts.map(r => r.group || '')), 'All'];
}
function renderChips() {
  const gs = groups();
  if (!gs.includes(group)) group = gs[0];
  const html = gs.map(g => `<button type="button" class="rchip" data-group="${esc(g)}" aria-pressed="${g === group}">${g === 'Starred' ? ICON.star : ''}${esc(g)}</button>`).join('');
  if (html === chipsHtml) return;
  $('groups').innerHTML = chipsHtml = html;
  $('groups').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
let chipsHtml = '';
const shown = () => {
  const f = favs();
  return order().filter(r => group === 'All' || (group === 'Starred' ? f.includes(r.id) : r.group === group));
};

function render() {
  const f = favs(), today = localKey(new Date()).slice(0, 10);
  renderChips();
  // Cards keep where their strips were swiped to, and the button that had focus keeps it
  const at = {}, focus = document.activeElement?.dataset?.star;
  $('list').querySelectorAll('.st-scroll').forEach(s => { if (s.scrollLeft) at[s.closest('.rcard').dataset.id] = s.scrollLeft; });
  // Starred first, then the pass groups in the list's order, each under its name
  let lastGroup = null;
  $('list').innerHTML = shown().map(r => {
    const star = f.includes(r.id);
    const g = star ? 'Starred' : r.group || '';
    const head = group === 'All' && g !== lastGroup ? `<h2 class="rgroup">${esc(g)}</h2>` : '';
    lastGroup = g;
    const opening = r.opening && r.opening > today ? `Opens ${shortDate(r.opening)}` : '';
    return `${head}<article class="rcard nx${powSoon(r) ? ' pow' : ''}" data-id="${r.id}" style="--relief:url('img/relief/${r.id}.jpg')">
      <a class="rc-link" href="forecast?r=${r.id}" aria-label="${esc(r.name)} full forecast"></a>
      <header>
        ${resortBadge(r)}
        <div class="rc-name"><div class="rc-title"><h2>${esc(r.name)}</h2>${opening ? `<span class="pill warn">${opening}</span>` : ''}</div><p>${U.elevTxt(r.point.ft, 1)} ${U.elevU} · ${esc(r.canyon)}${r.pass_days ? `<span class="rc-pass">${esc(r.pass_days)}</span>` : ''}</p></div>
        <button class="icon-btn star${star ? ' on' : ''}" data-star="${r.id}" aria-pressed="${star}" aria-label="${star ? 'Unstar' : 'Star'} ${esc(r.name)}">${ICON.star}</button>
      </header>
      ${cardBody(r)}
    </article>`;
  }).join('');
  for (const id in at) { const s = cardOf(id)?.querySelector('.st-scroll'); if (s) s.dataset.at = s.scrollLeft = at[id]; }
  fitStrips();
  onScreen.disconnect(); watch($('list'));
  if (focus) cardOf(focus)?.querySelector('[data-star]').focus({ preventScroll: true });
}
const cardOf = id => $('list').querySelector(`.rcard[data-id="${id}"]`);
// One card's forecast arrived: only that card changes, so nothing else is laid out or painted again
function drawCard(id) {
  const c = cardOf(id);
  if (!c) return;
  const was = c.querySelector('.st-scroll')?.scrollLeft;
  c.querySelector('header').nextElementSibling.outerHTML = cardBody(resorts.find(r => r.id === id));
  c.classList.toggle('pow', !!powSoon({ id }));
  const s = c.querySelector('.st-scroll');
  if (!s) return;
  if (was) s.dataset.at = s.scrollLeft = was;
  openAtToday(s); fitStrip(s);
  watch(c);
}
// Falling snow and the loading shimmer run only while on screen: the browser keeps redrawing them otherwise
const onScreen = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('seen', e.isIntersecting)));
const watch = el => el.querySelectorAll('.tl-col.pow, .skeleton').forEach(c => onScreen.observe(c));

let run = 0, busy = 0, io = null, observeCards = () => {};
async function load(force) {
  const me = ++run;   // a newer load (Refresh, coming back to the app) makes this one's answers void
  busy = 0;
  $('status').textContent = 'Loading…';
  $('refresh').classList.add('spin');
  try { resorts = await loadResorts(); } catch (e) { if (me === run) { $('status').textContent = `Couldn't load the resort list: ${e.message}`; $('refresh').classList.remove('spin'); } return; }
  if (me !== run) return;
  render();
  // Back from a forecast when the page wasn't kept in memory: the list was empty when the browser tried to go back to its place
  if (me === 1 && performance.getEntriesByType('navigation')[0]?.type === 'back_forward') { try { scrollTo(0, +sessionStorage.getItem('alps.resortsY') || 0); } catch { /* top */ } }
  // Each card's forecast loads when the card comes near the screen (two dozen resorts' model runs at
  // once would be a lot of data on a phone). What a card already shows stays until the fresh one is
  // here, and stays for good if that fails.
  const asked = new Set();
  const one = id => {
    busy++;
    if (got[id]?.error) { delete got[id]; drawCard(id); }
    fetchAll(force, id, s => { if (me === run) { got[id] = { raw: s, b: build(s) }; drawCard(id); } })
      .then(raw => { const b = build(raw); if (me === run) { got[id] = { raw, b }; drawCard(id); } })
      .catch(e => { if (me !== run) return; if (got[id]?.raw) got[id].failed = true; else { got[id] = { error: e.message }; drawCard(id); } })
      .finally(() => { if (me === run) { busy--; status(); } });
  };
  io?.disconnect();
  io = new IntersectionObserver(es => es.forEach(e => {
    const id = e.target.dataset.id;
    if (e.isIntersecting && !asked.has(id)) { asked.add(id); one(id); }
  }), { rootMargin: '600px 0px' });
  observeCards = () => { io.disconnect(); $('list').querySelectorAll('.rcard').forEach(c => { if (!asked.has(c.dataset.id)) io.observe(c); }); };
  observeCards();
}
function status() {
  if (busy) return;   // still loading: say how it went once everything asked for is in
  $('refresh').classList.remove('spin');
  const ok = resorts.map(r => got[r.id]).filter(x => x?.raw);
  if (!ok.length) { if (Object.keys(got).length) $('status').textContent = 'Forecasts unavailable'; return; }
  const failed = ok.filter(x => x.failed), at = new Date(Math.min(...(failed.length ? failed : ok).map(x => x.raw.at)));
  const day = at.toDateString() === new Date().toDateString() ? {} : { weekday: 'short' };
  $('status').textContent = `${failed.length ? 'Saved' : 'Updated'} ${at.toLocaleTimeString([], { ...day, hour: 'numeric', minute: '2-digit' })}${failed.length ? ", couldn't update" : ''}`;
}
// iOS keeps the page in memory for days: coming back to it brings old forecasts up to date
const oldest = () => Math.min(...Object.values(got).map(x => x.raw?.at ?? 0));
document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy && Object.keys(got).length && Date.now() - oldest() > CACHE_MIN * 60e3) load(false); });
addEventListener('pagehide', () => { try { sessionStorage.setItem('alps.resortsY', scrollY); } catch { /* opens at the top */ } });
addEventListener('pageshow', e => { if (e.persisted && !busy && Object.keys(got).length && Date.now() - oldest() > CACHE_MIN * 60e3) load(false); });

$('list').addEventListener('click', ev => {
  // The strip sits above the card's link so it can be swiped; a tap on it opens the forecast too
  const strip = ev.target.closest('.st-scroll');
  if (strip) { location.href = `forecast?r=${strip.closest('.rcard').dataset.id}`; return; }
  const btn = ev.target.closest('[data-star]');
  if (!btn) return;
  const id = btn.dataset.star, f = favs();
  setFavs(f.includes(id) ? f.filter(x => x !== id) : [...f, id]);
  render(); observeCards();
});
$('groups').addEventListener('click', ev => {
  const b = ev.target.closest('[data-group]');
  if (!b || b.dataset.group === group) return;
  group = b.dataset.group;
  try { localStorage.setItem(GROUP_KEY, group); } catch { /* private mode: the choice lasts this visit */ }
  render(); observeCards(); scrollTo({ top: 0 });
});
$('here-btn').onclick = async () => {
  const b = $('here-btn'), small = b.querySelector('small'), was = small.textContent;
  if (!navigator.geolocation) { small.textContent = "This phone can't share its location."; return; }
  small.textContent = 'Finding you…';
  try { await locateHere(); location.href = 'forecast?r=here'; }
  catch (e) { small.textContent = e.code === 1 ? 'Location is off for this site. Allow it in Settings › Safari › Location to use this.' : `Couldn't find you (${e.message || 'no fix'}).`; setTimeout(() => { small.textContent = was; }, 6000); }
};
$('refresh').onclick = () => load(true);
$('legend').innerHTML = snowLegend();
$('key').innerHTML = snowKey();
load(false);
