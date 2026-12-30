// How your ski suits the snow in the morning and in the afternoon, from Perfect to No, in one small row for the day tapped on a resort's page, with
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

// In order; the first whose `is` is true wins, and the last always is. skiRide() says how your ski does in it
const SKI_NEEDS = [
  { id: 'deep', kind: 'freeride ski', ideal: [100, 112], ok: [92, 125], is: f => f.skied >= DEEP_IN && f.frac >= 0.5 },
  { id: 'fresh', kind: 'all-mountain ski', ideal: [92, 104], ok: [84, 118], is: f => f.skied >= FRESH_IN && f.frac >= 0.5 },
  { id: 'wet', kind: 'all-mountain ski', ideal: [88, 100], ok: [80, 112], is: f => f.water >= DAY_RAIN_IN && f.frac < 0.5 },
  { id: 'icy', kind: 'carving ski', ideal: [68, 80], ok: [WAIST[0], 90], is: f => skiIcy(f) && f.skied < TOPUP_IN },
  { id: 'soft', kind: 'all-mountain ski', ideal: [88, 100], ok: [80, 112], is: f => f.skied >= TOPUP_IN || f.before >= FRESH_IN || skiWarm(f) },
  { id: 'piste', kind: 'piste ski', ideal: [72, 88], ok: [WAIST[0], 104], is: () => true },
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
const SKI_NOON = 12;
// The day's facts, plus the snow, rain, warmth and wind of its morning and afternoon (null when hours are missing)
function skiFacts(b, date) {
  const f = dayFacts(b, date);
  if (!f) return null;
  const lift = (b.allHours || b.hours).filter(h => h.t.slice(0, 10) === date && +h.t.slice(11, 13) > LIFTS_OPEN && +h.t.slice(11, 13) <= LIFTS_CLOSE);
  const half = hs => {
    const vals = k => hs.map(h => h[k]).filter(v => v != null), sum = a => a.reduce((x, y) => x + y, 0), wg = vals('wg');
    if (vals('snow').length < 2) return null;
    return {
      snow: sum(vals('snow')), high: vals('tempF').length ? Math.max(...vals('tempF')) : null, gust: wg.length ? sum(wg) / wg.length : 0,
      rain: sum(hs.map(h => (h.water || 0) * (1 - (h.frac ?? 1)))), water: sum(vals('water')),
    };
  };
  const pm = h => +h.t.slice(11, 13) > SKI_NOON;
  return { ...f, skied: f.fresh + f.falling, morning: half(lift.filter(h => !pm(h))), afternoon: half(lift.filter(pm)) };
}
function skiPick(b, date) {
  const f = skiFacts(b, date);
  if (!f) return null;
  const need = SKI_NEEDS.find(n => n.is(f)), mid = (need.ideal[0] + need.ideal[1]) / 2;
  const ski = [...mySkis()].sort((x, y) => Math.abs(x.waist - mid) - Math.abs(y.waist - mid))[0] || null;   // your closest to ideal
  return { need, ski, ride: ski ? skiRide(need, ski, f) : [], rough: date >= addDays(b.today, DAY_ROUGH) };
}
// [{ when, ok, vibe }]: morning and afternoon, or one line when the whole day skis the same. ok is Perfect, Great,
// Good, OK or No; only No brings up renting
function skiRide(n, s, f) {
  const all = (ok, vibe) => [{ when: 'All day', ok, vibe }];
  if (s.waist > n.ok[1]) return all('No', n.id === 'icy' ? 'Too wide for ice' : 'Wider than you need');
  if (s.waist < n.ok[0]) return all('OK', 'Sinks a bit in the soft snow');
  if (n.id === 'icy') return all('Great', 'Grips on hard, icy pistes');
  const best = s.waist >= n.ideal[0] && s.waist <= n.ideal[1] ? 'Perfect' : 'Great';
  const am = f.morning && skiMorning(f, f.morning, s, best), pm = f.afternoon && skiAfternoon(f, f.afternoon, s);
  if (am && pm && am[0] === pm[0] && am[1] === pm[1]) return all(...am);
  return [am && { when: 'Morning', ok: am[0], vibe: am[1] }, pm && { when: 'Afternoon', ok: pm[0], vibe: pm[1] }].filter(Boolean);
}
const skiRain = h => h.rain >= DAY_RAIN_IN / 2 && h.rain > h.water / 2;
const skiFroze = f => f.thawed && f.fresh < DAY_CHOP_IN && f.night != null && f.night <= 32;   // thawed, then froze: a wide ski slips on the hard patches
// What fell overnight is still lying there, and the rest was groomed
function skiMorning(f, h, s, best) {
  const lying = f.fresh + h.snow, heavy = h.high >= DAY_HEAVY_F, windy = h.gust >= DAY_GUSTY_MPH, wide = s.waist > 90;
  if (skiRain(h)) return ['OK', 'Wet snow, slow and heavy'];
  if (lying >= FRESH_IN) {
    const deep = lying >= DEEP_IN;
    if (heavy) return ['Good', deep ? 'Deep but heavy snow' : 'Fresh but heavy snow'];
    if (windy) return ['Good', deep ? 'Deep, wind-packed in places' : 'Fresh, wind-packed in places'];
    return [best, deep ? 'Deep, light powder' : 'Fresh, light powder'];
  }
  if (skiFroze(f)) {
    if (!wide) return ['Good', 'Grips on the icy patches'];
    return ['OK', lying >= TOPUP_IN ? 'Icy patches under new snow' : 'Icy patches'];
  }
  if (lying >= TOPUP_IN) {
    if (heavy) return ['Good', 'Damp new snow on the pistes'];
    if (windy) return ['Good', 'Soft, but blown bare in places'];
    return lying >= DAY_CHOP_IN ? [best, 'Soft new snow on the pistes'] : ['Great', 'Thin soft layer on the pistes'];
  }
  if (windy) return [wide ? 'OK' : 'Good', 'Wind-scoured, hard in places'];
  if (f.before >= FRESH_IN) return ['Great', 'Soft, groomed snow'];
  if (f.thawed || h.high >= thawF(f.month)) return ['Good', 'Soft, damp pistes'];
  return wide ? ['Good', 'Smooth pistes, long fast turns'] : [best, 'Smooth pistes, quick turns'];
}
// By now the morning's snow is skied up, unless more is falling or it has warmed up
function skiAfternoon(f, h, s) {
  const heavy = h.high >= DAY_HEAVY_F, windy = h.gust >= DAY_GUSTY_MPH, wide = s.waist > 90, warm = h.high >= thawF(f.month);
  if (skiRain(h)) return ['OK', 'Wet snow, slow and heavy'];
  if (h.snow >= DAY_STORM_IN) return heavy ? ['Good', 'Heavy snow still piling up'] : ['Great', 'New snow keeps filling in'];
  if (f.skied >= FRESH_IN) return heavy ? ['OK', 'Heavy chop and bumps'] : ['Good', 'Chopped up, soft bumps'];
  if (warm) return skiFroze(f) ? ['Great', 'Softened by the sun and warmth'] : ['Good', 'Slushy, softer turns'];
  if (skiFroze(f)) {
    if (h.high > 32) return ['Good', 'Ice softens a little'];
    return wide ? ['OK', f.skied >= TOPUP_IN ? 'New snow skied off, icy patches' : 'Icy patches'] : ['Good', 'Grips on the icy patches'];
  }
  if (f.skied >= DAY_CHOP_IN) return heavy ? ['Good', 'Heavy, pushed into piles'] : ['Great', 'Soft and choppy'];
  if (f.skied >= TOPUP_IN) return ['Good', 'New snow skied off, firmer'];
  if (windy) return [wide ? 'OK' : 'Good', 'Wind-scoured, hard in places'];
  if (f.before >= FRESH_IN) return ['Good', 'Soft small bumps'];
  if (f.thawed) return ['Good', 'Soft, damp pistes'];
  return ['Good', 'Bumpier, scraped in places'];
}

// A pair of skis, drawn as wide as the ski is (70 mm slim, 115 mm fat): pointed tips, narrower waist
function skiIcon(waist) {
  const w = 1.1 + 1.3 * (Math.min(118, Math.max(68, waist)) - 68) / 50, e = w + 0.6;   // half widths: waist, ends
  const ski = `<path d="M0 -11C${e * 0.7} -9.6 ${e} -8 ${e} -6.4C${e} -3 ${w} -2 ${w} 1S${e} 6 ${e} 10.4H${-e}C${-e} 6 ${-w} 4 ${-w} 1S${-e} -3 ${-e} -6.4C${-e} -8 ${-e * 0.7} -9.6 0 -11z"/><path class="sk-bind" d="M${-w} -1.6h${2 * w}v1.5h${-2 * w}zM${-w} 2.6h${2 * w}v1.5h${-2 * w}z"/>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(7.4 12.2) rotate(-7)">${ski}</g><g transform="translate(16.6 12.2) rotate(7)">${ski}</g></svg>`;
}
// The tapped day: your ski, how it suits, and the ideal one
function skiDetail(b, date, resort) {
  const p = skiPick(b, date);
  if (!p) return '';
  const n = p.need, rent = !p.ski || p.ride[0]?.ok === 'No';
  // Your own location (resorts page) has no name to search shops by
  const shops = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`ski rental ${!resort || resort.here ? '' : resort.name}`.trim())}`;
  const lines = p.ride.map(r => `<p class="${r.ok.toLowerCase()}"><b>${r.when}</b> <span>${r.ok}</span> ${r.vibe}</p>`).join('');
  return `<div class="sk-day ${p.ski ? (p.ride[0]?.ok || '').toLowerCase() : 'no'}"><i class="sk-pic">${skiIcon(p.ski ? p.ski.waist : n.ideal[0])}</i><div>
      ${p.ski ? `<h3>${skiEsc(p.ski.name)}${p.rough ? ' <small>rough guess</small>' : ''}</h3>${lines}` : ''}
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
