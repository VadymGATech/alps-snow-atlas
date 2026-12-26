// Next 15 days (a resort's page and the resorts list), the snow colours (blue snow,
// purple snow/rain mix, green rain, orange for a 6"+ day) and the weather glyphs. Days and 12-hour
// periods come from build() in forecast-data.js.

// What falls: from the share of the water that comes down as snow (null when dry)
function precipType({ snow, water, frac }) {
  if ((snow || 0) < 0.05 && (water || 0) < 0.01) return 'none';
  if (frac == null || frac >= 0.85) return 'snow';
  return frac <= 0.15 ? 'rain' : 'mix';
}
const PTYPE_NAME = { snow: 'Snow', mix: 'Snow/rain mix', rain: 'Rain', none: 'Dry' };
// Colour (used as class t-<colour>): orange wins for a day that rounds to 6"+
const snowClass = d => (d.snow ?? 0) >= POWDER_IN - 0.5 ? 'pow' : precipType(d);
const snowLabel = v => v == null ? '' : v >= 0.5 ? U.snowTxt(v) : v > 0.05 ? 'T' : '';

// Likely range around the blend (which sets the amount), for a day or 12-hour period. Two
// uncertainties, combined as independent: how much water, from the ensembles' middle half; and,
// near freezing, rain or snow, from the same forecast run TEMP_SPREAD_F warmer and colder
// (snowWarm, snowCold). Cold storms barely move with a degree or two; marginal ones swing a lot.
function likelyRange({ ens, snow, snowWarm, snowCold }) {
  if (snow == null || (!ens && snowWarm == null)) return null;
  const lo = snowWarm == null ? snow : Math.min(snowWarm, snowCold), hi = snowWarm == null ? snow : Math.max(snowWarm, snowCold);
  const down = Math.hypot(ens ? ens.p50 - ens.p25 : 0, Math.max(0, snow - lo));
  const up = Math.hypot(ens ? ens.p75 - ens.p50 : 0, Math.max(0, hi - snow));
  return [Math.max(0, snow - down), snow + up];
}
function rangeText(d) {
  const r = likelyRange(d);
  if (r) {
    const lo = Math.round(U.snow(r[0])), hi = Math.round(U.snow(r[1])), q = U.snowMark;
    if (hi <= 0) return `0${q}`;
    return lo === hi ? `${lo}${q}` : `${lo}–${hi}${q}`;
  }
  return d.snow == null ? '–' : U.snowTxt(d.snow);
}

// What fell on each of the PAST_DAYS ski days before today, oldest first: Alta's mid-mountain plot
// (its report's daily rows), elsewhere the resort's SNOTEL depth gain, as on What fell. snow is null
// where there's no reading; an empty list when there are none at all.
const PAST_DAYS = 15;
function pastDays(raw, b) {
  const fell = {};
  const plot = raw?.data?.report?.history;
  if (plot?.length) for (const h of plot) fell[h.date] = h.snow;
  else for (const d of globalThis.snotelDaily?.(raw?.data?.snotel) || []) fell[d.date] = d.change == null ? null : Math.max(0, d.change);
  const days = Array.from({ length: PAST_DAYS }, (_, i) => { const date = addDays(b.today, i - PAST_DAYS); return { date, snow: fell[date] ?? null }; });
  return days.some(d => d.snow != null) ? days : [];
}

// Next 15 days on a resort's page and the resorts list: every ski day (6 pm to 6 pm) as a column you
// swipe sideways, its total on top of the night before (moon) and the day (sun) as bars, all on one
// scale. A day the 12-hour periods don't reach (past ~7 days) gets one bar. What fell before today
// (pastDays) sits off screen to the left, one muted bar a day; it shares the forecast's scale unless
// it had more, so the forecast's bars never shrink for it. Call fitStrips() after it's on the page:
// it opens each strip at today. Under each day, what kind of ski day it looks like (daytypes.js) and
// which ski to take (skis.js); with
// pick (a date) the days are buttons and that one is marked.
const BAR_PX = 104;   // the biggest bar's height
function next15(b, past = [], { stacked = false, pick = null } = {}) {
  // The day under each column: 'Wed 9' on the forecast page; 'Wed' over '12/9' on the resort cards (stacked)
  const day = d => stacked ? `${d.date === b.today ? 'Today' : dow(d.date)}<span>${+d.date.slice(5, 7)}/${dom(d.date)}</span>`
    : d.date === b.today ? 'Today' : `${dow(d.date)} <span>${dom(d.date)}</span>`;
  const per = d => [b.periods.find(p => !p.isDay && p.date === addDays(d.date, -1)), b.periods.find(p => p.isDay && p.date === d.date)];
  const max = Math.max(2, ...b.days.flatMap(d => { const ps = per(d); return ps[0] || ps[1] ? ps.map(p => p?.snow || 0) : [d.snow || 0]; }));
  const val = v => v >= 0.5 ? U.snowTxt(v) : v > 0.05 ? 'T' : '0';
  const bar = (p, icon, scale = max) => {
    if (!p) return '<div class="tl-bar"></div>';
    const v = p.snow || 0, rain = precipType(p) === 'rain' && (p.water || 0) >= 0.01, wet = v >= 0.5 || rain;
    const lab = icon ? `<span class="${wet ? '' : 'zero'}">${ICON[icon]}${wet ? (rain && v < 0.5 ? 'R' : val(v)) : ''}</span>` : '';
    return `<div class="tl-bar ${icon || 'one'}">${lab}<i class="t-${rain ? 'rain' : snowClass(p)}" style="height:${Math.max(3, Math.round(BAR_PX * (rain ? Math.max(v, 0.3) : v) / scale))}px"></i></div>`;
  };
  const pastMax = Math.max(max, ...past.map(d => d.snow || 0));
  const fell = past.map((d, i) => {
    const v = d.snow, tot = v == null ? '–' : val(v);
    return `<div class="tl-col past${i === 5 || i === 10 ? ' wk' : ''}${v == null || v < 0.5 ? ' dry' : ''}" role="group" aria-label="${dow(d.date)} ${dom(d.date)}: ${tot}">
      <div class="tl-plot"><b class="tl-tot${(v ?? 0) >= POWDER_IN - 0.5 ? ' c-pow' : ''}">${tot}</b><div class="tl-bars">${v == null ? bar(null) : bar({ snow: v }, '', pastMax)}</div></div>
      <div class="tl-day">${day(d)}</div>
    </div>`;
  }).join('');
  return `<div class="st-scroll nx-scroll${past.length ? ' has-past' : ''}"><div class="tl nx-days">${fell}${b.days.map((d, i) => {
    const [n, dy] = per(d), v = d.snow ?? 0, tot = d.snow == null ? '–' : val(v), type = dayType(b, d.date), ski = skiPick(b, d.date);
    return `<div class="tl-col${i === 5 || i === 10 ? ' wk' : ''}${i === 0 && past.length ? ' now' : ''}${v < 0.5 ? ' dry' : ''}${v >= POWDER_IN - 0.5 ? ' pow' : ''}" ${pick ? `role="button" tabindex="0" aria-pressed="${d.date === pick}" data-day="${d.date}"` : 'role="group"'} aria-label="${dow(d.date)} ${dom(d.date)}: ${tot}${type ? `, ${type.name}` : ''}${ski ? `, ${skiEsc(skiLabel(ski))}` : ''}">
      <div class="tl-plot"><b class="tl-tot${v >= POWDER_IN - 0.5 ? ' c-pow' : ''}">${tot}</b><div class="tl-bars">${n || dy ? bar(n, 'moon') + bar(dy, 'sun') : bar(d, '')}</div></div>
      <div class="tl-day">${day(d)}</div>${dayTile(type)}${skiTile(ski)}
    </div>`;
  }).join('')}</div></div>`;
}
// Fade a strip's edges while there are more days off screen to swipe to. A strip with past days opens
// at today the first time it's fitted (data-at keeps a position a redraw should go back to)
const fitStrip = s => {
  s.classList.toggle('at-end', s.scrollLeft + s.clientWidth >= s.scrollWidth - 4);
  s.classList.toggle('at-start', s.scrollLeft <= 4);
};
function openAtToday(s) {
  const now = s.querySelector('.tl-col.now');
  if (!now || s.dataset.opened) return;
  s.dataset.opened = '1';
  const target = now.getBoundingClientRect().left - s.getBoundingClientRect().left + s.scrollLeft - parseFloat(getComputedStyle(s).paddingLeft);
  // On a screen wider than the forecast, room after the last day so today can still sit at the left
  const short = target - (s.scrollWidth - s.clientWidth);
  if (short > 0) Object.assign(s.firstElementChild.style, { width: 'max-content', paddingRight: `${Math.ceil(short)}px` });
  s.scrollLeft = s.dataset.at != null ? +s.dataset.at : target;
}
const fitStrips = () => document.querySelectorAll('.st-scroll').forEach(s => { openAtToday(s); fitStrip(s); });
document.addEventListener('scroll', ev => { if (ev.target.classList?.contains('st-scroll')) fitStrip(ev.target); }, true);
addEventListener('resize', fitStrips);

// A resort's logo on a white tile, over its initials so the initials show if the file is missing
// (logos/ is git-ignored: the logos are the resorts' trademarks, so they aren't in the open repo)
const INITIALS = { alta: 'AL', snowbird: 'SB', brighton: 'BR', solitude: 'SO', palisades: 'PT' };
const AREA = { 'Little Cottonwood': 'lcc', 'Big Cottonwood': 'bcc' };
// Two letters from the name: the first letters of its first two words (La Rosière LR), or its first two
const initials = n => { const w = n.replace(/[^\p{L}\s-]/gu, '').split(/[\s-]+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : n.slice(0, 2)).toUpperCase(); };
const resortBadge = r => `<span class="rbadge ${AREA[r.canyon] || 'other'}" aria-hidden="true">${INITIALS[r.id] || initials(r.name)}${r.logo ? `<img src="${r.logo}" alt="" onerror="this.remove()">` : ''}</span>`;

// How to read a column: the numbers are new snow, not temperatures
const snowKey = () => `<p class="sb-key"><b>New snow, ${U.metric ? 'cm' : 'inches'}.</b> Forecast for mid-mountain (height on each card). Big number: that ski day's total. ${ICON.moon} overnight before it (6 pm–6 am) + ${ICON.sun} during the day (6 am–6 pm).</p>`;
const snowLegend = () => `<div class="sb-legend"><span><i class="t-snow"></i>Snow</span><span><i class="t-mix"></i>Mix</span><span><i class="t-rain"></i>Rain</span><span><i class="t-pow"></i>${U.powderTxt()}+ day</span><span class="sb-unit">${U.snowName}</span></div>`;

// Weather glyph for a period or hour: inline SVG from theme.js, with a text name for screen readers
function wxKind({ snow, water, frac, cc, isDay }) {
  if (snow >= 0.1 && frac >= 0.5) return ['snow', 'Snow'];
  if (water >= 0.01 && frac < 0.5) return ['rain', 'Rain'];
  if (water >= 0.01) return ['snow', 'Light snow'];
  if (cc == null) return ['', ''];
  if (cc < 25) return isDay ? ['clear', 'Clear'] : ['night', 'Clear'];
  if (cc < 60) return isDay ? ['partly', 'Partly cloudy'] : ['cloud', 'Partly cloudy'];
  return ['cloud', 'Cloudy'];
}
function wxIcon(x) {
  const [k, name] = wxKind(x);
  return k ? `<span class="wx wx-${k}" role="img" aria-label="${name}" title="${name}">${globalThis.ICON?.wx?.[k] || ''}</span>` : '';
}
