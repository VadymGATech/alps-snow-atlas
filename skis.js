// Which ski to take: one of the skis you own (kept on this phone, "My skis" on a resort's page), or
// what to rent when none of them suits the day. Shown as a small pair of skis under each day of the
// 15-day strip (snowbars.js) and spelled out for the day tapped on a resort's page.
//
// The day's snow (dayFacts() in daytypes.js) decides what is ideal, as a width underfoot in mm: wide
// floats in deep snow, narrow holds an edge on hard snow. `ideal` is what to ask a rental shop for;
// `ok` is what does the job well enough that renting isn't worth the money. The owned ski closest to
// ideal is the pick if it is inside `ok`; otherwise the pick is to rent.
const SKIS_KEY = 'alps.skis';
const MY_SKIS = [{ name: 'Pandora 99', waist: 99 }];   // until "My skis" is changed on this phone
const WAIST = [60, 140];     // widths accepted for a ski, mm
const DEEP_IN = 10;          // 25 cm to ski in: past what a 99 mm all-mountain ski floats well in
const FRESH_IN = 4;          // 10 cm
const TOPUP_IN = 1.2;        // 3 cm: enough to soften a hard piste
const THAW_F = 35.5;         // 2 °C: the snow got wet
const REFREEZE_F = 30;       // -1 °C: and froze hard again

// In order; the first whose `is` is true wins, and the last always is
const SKI_NEEDS = [
  { id: 'deep', kind: 'Powder ski', ideal: [108, 118], ok: [104, 125], egs: 'Salomon QST Blank, Blizzard Sheeva 11',
    ask: 'wide, with a rockered tip', why: f => `${skiAmt(f.skied)} of new snow: a wide ski floats, a narrower one sinks`, is: f => f.skied >= DEEP_IN },
  { id: 'fresh', kind: 'Freeride ski', ideal: [96, 108], ok: [92, 120], egs: 'Nordica Enforcer 100 or Santa Ana 98',
    ask: 'mid-wide, for soft and cut-up snow', why: f => `${skiAmt(f.skied)} of new snow: wide enough to float, still easy on the piste`, is: f => f.skied >= FRESH_IN && f.frac >= 0.5 },
  { id: 'wet', kind: 'All-mountain ski', ideal: [88, 100], ok: [80, 112], egs: 'Völkl Kendo 88, Blizzard Black Pearl 88',
    ask: 'mid-width, for wet snow', why: () => 'Rain or wet snow: some width helps in the slush', is: f => f.rain >= 0.04 && f.frac < 0.5 },
  { id: 'icy', kind: 'Carving ski', ideal: [68, 80], ok: [WAIST[0], 90], egs: 'Faction Dancer 79',
    ask: 'narrow, with freshly sharpened edges', why: () => 'Thawed, then froze again: hard, icy pistes need a narrow ski that holds an edge', is: f => f.thawed && f.skied < TOPUP_IN && f.high != null && f.high <= REFREEZE_F },
  { id: 'soft', kind: 'All-mountain ski', ideal: [88, 100], ok: [80, 112], egs: 'Völkl Kendo 88, Blizzard Black Pearl 88',
    ask: 'mid-width, for soft snow', why: f => f.high >= 37 ? 'Warm, softening snow: some width helps in the slush' : 'A little new snow on the pistes: an all-round ski is right', is: f => f.skied >= TOPUP_IN || f.recent >= FRESH_IN || f.high >= 37 },
  { id: 'piste', kind: 'Piste ski', ideal: [72, 88], ok: [WAIST[0], 104], egs: 'Faction Dancer 79, Stöckli Stormrider 88',
    ask: 'narrower, for carving', why: f => f.high == null ? 'Mostly groomed runs' : 'Little new snow, so mostly groomed runs', is: () => true },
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
// What the ski needs to know beyond the day itself: snow left from the day before, and whether the
// snow got wet since the morning before (open lifts the day before to this morning)
function skiFacts(b, date) {
  const f = dayFacts(b, date);
  if (!f) return null;
  const before = addDays(date, -1), prev = dayFacts(b, before);
  const since = (b.allHours || b.hours).filter(h => (dateOf(h.t) === before && hourOf(h.t) > 9) || (dateOf(h.t) === date && hourOf(h.t) <= 9));
  const thawed = since.some(h => h.tempF >= THAW_F || (h.water >= 0.01 && (h.frac ?? 1) < 0.5));
  return { ...f, skied: f.fresh + f.falling, recent: prev ? prev.fresh + prev.falling : 0, thawed };
}
function skiPick(b, date) {
  const f = skiFacts(b, date);
  if (!f) return null;
  const need = SKI_NEEDS.find(n => n.is(f)), mid = (need.ideal[0] + need.ideal[1]) / 2;
  const own = mySkis().filter(s => s.waist >= need.ok[0] && s.waist <= need.ok[1])
    .sort((x, y) => Math.abs(x.waist - mid) - Math.abs(y.waist - mid))[0] || null;
  return { need, own, why: need.why(f), rough: date >= addDays(b.today, DAY_ROUGH) };
}

// A pair of skis, drawn as wide as the ski is (70 mm slim, 115 mm fat)
function skiIcon(waist) {
  const w = 3 + 3.6 * (Math.min(118, Math.max(68, waist)) - 68) / 50;
  const one = x => `<path d="M${x - w / 2} 21.5V6.5C${x - w / 2} 4 ${x - w / 4} 2.2 ${x} 2.2S${x + w / 2} 4 ${x + w / 2} 6.5v15z"/><path class="sk-bind" d="M${x - w / 2} 12.2h${w}v3.4h${-w}z"/>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${one(7.2)}${one(16.8)}</svg>`;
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
  return `<div class="sk-day ${p.own ? 'own' : 'rent'}"><i class="sk-pic">${skiIcon(pickWaist(p))}</i><div>
      <p>Which ski${p.rough ? ' · rough guess this far out' : ''}</p>
      <h3>${p.own ? `Take your ${skiEsc(p.own.name)}` : `Rent a ${kind}`}</h3><small>${p.why}.</small></div></div>
    <div class="sk-rent"><p><b>${p.own ? 'Ideal if you rent' : 'Ask for'}:</b> ${p.own ? `${kind}, ` : ''}${n.ideal[0]}–${n.ideal[1]} mm underfoot, ${n.ask}. For example ${n.egs}.</p>
      <a href="${shops}" target="_blank" rel="noopener">Rental shops${place ? ' nearby' : ''}</a></div>`;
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
