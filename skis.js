// Which ski to take: one of the skis you own (kept on this phone, "My skis" on a resort's page), or
// what to rent when the day wants a narrower one. A wider ski is never a rental: the widest one you own
// does those days, and the ideal width is only mentioned. Shown as a small pair of skis under each day of the
// 15-day strip (snowbars.js) and spelled out for the day tapped on a resort's page.
//
// The day's snow (dayFacts() in daytypes.js) decides what is ideal, as a width underfoot in mm: wide
// floats in deep snow, narrow holds an edge on hard snow. `ideal` is what to ask a rental shop for;
// `ok` is what does the job well enough that renting isn't worth the money. The owned ski closest to
// ideal is the pick, unless it is wider than `ok`: then the pick is to rent. `how` is how an owned ski does
// on the day when it is narrower than ideal, right, or wider.
const SKIS_KEY = 'alps.skis';
const MY_SKIS = [{ name: 'Pandora 99', waist: 99 }];   // until "My skis" is changed on this phone
const WAIST = [60, 140];     // widths accepted for a ski, mm
const DEEP_IN = 10;          // 25 cm to ski in: past what a 99 mm all-mountain ski floats well in
const FRESH_IN = 4;          // 10 cm
const TOPUP_IN = 1.2;        // 3 cm: enough to soften a hard piste
// Warm enough to turn the pistes to slush, or to corn on a sunny spring day
const skiWarm = f => ['slush', 'spring'].some(id => DAY_TYPES.find(t => t.id === id).is(f));

// In order; the first whose `is` is true wins, and the last always is
const SKI_NEEDS = [
  { id: 'deep', kind: 'Powder ski', ideal: [108, 118], ok: [104, 125], egs: 'Salomon QST Blank, Blizzard Sheeva 11',
    ask: 'with a rockered tip', how: ['It works, but sinks deeper than a powder ski would: keep your speed up and stay centred',
      'Made for this: floats easily',
      'Floats easily, but slow to turn once the snow is tracked out'],
    why: f => `${skiAmt(f.skied)} of new snow: deep enough that width matters`, is: f => f.skied >= DEEP_IN },
  { id: 'fresh', kind: 'Freeride ski', ideal: [96, 108], ok: [92, 120], egs: 'Nordica Enforcer 100 or Santa Ana 98',
    ask: 'mid-wide, for soft and cut-up snow', how: ['It works, but sinks a little in the deeper spots',
      'Its kind of day: enough float, and steady through cut-up snow',
      'Floats well, slower from edge to edge back on the pistes'],
    why: f => `${skiAmt(f.skied)} of new snow: wide enough to float, still easy on the piste`, is: f => f.skied >= FRESH_IN && f.frac >= 0.5 },
  { id: 'wet', kind: 'All-mountain ski', ideal: [88, 100], ok: [80, 112], egs: 'Völkl Kendo 88, Blizzard Black Pearl 88',
    ask: 'mid-width, for wet snow', how: ['It works, but gets pushed around in heavy snow',
      'Steady in heavy, wet snow',
      'Steady in heavy, wet snow, slower from edge to edge'],
    why: () => 'Rain or wet snow: some width helps in the slush', is: f => f.water >= DAY_RAIN_IN && f.frac < 0.5 },
  { id: 'icy', kind: 'Carving ski', ideal: [68, 80], ok: [WAIST[0], 90], egs: 'Faction Dancer 79',
    ask: 'narrow, with freshly sharpened edges', how: ['Bites well, but gets nervous at speed',
      'Bites well on hard snow',
      'Hard work: it feels wide and slips on ice, so ski it gently or wait for the snow to soften'],
    why: () => 'Thawed, then froze again: hard, icy pistes need a narrow ski that holds an edge', is: f => DAY_TYPES.find(t => t.id === 'icy').is(f) },
  { id: 'soft', kind: 'All-mountain ski', ideal: [88, 100], ok: [80, 112], egs: 'Völkl Kendo 88, Blizzard Black Pearl 88',
    ask: 'mid-width, for soft snow', how: ['Good on the pistes, less so in the soft heaps beside them',
      'Right at home: easy on soft pistes and in the heaps at the side',
      'Easy in soft snow, slower from edge to edge'],
    why: f => skiWarm(f) ? 'Warm, softening snow: some width helps in the slush' : 'Some new snow on the pistes: an all-round ski is right', is: f => f.skied >= TOPUP_IN || f.before >= FRESH_IN || skiWarm(f) },
  { id: 'piste', kind: 'Piste ski', ideal: [72, 88], ok: [WAIST[0], 104], egs: 'Faction Dancer 79, Stöckli Stormrider 88',
    ask: 'narrower, for carving', how: ['Quick from edge to edge, less steady at speed',
      'Right at home carving groomed runs',
      'Good in long, fast turns, slower in short ones than a piste ski'],
    why: f => f.high == null ? 'Mostly groomed runs' : 'Little new snow, so mostly groomed runs', is: () => true },
];
const skiAmt = inches => `${U.snowTxt(inches)}${U.metric ? ' cm' : ''}`;
const skiEsc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- the skis you own ----------
const goodSki = s => typeof s?.name === 'string' && s.name.trim() && s.waist >= WAIST[0] && s.waist <= WAIST[1];
let skisNow = null;   // also holds the list for this visit when the phone won't store it
function mySkis() {
  if (skisNow) return skisNow;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SKIS_KEY)); } catch { /* storage unavailable: the default */ }
  return skisNow = Array.isArray(saved) ? saved.filter(goodSki) : MY_SKIS;
}
function setSkis(list) {
  skisNow = list;
  try { localStorage.setItem(SKIS_KEY, JSON.stringify(list)); } catch { /* private mode: lasts this visit */ }
}

// ---------- the pick ----------
const skiFacts = (b, date) => { const f = dayFacts(b, date); return f && { ...f, skied: f.fresh + f.falling }; };
function skiPick(b, date) {
  const f = skiFacts(b, date);
  if (!f) return null;
  const need = SKI_NEEDS.find(n => n.is(f)), mid = (need.ideal[0] + need.ideal[1]) / 2;
  const best = [...mySkis()].sort((x, y) => Math.abs(x.waist - mid) - Math.abs(y.waist - mid))[0] || null;   // your closest to ideal
  const own = best && best.waist <= need.ok[1] ? best : null;
  return { need, best, own, why: need.why(f), rough: date >= addDays(b.today, DAY_ROUGH) };
}
const skiSide = (n, s) => s.waist < n.ideal[0] ? 0 : s.waist > n.ideal[1] ? 2 : 1;   // narrower than ideal, right, wider
const skiFit = (n, s) => skiSide(n, s) === 1 ? 'Great' : s.waist >= n.ok[0] && s.waist <= n.ok[1] ? 'Good' : skiSide(n, s) ? 'Poor' : 'OK';

// A pair of skis, drawn as wide as the ski is (70 mm slim, 115 mm fat): pointed tips, narrower waist
function skiIcon(waist) {
  const w = 1.1 + 1.3 * (Math.min(118, Math.max(68, waist)) - 68) / 50, e = w + 0.6;   // half widths: waist, ends
  const ski = `<path d="M0 -11C${e * 0.7} -9.6 ${e} -8 ${e} -6.4C${e} -3 ${w} -2 ${w} 1S${e} 6 ${e} 10.4H${-e}C${-e} 6 ${-w} 4 ${-w} 1S${-e} -3 ${-e} -6.4C${-e} -8 ${-e * 0.7} -9.6 0 -11z"/><path class="sk-bind" d="M${-w} -1.6h${2 * w}v1.5h${-2 * w}zM${-w} 2.6h${2 * w}v1.5h${-2 * w}z"/>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(7.4 12.2) rotate(-7)">${ski}</g><g transform="translate(16.6 12.2) rotate(7)">${ski}</g></svg>`;
}
const pickWaist = p => p.own ? p.own.waist : Math.round((p.need.ideal[0] + p.need.ideal[1]) / 2);
const skiLabel = p => p.own ? p.own.name : `Rent: ${p.need.kind.toLowerCase()}`;
// Under a day in the strip: the skis over the ski's name, or Rent
const skiTile = p => p ? `<div class="sk ${p.own ? 'own' : 'rent'}${p.rough ? ' rough' : ''}">${skiIcon(pickWaist(p))}<span>${p.own ? skiEsc(p.own.name) : 'Rent'}</span></div>` : '';

// The tapped day in full: what to take, why, and what to ask for at a rental shop
function skiDetail(b, date, resort) {
  const p = skiPick(b, date);
  if (!p) return '';
  const n = p.need, kind = n.kind.toLowerCase();
  // Your own location (resorts page) has no name to search shops by
  const place = !resort || resort.here ? '' : resort.name;
  const shops = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`ski rental ${place}`.trim())}`;
  const fit = p.best && skiFit(n, p.best), wider = p.best && skiSide(n, p.best) === 0;   // wider: not worth renting
  return `<div class="sk-day ${p.own ? 'own' : 'rent'}"><i class="sk-pic">${skiIcon(pickWaist(p))}</i><div>
      <p>Which ski${p.rough ? ' · rough guess this far out' : ''}</p>
      <h3>${p.own ? `Take your ${skiEsc(p.own.name)}` : `Rent a ${kind}`}</h3><small>${p.why}.</small></div></div>
    ${p.best ? `<p class="sk-how"><b>How your ${skiEsc(p.best.name)} would ski <span class="${fit.toLowerCase()}">${fit}</span></b>${n.how[skiSide(n, p.best)]}.</p>` : ''}
    <p class="sk-ideal">Ideal: ${kind}, ${n.ideal[0]}–${n.ideal[1]} mm underfoot, ${n.ask}. For example ${n.egs}.${wider || fit === 'Great' ? '' : ` <a href="${shops}" target="_blank" rel="noopener">Rental shops${place ? ' nearby' : ''}</a>`}</p>`;
}
// The list of skis, with a way to add and remove. onChange runs after each change
function mountSkis(el, onChange) {
  const draw = () => {
    el.querySelector('ul').innerHTML = mySkis().map((s, i) => `<li><i class="sk-pic">${skiIcon(s.waist)}</i><b>${skiEsc(s.name)}</b><span>${s.waist} mm</span><button type="button" data-drop="${i}" aria-label="Remove ${skiEsc(s.name)}">Remove</button></li>`).join('')
      || '<li class="muted">No skis yet, so every day says what to rent.</li>';
  };
  el.innerHTML = `<details class="sk-mine"><summary>My skis</summary><ul></ul>
    <form><label>Ski<input name="name" required maxlength="24" autocomplete="off" placeholder="Name"></label>
      <label>Width underfoot, mm<input name="waist" type="number" inputmode="numeric" required min="${WAIST[0]}" max="${WAIST[1]}" step="1" placeholder="e.g. 88"></label>
      <button>Add</button></form>
    <small>The width is the middle of the three numbers printed on the ski. Saved on this phone only.</small></details>`;
  draw();
  const change = list => { setSkis(list); draw(); onChange(); };
  el.querySelector('ul').addEventListener('click', ev => {
    const x = ev.target.closest('[data-drop]'); if (x) change(mySkis().filter((_, i) => i !== +x.dataset.drop));
  });
  el.querySelector('form').addEventListener('submit', ev => {
    ev.preventDefault();
    const s = { name: ev.target.name.value.trim(), waist: +ev.target.waist.value };
    if (!goodSki(s)) return;
    ev.target.reset();
    change([...mySkis(), s]);
  });
}
