// Ski day types: one name and one picture (img/days/<id>.svg) for what a day should feel like, from the
// forecast hours of build() in forecast-data.js. Shown under each day of the 15-day strip (snowbars.js)
// and, on a resort's page, spelled out for the day tapped. Rules are tested by tools/test_daytypes.js.
//
// A day is judged on its lift hours, 9:00 to 16:00, the night before (from 16:00, when the lifts closed)
// and the lift day before that. The first type in DAY_TYPES whose `is` is true wins, so what would spoil
// or make the day (wind, rain, fresh snow) comes before what the sky looks like.
const LIFTS_OPEN = 9, LIFTS_CLOSE = 16;
const DAY_FRESH_IN = 4;      // 10 cm since last lifts: powder
const DAY_LEFT_IN = 6;       // 15 cm in the 24 h before that: still some to find the day after
const DAY_DUST_IN = 1.2;     // 3 cm loose on the pistes: more than a clean groomer
const DAY_CHOP_IN = 2.4;     // 6 cm loose: skied into heaps by midday
const DAY_STORM_IN = 2;      // 5 cm while the lifts run: skiing in the storm
const DAY_FLURRY_IN = 0.4;   // 1 cm while the lifts run
const DAY_RAIN_IN = 0.04;    // 1 mm
const DAY_SUNNY = 0.75;      // share of the lift hours with sun: bluebird sky
const DAY_SUN = 0.55;        // sun for more than half the day
const DAY_WIND_MPH = 34;     // 55 km/h gusts at mid-mountain, averaged over the lift hours: more up top, where lifts close
const DAY_GUSTY_MPH = 25;    // 40 km/h: noticeable, and enough to spoil a bluebird day
const DAY_COLD_F = -4;       // -20 °C, the day's warmest "feels like"
const DAY_HEAVY_F = 31;      // -0.5 °C or warmer while there's fresh snow: it gets heavy
// Warm enough to soften the pistes: 5 °C from March, 8 °C in midwinter, when the low sun does little
// (a clear, dry midwinter day stays a sunny day however mild the air is)
const thawF = month => month >= 3 && month <= 10 ? 41 : 46;
const DAY_ROUGH = 7;         // from this many days ahead the sky is a rough guess (drawn fainter)

// "Bluebird" promises a great day, so it needs clean pistes and light wind as well as the sun
const clean = d => d.loose < DAY_DUST_IN && d.before < DAY_LEFT_IN && !d.thawed && !(d.gust >= DAY_GUSTY_MPH);

const DAY_TYPES = [
  { id: 'wind', name: 'Windy day', rule: () => `Gusts around ${U.windTxt(DAY_WIND_MPH)} ${U.windU} or more at mid-mountain: upper lifts may close`, is: d => d.gust >= DAY_WIND_MPH },
  { id: 'rain', name: 'Rain day', rule: () => 'More rain than snow at mid-mountain while the lifts run', is: d => d.water >= DAY_RAIN_IN && d.frac < 0.5 },
  { id: 'storm', name: 'Storm day', rule: () => `${dayAmt(DAY_STORM_IN)}+ falling while the lifts run: stay near the trees`, is: d => d.falling >= DAY_STORM_IN },
  { id: 'heavy', name: 'Heavy pow', rule: () => `${dayAmt(DAY_FRESH_IN)}+ fresh but near ${U.tempTxt(32)}${U.tempU}: deep and sticky, best early`, is: d => d.fresh >= DAY_FRESH_IN && d.high >= DAY_HEAVY_F },
  { id: 'bluebird-pow', name: 'Bluebird pow', rule: () => `${dayAmt(DAY_FRESH_IN)}+ fresh since last lifts, then sun nearly all day and little wind`, is: d => d.fresh >= DAY_FRESH_IN && d.sun >= DAY_SUNNY && !(d.gust >= DAY_GUSTY_MPH) },
  { id: 'powder', name: 'Powder day', rule: () => `${dayAmt(DAY_FRESH_IN)}+ fresh since last lifts, with some cloud or wind`, is: d => d.fresh >= DAY_FRESH_IN },
  { id: 'cold', name: 'Deep freeze', rule: () => `Feels like ${U.tempTxt(DAY_COLD_F)}${U.tempU} or colder even at its warmest`, is: d => d.feels != null && d.feels <= DAY_COLD_F },
  { id: 'leftover', name: 'Day-after pow', rule: () => `${dayAmt(DAY_LEFT_IN)}+ the day before and still cold: look for untracked corners`, is: d => d.before >= DAY_LEFT_IN && d.high < DAY_HEAVY_F && d.sun >= 0.35 },
  { id: 'slush', name: 'Slushy', rule: () => 'Warm, with no freeze overnight: soft and heavy pistes', is: d => d.high >= thawF(d.month) && d.night > 32 && !(thawF(d.month) > 41 && d.sun >= DAY_SUN) },
  { id: 'icy', name: 'Firm & icy', rule: () => 'Rain or a thaw in the last few days, then a freeze: sharp edges', is: d => d.thawed && d.night <= 30 && d.high <= 34 && d.loose < DAY_CHOP_IN },
  { id: 'choppy', name: 'Sunny & choppy', rule: () => 'Sun, but new or warm snow on the pistes gets pushed into heaps by midday', is: d => d.sun >= DAY_SUN && (d.loose >= DAY_CHOP_IN || d.before >= DAY_LEFT_IN || (d.loose >= DAY_DUST_IN && d.high >= DAY_HEAVY_F)) },
  { id: 'dusting', name: 'Fresh dusting', rule: () => `${dayAmt(DAY_DUST_IN)}+ of cold, fresh snow on the pistes and sun for most of the day`, is: d => d.loose >= DAY_DUST_IN && d.sun >= DAY_SUN },
  { id: 'flurries', name: 'Snow showers', rule: () => 'Light snow on and off, a small top-up', is: d => d.falling >= DAY_FLURRY_IN && !(d.sun >= DAY_SUNNY) },
  { id: 'spring', name: 'Spring laps', rule: () => 'March on: frozen overnight, sunny and soft by late morning', is: d => d.month >= 3 && d.month <= 6 && d.sun >= DAY_SUN && d.night <= 32 && d.high >= 37 },
  { id: 'bluebird', name: 'Bluebird', rule: () => 'Sun nearly all day, light wind and no fresh chop or refrozen snow on the pistes', is: d => d.sun >= DAY_SUNNY && clean(d) },
  { id: 'sunny', name: 'Sunny day', rule: () => 'Lots of sun, but wind or a recent thaw keeps it from being a true bluebird', is: d => d.sun >= DAY_SUNNY },
  { id: 'mixed', name: 'Sun & clouds', rule: () => 'Sun for a good part of the day', is: d => d.sun >= 0.35 },
  { id: 'flat', name: 'Flat light', rule: () => 'Grey sky, hard to read the snow: bring a low-light lens', is: d => d.sun != null },
];
const dayAmt = inches => `${U.snowTxt(inches)}${U.metric ? ' cm' : ''}`;

// The day's numbers. Open-Meteo's snow, rain and sunshine at an hour are for the hour before it, so
// 10:00 to 16:00 cover the lifts, and 17:00 the day before to 9:00 what fell since they last ran.
function dayFacts(b, date) {
  const prev = addDays(date, -1), prev2 = addDays(date, -2), all = b.allHours || b.hours;
  const from = `${prev2}T${LIFTS_CLOSE}:00`, shut = `${prev}T${LIFTS_CLOSE}:00`, open = `${date}T0${LIFTS_OPEN}:00`, close = `${date}T${LIFTS_CLOSE}:00`;
  const between = (lo, hi) => all.filter(h => h.t > lo && h.t <= hi);
  const lift = between(open, close), night = between(shut, open), before = between(from, shut);
  const vals = (a, f) => a.map(f).filter(v => v != null);
  const sum = (a, f) => vals(a, f).reduce((s, v) => s + v, 0);
  const mean = (a, f) => { const v = vals(a, f); return v.length ? sum(a, f) / v.length : null; };
  const most = (a, f) => { const v = vals(a, f); return v.length ? Math.max(...v) : null; };
  // A forecast saved before sunshine was asked for has only cloud cover, which counts thin high cloud as grey
  const sunOf = h => h.sun ?? (h.cc == null ? null : 1 - h.cc / 100);
  // Half a day of hours isn't enough to name it (the end of the models' range)
  if (vals(lift, h => h.snow).length < 4 && vals(lift, sunOf).length < 4) return null;
  const temps = vals(night, h => h.tempF), water = sum(lift, h => h.water);
  const month = +date.slice(5, 7), rainOf = h => (h.water || 0) * (1 - (h.frac ?? 1));
  const fresh = sum(night, h => h.snow), falling = sum(lift, h => h.snow);
  // Rain or a thaw in the three days before leaves a crust until enough new snow covers it
  const past = between(`${addDays(date, -3)}T0${LIFTS_OPEN}:00`, open);
  const soft = past.findLastIndex(h => rainOf(h) >= DAY_RAIN_IN / 2 || (h.t <= shut && h.tempF != null && h.tempF >= thawF(month)));
  const covered = soft < 0 ? 0 : sum(past.slice(soft + 1), h => h.snow);
  return {
    month, water, sun: mean(lift, sunOf),
    am: mean(lift.slice(0, 3), sunOf), pm: mean(lift.slice(-3), sunOf),
    fresh, falling, loose: fresh + falling, before: sum(before, h => h.snow),
    frac: water > 0 ? sum(lift, h => (h.water || 0) * (h.frac ?? 1)) / water : 1,
    thawed: soft >= 0 && covered < DAY_FRESH_IN,
    gust: mean(lift, h => h.wg), high: most(lift, h => h.tempF), feels: most(lift, h => h.app),
    night: temps.length ? Math.min(...temps) : null,
  };
}
// What the name leaves out: when the sky changes, and wind or cold worth packing for
function dayNotes(t) {
  const f = t.facts, out = [];
  if (f.am != null && f.pm != null && f.pm - f.am >= 0.4) out.push('Clears in the afternoon');
  if (f.am != null && f.pm != null && f.am - f.pm >= 0.4) out.push('Best sun in the morning');
  if (t.id !== 'wind' && f.gust >= DAY_GUSTY_MPH) out.push('Gusty');
  if (t.id !== 'cold' && f.feels != null && f.feels <= 5) out.push(`Feels like ${U.tempTxt(f.feels)}° at best`);
  return out;
}
// How the pistes are likely to ski, worked out from the weather alone (nobody has looked at them)
function dayPistes(t) {
  const f = t.facts;
  if (t.id === 'rain') return 'wet and heavy';
  if (t.id === 'slush') return 'slushy';
  if (t.id === 'icy') return 'hard and icy';
  if (t.id === 'spring') return 'firm early, soft by late morning';
  if (f.loose >= DAY_FRESH_IN) return 'deep at first, choppy and bumpy by midday';
  if (f.loose >= DAY_CHOP_IN || f.before >= DAY_LEFT_IN || (f.loose >= DAY_DUST_IN && f.high >= DAY_HEAVY_F)) return 'soft, choppy by midday';
  if (f.thawed) return f.night != null && f.night <= 32 ? 'firm or icy, mostly early' : 'soft and damp';
  if (f.gust >= DAY_GUSTY_MPH) return 'wind-scoured in places';
  if (f.loose >= DAY_DUST_IN) return 'groomed with a soft layer on top';
  return 'groomed, bumpier late in the day';
}
function dayType(b, date) {
  const facts = dayFacts(b, date);
  const type = facts && DAY_TYPES.find(t => t.is(facts));
  return type ? { ...type, facts, rough: date >= addDays(b.today, DAY_ROUGH) } : null;
}

// Each picture is a wide scene with its subject in the middle: the strip shows the middle square, the
// tapped day the whole of it
const dayPic = t => `<img class="dt-pic" src="img/days/${t.id}.svg" width="44" height="44" alt="" decoding="async">`;
const dayName = t => t.name.replace('&', '&amp;');
// Under a day in the strip: the picture over its name
const dayTile = t => t ? `<div class="dt${t.rough ? ' rough' : ''}">${dayPic(t)}<span>${dayName(t)}</span></div>` : '<div class="dt"></div>';

// The tapped day in full, for a resort's page: its scene (snow or rain falling in it), why it got the
// name, what else to know, and the numbers behind it
const DAY_FX = { storm: 'snow heavy', flurries: 'snow', rain: 'rain' };
function dayDetail(b, date) {
  const t = dayType(b, date);
  if (!t) return '<p class="muted small dt-none">Not enough forecast to name this day yet.</p>';
  const f = t.facts, notes = dayNotes(t);
  const amt = v => (v > 0.02 && U.snow(v) < 0.5 ? '&lt;1' : String(Math.round(U.snow(v)))) + (U.metric ? ' cm' : '"');
  const n = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  return `<div class="dt-hero"><img src="img/days/${t.id}.svg" width="320" height="128" alt="">${DAY_FX[t.id] ? `<i class="dt-fx ${DAY_FX[t.id]}"></i>` : ''}
      <div><p>${date === b.today ? 'Today' : `${dow(date)} ${dom(date)}`}${t.rough ? ' · rough guess this far out' : ''}</p><h3>${dayName(t)}</h3></div></div>
    <p class="dt-why">${t.rule()}.</p><p class="dt-piste"><b>Pistes:</b> likely ${dayPistes(t)}. <small>Estimated from the weather, not a piste report.</small></p>${notes.length ? `<p class="dt-notes">${notes.map(x => `<span>${x}</span>`).join('')}</p>` : ''}
    <div class="dt-facts">${n(amt(f.fresh), 'Fresh by 9:00')}${n(amt(f.falling), '9:00–16:00')}${f.sun == null ? '' : n(`${Math.round(f.sun * 100)}%`, 'Sun')}${f.high == null ? '' : n(`${U.tempTxt(f.high)}°`, 'High')}${f.gust == null ? '' : n(U.windTxt(f.gust), `Gusts ${U.windU}`)}</div>`;
}
const dayTypeKey = () => `<details class="dt-key"><summary>All day types</summary><ul>${DAY_TYPES.map(t => `<li>${dayPic(t)}<div><b>${dayName(t)}</b><small>${t.rule()}</small></div></li>`).join('')}</ul></details>`;
