// Ski day types: one name and one small picture (img/days/<id>.svg) for what a day should feel like,
// from the forecast hours of build() in forecast-data.js. Shown under each day of the 15-day strip
// (snowbars.js) and, on a resort's page, spelled out for the day tapped.
//
// A day is judged on its lift hours, 9:00 to 16:00, plus the snow that fell since the lifts closed the
// afternoon before. The first type in DAY_TYPES whose `is` is true wins, so what would spoil or make
// the day (lifts on hold, rain, fresh snow) comes before what the sky looks like.
const LIFTS_OPEN = 9, LIFTS_CLOSE = 16;
const DAY_FRESH_IN = 4;      // 10 cm since last lifts: powder
const DAY_STORM_IN = 2;      // 5 cm while the lifts run: skiing in the storm
const DAY_FLURRY_IN = 0.4;   // 1 cm while the lifts run
const DAY_SUNNY = 0.75;      // share of the lift hours with sun: a bluebird day, even if a model has a trace of snow
const DAY_WIND_MPH = 34;     // 55 km/h gusts at mid-mountain, averaged over the lift hours: more up top, where lifts close
const DAY_COLD_F = -4;       // -20 °C, the day's warmest "feels like"
const DAY_ROUGH = 7;         // from this many days ahead the sky is a rough guess (drawn fainter)

const DAY_TYPES = [
  { id: 'wind', name: 'Windy day', rule: () => `Gusts around ${U.windTxt(DAY_WIND_MPH)} ${U.windU} or more at mid-mountain: upper lifts may close`, is: d => d.gust >= DAY_WIND_MPH },
  { id: 'rain', name: 'Rain day', rule: () => 'More rain than snow at mid-mountain while the lifts run', is: d => d.rain >= 0.04 && d.frac < 0.5 },
  { id: 'storm', name: 'Storm day', rule: () => `${dayAmt(DAY_STORM_IN)}+ falling while the lifts run: stay near the trees`, is: d => d.falling >= DAY_STORM_IN },
  { id: 'bluebird-pow', name: 'Bluebird pow', rule: () => `${dayAmt(DAY_FRESH_IN)}+ fresh since last lifts, then sunshine`, is: d => d.fresh >= DAY_FRESH_IN && d.sun >= 0.55 },
  { id: 'powder', name: 'Powder day', rule: () => `${dayAmt(DAY_FRESH_IN)}+ fresh since last lifts, under more cloud`, is: d => d.fresh >= DAY_FRESH_IN },
  { id: 'cold', name: 'Deep freeze', rule: () => `Feels like ${U.tempTxt(DAY_COLD_F)}${U.tempU} or colder even at its warmest`, is: d => d.feels != null && d.feels <= DAY_COLD_F },
  { id: 'flurries', name: 'Snow showers', rule: () => 'Light snow on and off, a small top-up', is: d => d.falling >= DAY_FLURRY_IN && !(d.sun >= DAY_SUNNY) },
  { id: 'spring', name: 'Spring laps', rule: () => 'March on: frozen overnight, sunny and soft by late morning', is: d => d.month >= 3 && d.month <= 6 && d.sun >= 0.55 && d.night <= 32 && d.high >= 37 },
  { id: 'bluebird', name: 'Bluebird', rule: () => `Sun nearly all day, less than ${dayAmt(DAY_FRESH_IN)} fresh`, is: d => d.sun >= DAY_SUNNY },
  { id: 'mixed', name: 'Sun & clouds', rule: () => 'Sun for a good part of the day', is: d => d.sun >= 0.35 },
  { id: 'flat', name: 'Flat light', rule: () => 'Grey sky, hard to read the snow: bring a low-light lens', is: d => d.sun != null },
];
const dayAmt = inches => `${U.snowTxt(inches)}${U.metric ? ' cm' : ''}`;

// The day's numbers. Open-Meteo's snow, rain and sunshine at an hour are for the hour before it, so
// 10:00 to 16:00 cover the lifts, and 17:00 the day before to 9:00 what fell since they last ran.
function dayFacts(b, date) {
  const before = addDays(date, -1), hs = b.allHours || b.hours;
  const lift = hs.filter(h => dateOf(h.t) === date && hourOf(h.t) > LIFTS_OPEN && hourOf(h.t) <= LIFTS_CLOSE);
  const night = hs.filter(h => (dateOf(h.t) === before && hourOf(h.t) > LIFTS_CLOSE) || (dateOf(h.t) === date && hourOf(h.t) <= LIFTS_OPEN));
  const vals = (a, f) => a.map(f).filter(v => v != null);
  const sum = (a, f) => vals(a, f).reduce((s, v) => s + v, 0);
  const mean = (a, f) => { const v = vals(a, f); return v.length ? sum(a, f) / v.length : null; };
  const most = (a, f) => { const v = vals(a, f); return v.length ? Math.max(...v) : null; };
  const temps = vals(night, h => h.tempF), water = sum(lift, h => h.water);
  // A forecast saved before sunshine was asked for has only cloud cover, which counts thin high cloud as grey
  const sun = mean(lift, h => h.sun ?? (h.cc == null ? null : 1 - h.cc / 100));
  if (!lift.length || (sun == null && !vals(lift, h => h.snow).length)) return null;
  return {
    month: +date.slice(5, 7), sun, water,
    fresh: sum(night, h => h.snow), falling: sum(lift, h => h.snow),
    frac: water > 0 ? sum(lift, h => h.water * (h.frac ?? 1)) / water : 1, rain: water,
    gust: mean(lift, h => h.wg), high: most(lift, h => h.tempF), feels: most(lift, h => h.app),
    night: temps.length ? Math.min(...temps) : null,
  };
}
function dayType(b, date) {
  const facts = dayFacts(b, date);
  const type = facts && DAY_TYPES.find(t => t.is(facts));
  return type ? { ...type, facts, rough: date >= addDays(b.today, DAY_ROUGH) } : null;
}

const dayPic = (t, cls = '') => `<img class="dt-pic${cls}" src="img/days/${t.id}.svg" width="48" height="48" alt="" decoding="async">`;
// Under a day in the strip: the picture over its name
const dayTile = t => t ? `<div class="dt${t.rough ? ' rough' : ''}">${dayPic(t)}<span>${t.name.replace('&', '&amp;')}</span></div>` : '<div class="dt"></div>';

// The tapped day in full, for a resort's page: picture, name, and the numbers behind it
function dayDetail(b, date) {
  const t = dayType(b, date);
  if (!t) return '';
  const f = t.facts, amt = v => v < 0.2 ? '0' : v < 0.5 ? '&lt;1' : U.snowTxt(v);
  const unit = U.metric ? ' cm' : '';
  const n = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  return `<div class="dt-day">${dayPic(t)}<div><p>${date === b.today ? 'Today' : `${dow(date)} ${dom(date)}`}${t.rough ? ' · rough guess this far out' : ''}</p><h3>${t.name.replace('&', '&amp;')}</h3><small>${t.rule()}</small></div></div>
    <div class="dt-facts">${n(amt(f.fresh) + unit, 'Fresh by 9:00')}${n(amt(f.falling) + unit, '9:00–16:00')}${f.sun == null ? '' : n(`${Math.round(f.sun * 100)}%`, 'Sun')}${f.high == null ? '' : n(`${U.tempTxt(f.high)}°`, 'High')}${f.gust == null ? '' : n(U.windTxt(f.gust), `Gusts ${U.windU}`)}</div>`;
}
const dayTypeKey = () => `<details class="dt-key"><summary>All day types</summary><ul>${DAY_TYPES.map(t => `<li>${dayPic(t)}<div><b>${t.name.replace('&', '&amp;')}</b><small>${t.rule()}</small></div></li>`).join('')}</ul></details>`;
