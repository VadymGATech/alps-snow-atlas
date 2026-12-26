// Avalanche data shared by the backcountry map and the resort pages. Alps version: the European
// avalanche services' daily danger levels through EAWS (the European Avalanche Warning Services),
// as published for every micro-region in one file a day by avalanche.report
// (static.avalanche.report/eaws_bulletins/<date>/<date>.ratings.json, open to any page). Each region
// has its highest level for the day, and :high / :low for above and below the elevation line where
// the service splits it. The micro-region shapes are data/eaws_alps.geojson (EAWS, CC0).

// European avalanche danger scale (EAWS): names and the standard colours
const DANGER = [
  null,
  { name: 'Low', color: '#ccff66', ink: '#1a2600' },
  { name: 'Moderate', color: '#ffff00', ink: '#1d1a00' },
  { name: 'Considerable', color: '#ff9900', ink: '#1f1000' },
  { name: 'High', color: '#ff0000', ink: '#fff' },
  { name: 'Very high', color: '#000000', ink: '#fff', border: '#ff0000' },
];
// The full bulletin for a region, from the service that writes it
const BULLETIN_LINKS = [
  [/^CH-/, 'SLF', 'https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/'],
  [/^FR-/, 'Météo-France', 'https://meteofrance.com/meteo-montagne'],
  [/^(AT-07|IT-32)/, 'avalanche.report', 'https://avalanche.report/bulletin/latest'],
  [/^AT-02/, 'LWD Kärnten', 'https://lawinenwarndienst.ktn.gv.at/'],
  [/^AT-03/, 'LWD Niederösterreich', 'https://www.lawinenwarndienst-niederoesterreich.at/'],
  [/^AT-04/, 'LWD Oberösterreich', 'https://www.land-oberoesterreich.gv.at/lawinenwarndienst.htm'],
  [/^AT-05/, 'LWD Salzburg', 'https://lawine.salzburg.at/'],
  [/^AT-06/, 'LWD Steiermark', 'https://www.lawine-steiermark.at/'],
  [/^AT-08/, 'LWD Vorarlberg', 'https://www.vorarlberg.at/lawine'],
  [/^DE-BY/, 'Lawinenwarndienst Bayern', 'https://www.lawinenwarndienst.bayern.de/'],
  [/^IT-/, 'AINEVA', 'https://bollettini.aineva.it/'],
  [/^SI/, 'ARSO', 'https://meteo.arso.gov.si/met/en/mountain/'],
];
const EAWS_MAP = 'https://www.avalanches.org/';
const bulletinFor = id => { const b = BULLETIN_LINKS.find(([re]) => re.test(id || '')); return b ? { by: b[1], url: b[2] } : { by: 'EAWS', url: EAWS_MAP }; };

// Red-flag thresholds, each with its source
const FLAGS = {
  newSnowIn: 12,      // avalanche.org, "Loading / Loading Rate": 30 cm (a foot) of new snow in 24 hours
  waterIn: 1,         // avalanche.org, same page: 25 mm (an inch) of snow water equivalent in 24 hours
  windMph: 15,        // Avalanche Canada glossary, "wind transport": 25–40 km/h builds wind slabs best
};

const AVY_SAVED_H = 72;   // a saved copy older than this isn't shown
const RATINGS = d => `https://static.avalanche.report/eaws_bulletins/${d}/${d}.ratings.json`;
// The day in Central European time (the bulletins' day; Chamonix to Vienna all keep it)
const alpsDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(ms);
const dayShift = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
// Only the Alps' plain, :high and :low keys are kept, so a day is a few kB to save
const ALPS_ID = /^(AT|CH|DE-BY|FR|IT|SI)/;
const dayFiles = {}, dayAt = {};
function ratingsFor(date) {
  // Today's is asked for again after half an hour: services update it during the day
  if (date === alpsDay() && Date.now() - (dayAt[date] || 0) > 30 * 60e3) delete dayFiles[date];
  if (!dayFiles[date]) dayAt[date] = Date.now();
  dayFiles[date] ||= fetch(RATINGS(date), { signal: AbortSignal.timeout(15000) })
    .then(r => { if (!r.ok) throw new Error(`${r.status} from the EAWS feed`); return r.json(); })
    .then(j => Object.fromEntries(Object.entries(j.maxDangerRatings || {}).filter(([k]) => ALPS_ID.test(k) && !/:(am|pm)$/.test(k) && !/:(high|low):/.test(k))))
    .catch(e => { delete dayFiles[date]; throw e; });
  return dayFiles[date];
}
// Today's levels for every Alps region, and the last 7 days for one region (history), as
// { date, ratings, zone: { id, name, level, high, low, start, end, link, by }, history }.
// Level 0 means no bulletin for that region that day (shown as no rating).
async function fetchAvalanche(region, name, { history = false } = {}) {
  const key = 'avy-eaws-v1';
  const today = alpsDay();
  let c = null;
  try { c = JSON.parse(localStorage.getItem(key)); } catch { /* storage unavailable */ }
  let ratings = c?.date === today && Date.now() - c.at < 30 * 60e3 ? c.ratings : null;
  if (!ratings) {
    ratings = await ratingsFor(today);
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), date: today, ratings })); } catch { /* quota */ }
  }
  const out = { date: today, ratings, zone: zoneOf(ratings, region, name, today) };
  if (history && region) {
    const days = Array.from({ length: 7 }, (_, i) => dayShift(today, i - 6));
    const got = await Promise.allSettled(days.map(d => d === today ? ratings : ratingsFor(d)));
    out.history = days.map((d, i) => ({ date: d, rating: got[i].status === 'fulfilled' ? (got[i].value[region] || null) : null }));
  }
  return out;
}
function zoneOf(ratings, id, name, date) {
  if (!id) return null;
  const v = k => ratings?.[k] || null;
  const b = bulletinFor(id);
  return { id, name: name || id, level: v(id), high: v(id + ':high'), low: v(id + ':low'),
    start: date + 'T00:00:00+01:00', end: date + 'T23:59:59+01:00', link: b.url, by: b.by };
}
// The last copy fetchAvalanche saved (up to AVY_SAVED_H old), marked with when: drawn at once, and kept
// when there's no signal to fetch a new one
function savedAvalanche(region, name) {
  try {
    const c = JSON.parse(localStorage.getItem('avy-eaws-v1'));
    if (c?.ratings && Date.now() - c.at < AVY_SAVED_H * 3600e3) return { date: c.date, ratings: c.ratings, zone: zoneOf(c.ratings, region, name, c.date), savedAt: c.at };
  } catch { /* storage unavailable */ }
  return null;
}
// Past the end of the day it was issued for
const avyExpired = a => !!a?.date && a.date < alpsDay();

// Avaluator 3.0 Trip Planner (Avalanche Canada, 2025, avalanche.ca/avaluator): the day's danger rating
// against the trip's terrain class (ATES v2) gives 0 normal caution, 1 extra caution or 2 not
// recommended. The chart is drawn as a gradient; this is its colour at each crossing, and a crossing
// on a colour boundary (Moderate × Challenging) takes the more serious side. Rows are the danger
// level; columns Simple, Challenging, Complex, Extreme. The UAC overall rating is the highest in the
// zone, which the Avaluator uses for Challenging and Complex terrain (and is the stricter for Simple).
// The EAWS level is used the same way: its five steps match the North American scale's.
const AVALUATOR = [null, [0, 0, 1, 1], [0, 1, 1, 2], [0, 1, 2, 2], [1, 2, 2, 2], [2, 2, 2, 2]];
const AVALUATOR_NAMES = ['Normal caution', 'Extra caution', 'Not recommended'];
const AVALUATOR_URL = 'https://avalanche.ca/avaluator';
// A tour's terrain class: the highest class on its line for more than 15 m (0.01 mi), as on the
// tour card; class 0 (non-avalanche) reads as Simple on the chart
const tourClass = atesMi => (atesMi || []).reduce((w, v, k) => v >= 0.01 ? k : w, 0);
const avaluator = (level, cls) => AVALUATOR[level]?.[Math.max(1, cls) - 1] ?? null;

// Wind blowing FROM `deg` loads the slopes facing the same way it blows TO (the lee side)
function leeAspects(deg) {
  if (deg == null) return [];
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const to = (deg + 180) % 360;
  const i = Math.round(to / 45) % 8;
  return [names[(i + 7) % 8], names[i], names[(i + 1) % 8]];
}

// Atwater SNOTEL daily series → [{date, depth, gain, water}]
function snotelDaily(snotel) {
  const d = snotel?.[0]?.data;
  if (!d) return [];
  const series = code => Object.fromEntries((d.find(e => e.stationElement.elementCode === code)?.values || []).map(v => [v.date.slice(0, 10), v.value]));
  const D = series('SNWD'), P = series('PREC'), T = series('TOBS');
  const dates = Object.keys(D).sort();
  return dates.slice(1).map((dt, i) => {
    const prev = dates[i];
    const dd = D[dt] != null && D[prev] != null ? D[dt] - D[prev] : null;
    const pw = P[dt] != null && P[prev] != null ? P[dt] - P[prev] : null;
    return { date: dt, depth: D[dt], gain: dd != null && dd > 0 ? dd : 0, change: dd, water: pw != null && pw >= 0 && pw < 6 ? pw : null, temp: T[dt] };
  });
}

Object.assign(globalThis, { DANGER, bulletinFor, EAWS_MAP, alpsDay, zoneOf, FLAGS, fetchAvalanche, savedAvalanche, avyExpired, leeAspects, snotelDaily, AVALUATOR_NAMES, AVALUATOR_URL, tourClass, avaluator });
