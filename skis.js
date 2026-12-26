// Is your ski right for the day: yes, OK or no, in one small row for the day tapped on a resort's page, with
// the ideal ski for that day. Your skis are kept on this phone ("My skis"). Kept short on purpose: no specs.
//
// The day's snow (dayFacts() in daytypes.js) decides, by width underfoot in mm: wide floats in soft snow, narrow
// holds an edge on hard snow. `ideal` is best on the piste and just beside it; `ok` still does the job. Wider
// than `ok` is a no, and the only time renting comes up; narrower is just OK, as a wider ski isn't worth renting.
const SKIS_KEY = 'alps.skis';
const MY_SKIS = [{ name: 'Pandora 99', waist: 99 }];   // until "My skis" is changed on this phone
const WAIST = [60, 140];     // widths accepted for a ski, mm
const DEEP_IN = 24.51 / 2.54;   // 25 cm to ski in: past what a 99 mm all-mountain ski floats well in
const FRESH_IN = DAY_FRESH_IN;   // 10 cm
const TOPUP_IN = DAY_DUST_IN;    // 3 cm: enough to soften a hard piste
// Warm enough to turn the pistes to slush, or to corn on a sunny spring day
const skiWarm = f => ['slush', 'spring'].some(id => DAY_TYPES.find(t => t.id === id).is(f));

const skiIcy = f => DAY_TYPES.find(t => t.id === 'icy').is(f);

// In order; the first whose `is` is true wins, and the last always is. yes: how a ski of the right width does
const SKI_NEEDS = [
  { id: 'deep', kind: 'freeride ski', ideal: [100, 112], ok: [92, 125], yes: 'Floats well in deep snow', is: f => f.skied >= DEEP_IN && f.frac >= 0.5 },
  { id: 'fresh', kind: 'all-mountain ski', ideal: [92, 104], ok: [84, 118], yes: 'Great in fresh snow', is: f => f.skied >= FRESH_IN && f.frac >= 0.5 },
  { id: 'wet', kind: 'all-mountain ski', ideal: [88, 100], ok: [80, 112], yes: 'Fine in wet snow', is: f => f.water >= DAY_RAIN_IN && f.frac < 0.5 },
  { id: 'icy', kind: 'carving ski', ideal: [68, 80], ok: [WAIST[0], 90], yes: 'Holds on hard snow', is: f => skiIcy(f) && f.skied < TOPUP_IN },
  { id: 'soft', kind: 'all-mountain ski', ideal: [88, 100], ok: [80, 112], yes: 'Great on soft pistes', is: f => f.skied >= TOPUP_IN || f.before >= FRESH_IN || skiWarm(f) },
  { id: 'piste', kind: 'piste ski', ideal: [72, 88], ok: [WAIST[0], 104], yes: 'Good on groomed pistes', is: () => true },
];
const skiEsc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- the skis you own ----------
const goodSki = s => typeof s?.name === 'string' && s.name.trim() && s.waist >= WAIST[0] && s.waist <= WAIST[1];
let skisNow = null;   // also holds the list for this visit when the phone won't store it
function mySkis() {
  if (skisNow) return skisNow;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SKIS_KEY)); } catch { /* storage unavailable: the default */ }
  // A list emptied on purpose stays empty; a damaged one goes back to the default
  const ok = Array.isArray(saved) ? saved.filter(goodSki) : null;
  return skisNow = ok && (ok.length || !saved.length) ? ok : MY_SKIS;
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
  const ski = [...mySkis()].sort((x, y) => Math.abs(x.waist - mid) - Math.abs(y.waist - mid))[0] || null;   // your closest to ideal
  return { need, ski, ...(ski && skiVerdict(need, ski, f)), rough: date >= addDays(b.today, DAY_ROUGH) };
}
function skiVerdict(n, s, f) {
  if (s.waist > n.ok[1]) return { ok: 'No', vibe: n.id === 'icy' ? 'Too wide for ice' : 'Wider than you need' };
  if (s.waist < n.ok[0]) return { ok: 'OK', vibe: 'Sinks a bit in the soft snow' };
  // Thawed, then froze: a wide ski slips on the hard patches
  if (s.waist > 90 && (n.id === 'soft' && skiIcy(f) || n.id === 'piste' && f.thawed && f.night != null && f.night <= 32)) return { ok: 'OK', vibe: 'Watch for icy patches' };
  return { ok: 'Yes', vibe: n.yes };
}

// A pair of skis, drawn as wide as the ski is (70 mm slim, 115 mm fat): pointed tips, narrower waist
function skiIcon(waist) {
  const w = 1.1 + 1.3 * (Math.min(118, Math.max(68, waist)) - 68) / 50, e = w + 0.6;   // half widths: waist, ends
  const ski = `<path d="M0 -11C${e * 0.7} -9.6 ${e} -8 ${e} -6.4C${e} -3 ${w} -2 ${w} 1S${e} 6 ${e} 10.4H${-e}C${-e} 6 ${-w} 4 ${-w} 1S${-e} -3 ${-e} -6.4C${-e} -8 ${-e * 0.7} -9.6 0 -11z"/><path class="sk-bind" d="M${-w} -1.6h${2 * w}v1.5h${-2 * w}zM${-w} 2.6h${2 * w}v1.5h${-2 * w}z"/>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(7.4 12.2) rotate(-7)">${ski}</g><g transform="translate(16.6 12.2) rotate(7)">${ski}</g></svg>`;
}
// The tapped day: your ski, yes or no, and the ideal one
function skiDetail(b, date, resort) {
  const p = skiPick(b, date);
  if (!p) return '';
  const n = p.need, rent = !p.ski || p.ok === 'No';
  // Your own location (resorts page) has no name to search shops by
  const shops = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`ski rental ${!resort || resort.here ? '' : resort.name}`.trim())}`;
  return `<div class="sk-day ${p.ski ? p.ok.toLowerCase() : 'no'}"><i class="sk-pic">${skiIcon(p.ski ? p.ski.waist : n.ideal[0])}</i><div>
      ${p.ski ? `<h3>${skiEsc(p.ski.name)} <span>${p.ok}</span></h3><p>${p.vibe}${p.rough ? ' (rough guess)' : ''}</p>` : ''}
      <small>Ideal: ${n.kind}, ${n.ideal[0]}–${n.ideal[1]} mm${rent ? ` <a href="${shops}" target="_blank" rel="noopener">Rent one</a>` : ''}</small></div></div>`;
}
// The list of skis, with a way to add and remove. onChange runs after each change
function mountSkis(el, onChange) {
  const draw = () => {
    el.querySelector('ul').innerHTML = mySkis().map((s, i) => `<li><i class="sk-pic">${skiIcon(s.waist)}</i><b>${skiEsc(s.name)}</b><span>${s.waist} mm</span><button type="button" data-drop="${i}" aria-label="Remove ${skiEsc(s.name)}">Remove</button></li>`).join('')
      || '<li class="muted">No skis yet, so each day just shows the ideal one.</li>';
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
