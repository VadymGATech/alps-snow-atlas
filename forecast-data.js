// Resort forecast data: fetches public model and ensemble data from Open-Meteo and runs the snow
// maths in snow.js. Used by forecast.html (full page), resorts.html (the resort cards) and
// backcountry.html (map panel). The resorts are in data/resorts.json; the first is the default.
// Alps version: the Alpine models (DWD ICON, MeteoSwiss ICON-CH, Meteo-France AROME, ECMWF, GFS);
// no NWS or SNOTEL here. Each resort's snowfall is corrected from the Swiss snow stations around it
// (tools/local_snow.py), fading to no change where none is near, and its temperature from the nearest
// automatic station (tools/calibrate_alps.py). Snow comes from a snow-to-water ratio measured in the Alps, by temperature
// (tools/snow_ratio.py). Internally everything stays in
// inches, °F, mph and feet as in the original; units.js converts what the pages show.

const POINT = { lat: 45.9612, lon: 6.9462, elevM: 2266, ft: 7434 };
// Where the temperature correction was measured, and where the scorecard checks temperatures
const ATWATER = { lat: 40.5912, lon: -111.6378, elevM: 2667, ft: 8750 };
const TZ = 'Europe/Zurich';
const DAYS = 15;
const FULL_DAY_H = 18;   // hours a model or ensemble run needs to count for a ski day
const POWDER_IN = 6;
// From this day on, snow and water are the average of all ensemble runs (see build())
const ENSEMBLE_FROM_DAY = 5;
// How far off the corrected temperature typically is while it falls: tools/backtest_snow.mjs found
// the blend 2.1°F off on average in 1,506 wet hours at Atwater (winters 2024-25 and 2025-26, and
// Nov 2026, 1 day ahead). The middle half of normal errors spans ±0.85 of that average miss, so
// ±1.8°F. Near freezing that decides rain or snow, so the likely range also runs the forecast this
// much warmer and colder.
const TEMP_SPREAD_F = 1.8;

// Seamless models run their finest grid first and hand over to a coarser one as it runs out; a model
// that has run out simply drops out of the blend (weights renormalise in SNOW.blend)
const MODELS = [
  { id: 'meteoswiss_icon_seamless', name: 'ICON-CH', long: 'MeteoSwiss ICON-CH1 (1 km) then ICON-CH2 (2 km), to 5 days', color: 'var(--s1)' },
  { id: 'meteofrance_seamless', name: 'AROME', long: 'Météo-France AROME (1.3 km) then ARPEGE', color: 'var(--s2)' },
  { id: 'icon_seamless', name: 'ICON', long: 'DWD ICON-D2 (2 km) then ICON-EU and ICON global', color: 'var(--s3)' },
  { id: 'ecmwf_ifs', name: 'ECMWF', long: 'European model (IFS HRES 9 km)', color: 'var(--s4)' },
  { id: 'gfs_global', name: 'GFS', long: 'NOAA Global Forecast System', color: 'var(--s5)' },
  // Added after a test of eight more models at 90+ SLF study plots, 19-25 Dec 2026: these two cut the
  // blend's average miss; the others (UK, Canada, Japan, China, Denmark, Netherlands) didn't do so at every lead.
  // Over the whole 2025-26 winter at 20 MeteoSwiss stations no subset, median, trimmed mean or learned
  // weighting of these seven beat their plain average by more than about 2% on days it wasn't chosen on
  { id: 'ecmwf_aifs025_single', name: 'AIFS', long: "ECMWF's AI model (AIFS, 25 km)", color: 'var(--s6)' },
  { id: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', long: 'ItaliaMeteo ICON-2I (2 km), to 3 days', color: 'var(--s7)' },
];
// Each ensemble is corrected with the factor measured for its parent model. The GFS ensemble
// stays on one grid throughout, so its correction is held at the 4-day value, before the
// deterministic GFS's day-5 jump.
const ENSEMBLES = [
  { id: 'ecmwf_ifs025', suffix: 'ecmwf_ifs025_ensemble', parent: 'ecmwf_ifs', maxLead: 7, name: 'ECMWF ensemble' },
  { id: 'gfs025', suffix: 'ncep_gefs025', parent: 'gfs_global', maxLead: 4, name: 'GFS ensemble' },
];
// Calibration is by lead day 1–7; later days reuse day 7
const leadOf = hoursAhead => Math.min(7, Math.max(1, Math.ceil((hoursAhead + 1) / 24)));
const factorAt = (calib, model, lead) => calib?.factors?.[model]?.[lead] ?? 1;
const weightsAt = (calib, lead) => MODELS.map(m => calib?.blend_weights?.[m.id]?.[lead] ?? 1);   // in MODELS order
// Temperature correction (°F to add), measured at the resort's SNOTEL in 3-hour blocks of local
// standard time (SNOTEL's clock: MST in Utah, PST at Palisades Tahoe; mstOf gives either, as US
// daylight-saving rules are the same in both). Two parts, averaged: a by-month table from the calibration, and a rolling
// 14-day bias per lead day that the nightly worker re-measures (absent locally: table only).
// The bias swings with the season and snow cover, so neither works well alone.
function isDst(date) {
  // European rules: last Sunday of March to last Sunday of October
  const y = +date.slice(0, 4);
  const lastSunday = m => 31 - new Date(Date.UTC(y, m, 31)).getUTCDay();
  const start = `${y}-03-${lastSunday(2)}`, end = `${y}-10-${lastSunday(9)}`;
  return date >= start && date < end;
}
function mstOf(key) {
  const h = (hourOf(key) - (isDst(dateOf(key)) ? 1 : 0) + 24) % 24;
  return { month: +key.slice(5, 7), block: Math.floor(h / 3) };
}
// `wet`: the model has precipitation this hour. Sensors read closer to the models while it snows than
// on clear nights, so storm hours get the calibration's storm-hour adjustment on top, or, where the
// calibration says so (temperature_dry_only: the Alps, measured in a mostly dry week), no correction:
// up to 2 °F of it turned snow to rain and made storms at the stations read 30% too low.
function tempBiasAt(calib, roll, model, lead, key, wet = false) {
  if (wet && calib?.temperature_dry_only) return 0;
  const { month, block } = mstOf(key);
  const a = calib?.temperature_bias_month_3h?.[model]?.[month]?.[block] ?? 0;
  const b = roll?.[model]?.[lead]?.[block];
  return (b == null ? a : (a + b) / 2) + (wet ? calib?.temperature_wet_adjust?.[model]?.adjust ?? 0 : 0);
}
// Storm direction from the 700 mb wind
// Alps version: the eight compass points (northerly flow piles snow on the north side of the Alps,
// southerly on the south side), with no calibration to scale them yet
function flowSector(deg) {
  if (deg == null) return null;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
}
const directionAt = (calib, model, sector) => (sector && calib?.direction_multipliers?.[model]?.[sector]) || 1;
const HOURLY_VARS = ['precipitation', 'temperature_2m', 'apparent_temperature',
  'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'cloud_cover', 'freezing_level_height',
  'wind_direction_700hPa', 'wind_speed_700hPa', 'snowfall_height', 'sunshine_duration'];


// ---------- time ----------
// Hour keys ('2026-11-14T06:00') are local time at the resort: Mountain, or Pacific at Palisades Tahoe
const keyFmts = {};
function localKey(date, tz = TZ) {
  keyFmts[tz] ||= new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(keyFmts[tz].formatToParts(date).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
}
const dateOf = k => k.slice(0, 10);
const hourOf = k => +k.slice(11, 13);
const dayMemo = {};   // the same few dates are asked for thousands of times per forecast
function addDays(d, n) {
  const memo = dayMemo[n] ||= {};
  if (memo[d]) return memo[d];
  const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n);
  return memo[d] = t.toISOString().slice(0, 10);
}
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dow = d => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];
const dom = d => +d.slice(8, 10);
const hourLabel = h => h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
// OpenSnow's convention: a day's snow is the night before plus the day itself (6 pm to 6 pm)
const skiDay = k => hourOf(k) >= 18 ? addDays(dateOf(k), 1) : dateOf(k);
// 12-hour periods: day 6 am–6 pm, night 6 pm–6 am (named for the evening it starts)
function periodOf(k) {
  const h = hourOf(k), d = dateOf(k);
  if (h >= 6 && h < 18) return `${d}D`;
  return `${h >= 18 ? d : addDays(d, -1)}N`;
}

// ---------- NWS winter storm alerts (kept off the alert banner) ----------
const SNOW_ALERT = /winter storm|winter weather|blizzard|heavy snow|snow squall|lake effect/i;

// ---------- resorts ----------
let resortsP = null;
let alpsRatio = null;   // resorts.json snow_ratio: the measured snow-to-water curve build() uses
async function loadResorts() {
  resortsP ||= getJSON('data/resorts.json').then(c => { alpsRatio = c.snow_ratio || null; return c.resorts.map(r => ({
    ...r, tz: r.tz || TZ, point: { ...r.point, elevM: Math.round(r.point.ft * 0.3048), tz: r.tz || TZ },
  })); }).catch(e => { resortsP = null; throw e; });
  return resortsP;
}
// "My location" (resorts.html): only when tapped, the phone's position rounded to 2 decimals
// (about 1 km), kept in this tab's sessionStorage (gone when the tab closes), never in
// localStorage, and sent nowhere but Open-Meteo for the forecast and its height
const HERE_KEY = 'alps.here';
const round2 = v => Math.round(v * 100) / 100;
async function locateHere() {
  const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: false, maximumAge: 60000, timeout: 20000 }));
  const lat = round2(pos.coords.latitude), lon = round2(pos.coords.longitude);
  let m = pos.coords.altitude != null ? Math.round(pos.coords.altitude / 10) * 10 : null;
  if (m == null) m = (await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`).catch(() => null))?.elevation?.[0] ?? null;
  sessionStorage.setItem(HERE_KEY, JSON.stringify({ lat, lon, m: m == null ? null : Math.round(m) }));
}
function hereResort() {
  let h = null;
  try { h = JSON.parse(sessionStorage.getItem(HERE_KEY)); } catch { /* none */ }
  if (!h) throw new Error('Tap "My location" on the Resorts page to see the forecast where you are.');
  const elevM = h.m ?? undefined;
  return { id: 'here', here: true, name: 'My location', canyon: 'Your position, rounded to about 1 km', tz: TZ,
    point: { lat: h.lat, lon: h.lon, elevM, ft: elevM == null ? null : elevM * 3.28084, tz: TZ }, cams: { youtube: [] }, maps: [] };
}
const resortById = async id => { const rs = await loadResorts(); if (id === 'here') return hereResort(); return rs.find(r => r.id === id) || rs[0]; };

// ---------- fetching ----------
const CACHE_MIN = 20;
// Sources the forecast can do without: a fetch missing only these is still saved and isn't "down"
const OPTIONAL = ['corrections', 'snotel', 'report'];
// An older saved forecast is still drawn at once while a fresh one loads (see fetchAll's onSaved)
const SAVED_MAX_H = 48;

async function getJSON(url, ms = 12000) {
  // Time out so one slow source (USDA's SNOTEL server sometimes hangs) can't hold up the page
  const r = await fetch(url, { headers: { Accept: 'application/geo+json, application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r.json();
}

function omQuery(extra, point = POINT) {
  const q = new URLSearchParams({
    latitude: point.lat, longitude: point.lon, elevation: point.elevM, forecast_days: 16, timezone: point.tz || TZ,
    temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch', ...extra,
  });
  if (point.elevM == null) q.delete('elevation');
  return q.toString();
}

// Open-Meteo through this site's worker (worker/index.js /api/om/, kept 15 min in Cloudflare's cache),
// for when Open-Meteo doesn't answer the phone itself: its free service limits each internet address,
// and a phone network or a busy home connection shares one address among many people. Pages only;
// the worker's own nightly run asks Open-Meteo directly.
const OM_PROXY = typeof document !== 'undefined' && /^https?:$/.test(location.protocol) && !location.hostname.endsWith('.github.io') ? 'api/om/' : null;
const viaSite = (kind, query) => OM_PROXY ? getJSON(`${OM_PROXY}${kind}?${query}`, 20000) : Promise.reject(new Error('no site copy'));

// Model forecasts from Open-Meteo. When its forecast server doesn't answer (it hung for hours on
// 2026-11-13, and it turns away an address that's used up its share), ask this site's copy and its
// Previous Runs server at once and take the first answer; Previous Runs' plain variables are the same
// latest run, lacking only some models' freezing level, which the blend then takes from the models
// that have it. If all fail, the first reason is the one reported.
// `own`: the person's own position, which goes to Open-Meteo only, never through this site's address.
// The second server is asked after 6 s without giving up on the first, so a slow signal can still finish.
async function getForecast(query, own = false) {
  const main = getJSON('https://api.open-meteo.com/v1/forecast?' + query, 20000);
  let t;
  const slow = new Promise((_, no) => { t = setTimeout(() => no(new Error('slow')), 6000); });
  try { return await Promise.race([main, slow]); }
  catch (e) {
    if (globalThis.navigator?.onLine === false) throw e;
    const others = [getJSON('https://previous-runs-api.open-meteo.com/v1/forecast?' + query), ...(OM_PROXY && !own ? [viaSite('forecast', query)] : [])];
    return Promise.any([main, ...others]).catch(() => main);   // main's own reason if all fail
  } finally { clearTimeout(t); }
}
async function getEnsemble(query, own = false) {
  try { return await getJSON('https://ensemble-api.open-meteo.com/v1/ensemble?' + query, 20000); }
  catch (e) { if (!OM_PROXY || own) throw e; return viaSite('ensemble', query).catch(() => { throw e; }); }
}

// ---------- saved forecasts: one packed copy per resort ----------
// Each hourly series becomes whole numbers in steps of its reported precision, then hour-to-hour
// changes, one or two characters each; empty series and the empty end of a series aren't kept.
// About 60 kB a resort instead of 520, so all of them fit with room for tours and tracks.
const SAVE = 'alps-fc2-';
const A64 = Array.from({ length: 91 }, (_, i) => String.fromCharCode(35 + i + (i >= 57 ? 1 : 0)));   // printable, without " and \\
const A64I = Object.fromEntries(A64.map((c, i) => [c, i]));
const NUL = 89, RUN = 90, HI = 45;   // 0-44 ends a number, 45-88 carries on, 89 no value, 90 a run of no change
const stepOf = k => k.startsWith('precipitation') ? 1000 : /^(temperature|apparent|wind_speed|wind_gusts)/.test(k) ? 10 : 1;
function packSeries(v, m) {
  let n = v.length, out = '', prev = 0, run = 0;
  while (n && v[n - 1] == null) n--;
  const num = x => { while (x >= HI) { out += A64[HI + x % 44]; x = Math.floor(x / 44); } out += A64[x]; };
  const flush = () => { if (run > 2) { out += A64[RUN]; num(run); } else out += A64[0].repeat(run); run = 0; };
  for (let i = 0; i < n; i++) {
    if (v[i] == null) { flush(); out += A64[NUL]; continue; }
    const q = Math.round(v[i] * m), d = q - prev; prev = q;
    if (!d) { run++; continue; }
    flush(); num(d > 0 ? 2 * d : -2 * d - 1);
  }
  flush();
  return out;
}
function unpackSeries(s, m, len) {
  const out = Array(len).fill(null); let i = 0, o = 0, prev = 0;
  const num = () => { let x = 0, k = 1, c; while ((c = A64I[s[i++]]) >= HI) { x += (c - HI) * k; k *= 44; } return x + c * k; };
  while (i < s.length) {
    const c = A64I[s[i]];
    if (c === NUL) { i++; o++; continue; }
    if (c === RUN) { i++; for (let r = num(); r--;) out[o++] = prev / m; continue; }
    const z = num(); prev += z % 2 ? -(z + 1) / 2 : z / 2; out[o++] = prev / m;
  }
  return out;
}
const hourKeys = (t0, n) => { const ms = Date.parse(t0 + 'Z'); return Array.from({ length: n }, (_, i) => new Date(ms + i * 3600e3).toISOString().slice(0, 16)); };
function packReply(j) {
  const { time, ...h } = j.hourly;
  if (hourKeys(time[0], time.length).join() !== time.join()) throw new Error('hours not in a row');
  return { tz: j.timezone, m: j.hourly_units?.freezing_level_height === 'm' ? 1 : 0, t0: time[0], n: time.length,
    s: Object.fromEntries(Object.entries(h).filter(([, v]) => v.some(x => x != null)).map(([k, v]) => [k, packSeries(v, stepOf(k))])) };
}
const unpackReply = p => ({ timezone: p.tz, hourly_units: { freezing_level_height: p.m ? 'm' : 'ft' },
  hourly: { time: hourKeys(p.t0, p.n), ...Object.fromEntries(Object.entries(p.s).map(([k, v]) => [k, unpackSeries(v, stepOf(k), p.n)])) } });

// A copy made with other corrections, models or variables isn't used
const savedSig = r => `${r.calibration?.updated || ''}|${MODELS.map(m => m.id)}|${HOURLY_VARS}|${ENSEMBLES.map(e => e.id)}`;
function readSaved(r) {
  try {
    const c = JSON.parse(localStorage.getItem(SAVE + r.id));
    if (!c || c.sig !== savedSig(r)) return null;
    return { at: c.at, ensAt: c.ensAt, errors: {}, data: { ...(c.calib ? { calib: c.calib } : {}), det: unpackReply(c.det), ens: unpackReply(c.ens) } };
  } catch { return null; }
}
// Remove the raw copies earlier versions kept (one per resort per calibration date, never cleaned up)
try { for (const k of Object.keys(localStorage)) if (/-alps-(forecast|heights)-/.test(k)) localStorage.removeItem(k); } catch { /* storage unavailable */ }
function writeSaved(r, out) {
  let v;
  try { v = JSON.stringify({ sig: savedSig(r), at: out.at, ensAt: out.ensAt, calib: out.data.calib, det: packReply(out.data.det), ens: packReply(out.data.ens) }).replace(/[^\x20-\x7e]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')); } catch { return; }   // plain ASCII, so no browser stores it at 2 bytes a letter
  for (;;) {
    try { localStorage.setItem(SAVE + r.id, v); return; } catch {
      // Full: drop the oldest saved forecast and try again
      try {
        const old = Object.keys(localStorage).filter(k => k.startsWith(SAVE) && k !== SAVE + r.id)
          .map(k => [k, +(localStorage.getItem(k).match(/"at":(\d+)/)?.[1] || 0)]).sort((a, b) => a[1] - b[1])[0];
        if (!old) return;
        localStorage.removeItem(old[0]);
      } catch { return; }
    }
  }
}

// onSaved(forecast): called first with the last saved forecast when it's too old to use as is but
// under SAVED_MAX_H, so the page can draw it at once (marked saved: true): on one bar of signal the
// fresh fetch can take 20 s or fail.
const ENS_FRESH_H = 3;
const ENS_REUSE_H = 12;   // the ensemble reply missing: the last one, up to this old, is better than none
const inFlight = {};
async function fetchAll(force, resortId = 'alta', onSaved) {
  const r = await resortById(resortId);
  // My location is never saved to the phone (a saved forecast carries its coordinates)
  const c = r.here ? null : readSaved(r), age = c ? Date.now() - c.at : Infinity;
  if (!force && age < CACHE_MIN * 60e3) return { ...c, resort: r };
  // Offered on a forced refresh too: with no signal the page keeps it instead of going blank
  if (c && onSaved && age < SAVED_MAX_H * 3600e3) onSaved({ ...c, resort: r, saved: true });
  return inFlight[r.id] ||= fetchFresh(r, c).finally(() => { delete inFlight[r.id]; });
}
async function fetchFresh(r, last) {
  const jobs = {
    // A resort's measured corrections (tools/calibrate_alps.py), where stations are nearby
    ...(r.calibration ? { calib: getJSON(`data/${r.id}_calibration.json?${r.calibration.updated}`) } : {}),
    // From three days back: whether today's pistes are refrozen depends on those days (daytypes.js)
    det: getForecast(omQuery({ hourly: HOURLY_VARS.join(','), models: MODELS.map(m => m.id).join(','), past_days: 3 }, r.point), r.here),
    // The ensembles run every 6 hours and are most of a forecast's cost to Open-Meteo
    ens: last?.data.ens && Date.now() - last.ensAt < ENS_FRESH_H * 3600e3 ? null : getEnsemble(omQuery({ hourly: 'precipitation,temperature_2m', models: ENSEMBLES.map(e => e.id).join(','), past_days: 1 }, r.point), r.here),
  };
  const reuse = jobs.ens === null;
  if (reuse) delete jobs.ens;
  const names = Object.keys(jobs), settled = await Promise.allSettled(Object.values(jobs));
  const out = { at: Date.now(), data: {}, errors: {} };
  settled.forEach((s, i) => s.status === 'fulfilled' ? (out.data[names[i]] = s.value) : (out.errors[names[i]] = String(s.reason?.message || s.reason)));
  out.ensAt = out.at;
  if (!out.data.ens && last?.data.ens && (reuse || Date.now() - last.ensAt < ENS_REUSE_H * 3600e3)) { out.data.ens = last.data.ens; out.ensAt = last.ensAt; }
  // Only a complete fetch is saved, so one source's hiccup isn't kept for the whole cache window
  if (!r.here && !Object.keys(out.errors).length) writeSaved(r, out);
  return { ...out, resort: r };
}

// Base and top: the same models and maths as the mid-mountain forecast, asked for at the resort's
// base and top heights in one request (Open-Meteo corrects temperature to the height asked for, which
// is what decides snow or rain). Only what the table shows: 7 ski days of rain, snow and temperature.
async function fetchHeights(r, force, calib) {
  const key = `alps-ht2-${r.id}`, sig = savedSig(r);
  if (!force) {
    try { const c = JSON.parse(localStorage.getItem(key)); if (c?.sig === sig && Date.now() - c.at < CACHE_MIN * 60e3) return c; } catch { /* fetch fresh */ }
  }
  const p = r.point, two = v => `${v},${v}`;
  const both = await getForecast(omQuery({ latitude: two(p.lat), longitude: two(p.lon), elevation: [r.base_ft, r.peak_ft].map(ft => Math.round(ft * 0.3048)).join(),
    hourly: 'precipitation,temperature_2m', models: MODELS.map(m => m.id).join(','), past_days: 1, forecast_days: 8 }, p));
  const [base, top] = both.map(det => build({ data: { det, calib }, errors: {} }).days.slice(0, 7).map(d => ({ date: d.date, snow: d.snow, water: d.water, frac: d.frac })));
  const out = { sig, at: Date.now(), base, top };
  try { localStorage.setItem(key, JSON.stringify(out)); } catch { /* quota or private mode */ }
  return out;
}

// ---------- model maths ----------
function build({ data, errors }) {
  const calib = data.calib;
  const det = data.det?.hourly;
  if (!det) throw new Error(`Model forecast unavailable${errors?.det ? ` (${errors.det})` : ''}`);
  const M2FT = data.det.hourly_units?.freezing_level_height === 'm' ? 3.28084 : 1;

  // Open-Meteo answers in the time zone it was asked for, which is the resort's
  const tz = data.det.timezone || TZ;
  const nowKey = localKey(new Date(), tz);
  const today = dateOf(nowKey);
  // No NWS here: the snow level is the models' own snowfall height (ICON, ICON-CH; others where they
  // have it), blended below, and there's no NWS snow line
  const snowLevel = {}, nwsSnow = {};

  // Ensemble members: precipitation_member07_ncep_gefs025 etc.; the control run has no member tag.
  const members = [];
  const eh = data.ens?.hourly;
  if (eh) {
    for (const e of ENSEMBLES) {
      for (const k of Object.keys(eh)) {
        if (!k.startsWith('precipitation') || !k.endsWith(e.suffix)) continue;
        const tk = 'temperature_2m' + k.slice('precipitation'.length);
        if (eh[tk]) members.push({ ens: e, p: eh[k], t: eh[tk] });
      }
    }
  }
  const ensIndex = eh ? Object.fromEntries(eh.time.map((t, i) => [t, i])) : {};
  const nowIdx = Math.max(0, det.time.indexOf(nowKey));
  const windFactor = data.corrections?.wind?.active ? data.corrections.wind : null;
  const roll = data.corrections?.temperature?.bias || null;
  // Measured snow-to-water ratio: the resort's own if it ever has one, else the Alps curve
  const table = calib?.snow_ratio || alpsRatio;
  // Hours already measured on Alta's mid-mountain plot (9,662 ft) count what fell, for every model,
  // ensemble run and NWS alike, so a day under way is what fell so far plus the forecast for the
  // rest. Open-Meteo's hours and Alta's both end at their time.
  const measured = {};
  for (const o of data.report?.hourly || []) if (o.t <= nowKey && o.snow != null && o.water != null) measured[o.t] = o;

  // Storm direction per calendar day: speed-weighted mean 700 mb wind across the models that
  // have it (NBM doesn't), the same daily measure the calibration used
  const flowAcc = {};
  // Each model's hourly columns, looked up once (a variable a model lacks is an empty column)
  const cols = MODELS.map(m => Object.fromEntries(HOURLY_VARS.map(v => [v, det[`${v}_${m.id}`] || []])));
  det.time.forEach((t, i) => {
    for (const c of cols) {
      const wd = c.wind_direction_700hPa[i], ws = c.wind_speed_700hPa[i];
      if (wd == null || ws == null) continue;
      const a = flowAcc[dateOf(t)] ||= [0, 0];
      a[0] += ws * Math.sin(wd * Math.PI / 180); a[1] += ws * Math.cos(wd * Math.PI / 180);
    }
  });
  const sectors = Object.fromEntries(Object.entries(flowAcc).map(([d, [x, y]]) => [d, flowSector((Math.atan2(x, y) * 180 / Math.PI + 360) % 360)]));
  const sectorOf = date => sectors[date] ?? null;

  // Every ensemble run's snow and water, each corrected with its parent model's factors: totals per ski
  // day and 12-hour period ({ key: one total per run }), and each hour's average over all runs
  const memberDay = {}, memberHours = {}, memberPeriod = {}, memberPeriodWater = {}, ensMean = [];
  if (eh && members.length) {
    const ensNow = Math.max(0, eh.time.indexOf(nowKey));
    eh.time.forEach((t, i) => {
      const lead = leadOf(i - ensNow), obs = measured[t], sector = sectorOf(dateOf(t));
      const fix = {};
      for (const { id, parent, maxLead } of ENSEMBLES) {
        const ml = Math.min(lead, maxLead);
        fix[id] = { k: factorAt(calib, parent, ml) * directionAt(calib, parent, sector),
          dry: tempBiasAt(calib, roll, parent, ml, t, false), wet: tempBiasAt(calib, roll, parent, ml, t, true) };
      }
      const blank = () => Array(members.length).fill(null);
      const day = memberDay[skiDay(t)] ||= blank(), per = memberPeriod[periodOf(t)] ||= blank(), perWater = memberPeriodWater[periodOf(t)] ||= blank();
      const count = memberHours[skiDay(t)] ||= Array(members.length).fill(0);
      let snow = 0, water = 0, n = 0;
      members.forEach((mb, j) => {
        const p = obs ? obs.water : mb.p[i], tf = mb.t[i];
        if (p == null || tf == null) return;
        const f = fix[mb.ens.id], r = obs || SNOW.hour({ water: p, tempF: tf + (p > 0 ? f.wet : f.dry) }, f.k, table);
        day[j] += r.snow; per[j] += r.snow; perWater[j] += p;
        snow += r.snow; water += r.water; n++; count[j]++;
      });
      if (n) ensMean[i] = { snow: snow / n, water: water / n };
    });
  }

  // A run or model that stops partway through a day would count it as nearly dry
  for (const d in memberDay) memberDay[d] = memberDay[d].map((v, j) => memberHours[d][j] >= FULL_DAY_H ? v : null);

  const leadWeights = Array.from({ length: 8 }, (_, lead) => weightsAt(calib, lead));
  const hours = det.time.map((t, i) => {
    const lead = leadOf(i - nowIdx);
    const obs = measured[t];
    const weights = leadWeights[lead];
    const sector = sectorOf(dateOf(t));
    const per = {};
    const xs = MODELS.map((m, j) => {
      const c = cols[j], g = v => c[v]?.[i] ?? null, ft = v => v == null ? null : v * M2FT;
      const bias = tempBiasAt(calib, roll, m.id, lead, t, c.precipitation[i] > 0);
      const sun = g('sunshine_duration');
      const x = {
        water: g('precipitation'), tempRaw: g('temperature_2m'), temp700F: g('temperature_700hPa'),
        app: g('apparent_temperature'), rh: g('relative_humidity_2m'), ws: g('wind_speed_10m'),
        wd: g('wind_direction_10m'), wg: g('wind_gusts_10m'), cc: g('cloud_cover'),
        fz: ft(g('freezing_level_height')), sfh: ft(g('snowfall_height')),
        sun: sun == null ? null : sun / 3600,   // share of the hour
      };
      x.tempF = x.tempRaw == null ? null : x.tempRaw + bias;
      if (x.app != null) x.app += bias;
      x.k = factorAt(calib, m.id, lead) * directionAt(calib, m.id, sector);
      x.res = SNOW.hour(x, x.k, table);
      if (obs && x.res) x.res = { ...x.res, snow: obs.snow, water: obs.water };
      return per[m.id] = x;
    });
    const mix = f => SNOW.blend(xs.map(f), weights);
    const detSnow = mix(x => x.res?.snow);
    let snow = detSnow;
    let water = mix(x => x.res?.water);
    const frac = mix(x => x.res?.frac);

    const ei = ensIndex[t];
    // From day 5 a single run is too noisy to lean on: its correction factor grows (GFS ×1.9–5,
    // ECMWF ×2.9 at Alta), so one run's extreme storm became 30"+ days the ensembles didn't back.
    // Snow and water come from the average of all ensemble runs instead, each corrected the same
    // way as the "likely range" below, over the runs that reach that hour (the GFS runs stop at day
    // 10). An hour no run reaches is unknown, never dry and never a single run
    if (i - nowIdx >= (ENSEMBLE_FROM_DAY - 1) * 24 && members.length) {
      ({ snow, water } = ensMean[ei] || { snow: null, water: null });
    }

    // The same hour run TEMP_SPREAD_F warmer and colder, as a share of the blend's snow, applied to
    // the snow shown (the ensemble average from day 5)
    const shifted = dT => mix(x => x.res ? SNOW.hour({ water: x.water, tempF: x.tempF + dT, temp700F: x.temp700F }, x.k, table).snow : null);
    const kWarm = !obs && detSnow > 0.001 ? shifted(TEMP_SPREAD_F) / detSnow : 1;
    const kCold = !obs && detSnow > 0.001 ? shifted(-TEMP_SPREAD_F) / detSnow : 1;

    // Ensemble chance of 0.01"+ in the 3 hours centred on this one
    let chance = null;
    if (ei != null && members.length) {
      let wetN = 0, n = 0;
      for (const mb of members) {
        const a = mb.p[ei - 1], b = mb.p[ei], c = mb.p[ei + 1];
        if (a == null && b == null && c == null) continue;
        n++; if ((a || 0) + (b || 0) + (c || 0) >= 0.01) wetN++;
      }
      chance = n ? 100 * wetN / n : null;
    }

    const wsRaw = mix(x => x.ws), wgRaw = mix(x => x.wg);
    return {
      t, lead, sector, per, snow, water, frac, detSnow,
      snowWarm: snow == null ? null : snow * kWarm, snowCold: snow == null ? null : snow * kCold,
      slr: !obs && snow > 0.02 ? mix(x => x.res?.water > 0.002 ? x.res.slr : null) : null,
      measured: !!obs,
      tempF: mix(x => x.tempF),
      tempRaw: mix(x => x.tempRaw),
      app: mix(x => x.app),
      rh: mix(x => x.rh),
      wsRaw, wgRaw,
      ws: wsRaw == null ? null : wsRaw * (windFactor?.speed ?? 1),
      wd: SNOW.blendDirection(xs.map(x => x.wd), weights),
      wg: wgRaw == null ? null : wgRaw * (windFactor?.gust ?? 1),
      cc: mix(x => x.cc),
      sun: mix(x => x.sun),
      fz: mix(x => x.fz),
      snowLevel: snowLevel[t] ?? mix(x => x.sfh),
      nwsSnow: obs ? obs.snow : nwsSnow[t] ?? null,
      chance,
    };
  });

  // Share of the water that falls as snow, weighted by how much falls each hour (null when dry)
  const wetFrac = hs => {
    let w = 0, s = 0;
    for (const h of hs) if (h.water > 0 && h.frac != null) { w += h.water; s += h.water * h.frac; }
    return w >= 0.005 ? s / w : null;
  };

  const spread = totals => {
    const v = (totals || []).filter(x => x != null).sort((a, b) => a - b);
    if (v.length < 10) return null;
    return {
      n: v.length, p10: SNOW.quantile(v, 0.1), p25: SNOW.quantile(v, 0.25), p50: SNOW.quantile(v, 0.5),
      p75: SNOW.quantile(v, 0.75), p90: SNOW.quantile(v, 0.9),
      pPowder: 100 * v.filter(x => x >= POWDER_IN).length / v.length,
      pInch: 100 * v.filter(x => x >= 1).length / v.length,
    };
  };

  // Days
  const groupBy = f => { const g = {}; for (const h of hours) (g[f(h.t)] ||= []).push(h); return g; };
  const days = [], bySkiDay = groupBy(skiDay);
  const memberRun = members.map(() => 0);
  for (let d = 0; d < DAYS; d++) {
    const date = addDays(today, d);
    const hs = bySkiDay[date] || [];
    const sum = f => hs.reduce((s, h) => s + (f(h) || 0), 0);
    const covered = f => hs.some(h => f(h) != null), full = f => hs.filter(h => f(h) != null).length >= FULL_DAY_H;
    const byModel = Object.fromEntries(MODELS.map(m => [m.id,
      full(h => h.per[m.id].res) ? sum(h => h.per[m.id].res?.snow) : null]));
    const rawWater = Object.fromEntries(MODELS.map(m => [m.id,
      full(h => h.per[m.id].water) ? sum(h => h.per[m.id].water) : null]));
    // Running total per ensemble run, so the chart's band is a real cumulative range
    const runs = [];
    memberDay[date]?.forEach((v, j) => { if (v != null) { memberRun[j] += v; runs.push(memberRun[j]); } });
    runs.sort((a, c) => a - c);
    days.push({
      cum: runs.length >= 10 ? { p10: SNOW.quantile(runs, 0.1), p90: SNOW.quantile(runs, 0.9) } : null,
      date, snow: covered(h => h.snow) ? sum(h => h.snow) : null, water: covered(h => h.water) ? sum(h => h.water) : null,
      snowWarm: covered(h => h.snowWarm) ? sum(h => h.snowWarm) : null, snowCold: covered(h => h.snowCold) ? sum(h => h.snowCold) : null,
      frac: wetFrac(hs), detSnow: covered(h => h.detSnow) ? sum(h => h.detSnow) : null,
      byModel, rawWater, sector: sectorOf(date),
      nws: covered(h => h.nwsSnow) && hs.filter(h => h.nwsSnow != null).length >= 18 ? sum(h => h.nwsSnow) : null,
      ens: spread(memberDay[date]),
    });
  }

  // 12-hour periods, starting with the one we're in
  const periods = [];
  const firstPer = periodOf(nowKey);
  const byPeriod = groupBy(periodOf), perKeys = Object.keys(byPeriod);
  // From last night, which belongs to today's ski day, for the 15-day strip; `periods` starts at the current one
  const at = perKeys.indexOf(firstPer), eve = perKeys.indexOf(`${addDays(today, -1)}N`);
  for (const pk of perKeys.slice(eve < 0 ? at : Math.min(eve, at), at + DAYS * 2)) {
    const hs = byPeriod[pk];
    if (hs.length < 6 || !hs.some(h => h.snow != null)) continue;
    const vals = f => hs.map(f).filter(v => v != null);
    const mean = f => { const v = vals(f); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const isDay = pk.endsWith('D');
    const temps = vals(h => h.tempF), apps = vals(h => h.app);
    const snow = vals(h => h.snow).reduce((a, b) => a + b, 0);
    const snowWarm = vals(h => h.snowWarm).reduce((a, b) => a + b, 0), snowCold = vals(h => h.snowCold).reduce((a, b) => a + b, 0);
    const water = vals(h => h.water).reduce((a, b) => a + b, 0);
    let chance = null;
    if (members.length) {
      const w = (memberPeriodWater[pk] || []).filter(v => v != null);
      if (w.length >= 10) chance = 100 * w.filter(v => v >= 0.01).length / w.length;
    }
    const slrHours = hs.filter(h => h.slr != null && h.snow > 0.02);
    periods.push({
      key: pk, date: pk.slice(0, 10), isDay,
      tempF: temps.length ? (isDay ? Math.max(...temps) : Math.min(...temps)) : null,
      app: apps.length ? (isDay ? Math.max(...apps) : Math.min(...apps)) : null,
      snow, water, snowWarm, snowCold, frac: wetFrac(hs), chance,
      slr: slrHours.length ? slrHours.reduce((s, h) => s + h.slr * h.snow, 0) / slrHours.reduce((s, h) => s + h.snow, 0) : null,
      snowLevel: mean(h => h.snowLevel), fz: mean(h => h.fz),
      rh: mean(h => h.rh), ws: mean(h => h.ws), wd: SNOW.blendDirection(hs.map(h => h.wd), hs.map(h => h.ws || 0.1)),
      wg: vals(h => h.wg).length ? Math.max(...vals(h => h.wg)) : null, cc: mean(h => h.cc),
      ens: spread(memberPeriod[pk]),
    });
  }

  return {
    hours: hours.filter(h => dateOf(h.t) >= today && dateOf(h.t) < addDays(today, DAYS)), allHours: hours,
    days, periods: periods.filter(p => p.key >= firstPer), stripPeriods: periods, nowKey, today, calib, windFactor, memberCount: members.length,
  };
}

// When imported as a module (the worker), these become globals as they already are in the browser
Object.assign(globalThis, {
  POINT, ATWATER, loadResorts, resortById, TZ, DAYS, POWDER_IN, ENSEMBLE_FROM_DAY, TEMP_SPREAD_F, MODELS, ENSEMBLES, HOURLY_VARS, leadOf, tempBiasAt, mstOf, flowSector,
  localKey, dateOf, hourOf, addDays, dow, dom, skiDay, getJSON, omQuery, getForecast, fetchAll, build,
});
