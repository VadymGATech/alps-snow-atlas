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
  if (!x) return '<div class="rc-wait" aria-busy="true"><div class="skeleton" style="height:200px"></div></div>';
  if (x.error) return `<div class="banner warn rc-wait">${ICON.alert}<div><b>Forecast unavailable</b>${esc(x.error)}</div></div>`;
  return next15(x.b, pastDays(x.raw, x.b), { stacked: true });
}
const powSoon = r => got[r.id]?.b?.days.slice(0, 5).some(d => (d.snow ?? 0) >= POWDER_IN - 0.5);

function groups() {
  const f = favs();
  return [...(f.length ? ['Starred'] : []), ...new Set(resorts.map(r => r.group || '')), 'All'];
}
function renderChips() {
  const gs = groups();
  if (!gs.includes(group)) group = gs[0];
  $('groups').innerHTML = gs.map(g => `<button type="button" class="rchip" data-group="${esc(g)}" aria-pressed="${g === group}">${g === 'Starred' ? ICON.star : ''}${esc(g)}</button>`).join('');
  $('groups').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
const shown = () => {
  const f = favs();
  return order().filter(r => group === 'All' || (group === 'Starred' ? f.includes(r.id) : r.group === group));
};

function render() {
  const f = favs(), today = localKey(new Date()).slice(0, 10);
  renderChips();
  // A card redrawn when its forecast arrives keeps where its strip was swiped to
  const at = {};
  $('list').querySelectorAll('.st-scroll.has-past[data-opened]').forEach(s => { at[s.closest('.rcard').dataset.id] = s.scrollLeft; });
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
  $('list').querySelectorAll('.st-scroll.has-past').forEach(s => { const v = at[s.closest('.rcard').dataset.id]; if (v != null) s.dataset.at = v; });
  fitStrips();
}

async function load(force) {
  $('status').textContent = 'Loading…';
  $('refresh').classList.add('spin');
  try { resorts = await loadResorts(); } catch (e) { $('status').textContent = `Couldn't load the resort list: ${e.message}`; $('refresh').classList.remove('spin'); return; }
  if (force) resorts.forEach(r => delete got[r.id]);
  render();
  // Each card's forecast loads when the card comes near the screen (two dozen resorts' model runs at
  // once would be a lot of data on a phone). A saved forecast too old to reuse is drawn at once and
  // replaced when the fresh one arrives; if that fails, the saved one stays.
  const asked = new Set();
  const one = id => fetchAll(force, id, s => { got[id] = { raw: s, b: build(s) }; render(); observe(); })
    .then(raw => { got[id] = { raw, b: build(raw) }; })
    .catch(e => { if (!got[id]?.raw) got[id] = { error: e.message }; })
    .finally(() => { render(); observe(); status(); });
  io?.disconnect();
  io = new IntersectionObserver(es => es.forEach(e => {
    const id = e.target.dataset.id;
    if (e.isIntersecting && !asked.has(id)) { asked.add(id); one(id); }
  }), { rootMargin: '600px 0px' });
  const observe = observeCards = () => { io.disconnect(); $('list').querySelectorAll('.rcard').forEach(c => { if (!asked.has(c.dataset.id)) io.observe(c); }); };
  observe();
}
let io = null, observeCards = () => {};
function status() {
  const ok = resorts.filter(r => got[r.id]?.raw);
  const at = Math.min(...ok.map(r => got[r.id].raw.at));
  const saved = ok.some(r => got[r.id].raw.saved);
  $('refresh').classList.remove('spin');
  if (!ok.length) { if (!Object.keys(got).length) return; }
  $('status').innerHTML = ok.length ? `${saved ? 'Saved' : 'Updated'} ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${saved ? ", couldn't update" : ''}` : 'Forecasts unavailable';
}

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
