// Which ski to take: one of the skis you own (kept on this phone, "My skis" on a resort's page), or
// what to rent when the day wants a narrower one. A wider ski is never a rental: the widest one you own
// does those days, and the ideal width is only mentioned. Shown for the day tapped
// on a resort's page, and kept off the 15-day strip, where it was clutter.
//
// The day's snow (dayFacts() in daytypes.js) decides what is ideal, as a width underfoot in mm: wide
// floats in deep snow, narrow holds an edge on hard snow. `ideal` is what to ask a rental shop for;
// Both are for skiing on the piste and just beside it, not for off-piste: wider skis would suit that. `ok` is what does the job well enough that renting isn't worth the money. The owned ski closest to
// ideal is the pick, unless it is wider than `ok`: then the pick is to rent. `how` is how an owned ski does
// on the day when it is narrower than ideal, right, or wider; a ski in KNOWN is compared with the day trait by trait.
const SKIS_KEY = 'alps.skis';
const MY_SKIS = [{ name: 'Pandora 99', waist: 99 }];   // until "My skis" is changed on this phone
const WAIST = [60, 140];     // widths accepted for a ski, mm
const DEEP_IN = 24.51 / 2.54;   // 25 cm to ski in: past what a 99 mm all-mountain ski floats well in
const FRESH_IN = DAY_FRESH_IN;   // 10 cm
const TOPUP_IN = DAY_DUST_IN;    // 3 cm: enough to soften a hard piste
// Warm enough to turn the pistes to slush, or to corn on a sunny spring day
const skiWarm = f => ['slush', 'spring'].some(id => DAY_TYPES.find(t => t.id === id).is(f));

const skiIcy = f => DAY_TYPES.find(t => t.id === 'icy').is(f);

// In order; the first whose `is` is true wins, and the last always is
const SKI_NEEDS = [
  { id: 'deep', kind: 'Freeride ski', ideal: [100, 112], ok: [92, 125], egs: 'Nordica Enforcer 100, Salomon QST Blank',
    ask: 'with a raised tip', how: ['It works, but sinks into the new snow: keep your speed up and stay centred',
      'Made for this: floats easily on the piste and beside it',
      'Floats easily, but slow to turn once the snow is tracked out'],
    why: f => `${skiAmt(f.skied)} of new snow: even the pistes ski deep, then cut up`, is: f => f.skied >= DEEP_IN && f.frac >= 0.5 },
  { id: 'fresh', kind: 'All-mountain ski', ideal: [92, 104], ok: [84, 118], egs: 'Nordica Enforcer 100 or Santa Ana 98',
    ask: 'mid-wide, for soft and cut-up snow', how: ['It works, but sinks a little in the deeper spots',
      'Its kind of day: enough float, and steady through cut-up snow',
      'Floats well, slower from edge to edge back on the pistes'],
    why: f => `${skiAmt(f.skied)} of new snow: some width helps on the piste and at its sides`, is: f => f.skied >= FRESH_IN && f.frac >= 0.5 },
  { id: 'wet', kind: 'All-mountain ski', ideal: [88, 100], ok: [80, 112], egs: 'Völkl Kendo 88, Blizzard Black Pearl 88',
    ask: 'mid-width, for wet snow', how: ['It works, but gets pushed around in heavy snow',
      'Steady in heavy, wet snow',
      'Steady in heavy, wet snow, slower from edge to edge'],
    why: () => 'Rain or wet snow: some width helps in the slush', is: f => f.water >= DAY_RAIN_IN && f.frac < 0.5 },
  { id: 'icy', kind: 'Carving ski', ideal: [68, 80], ok: [WAIST[0], 90], egs: 'Faction Dancer 79',
    ask: 'narrow, with freshly sharpened edges', how: ['Bites well, but gets nervous at speed',
      'Bites well on hard snow',
      'Hard work: it feels wide and slips on ice, so ski it gently or wait for the snow to soften'],
    why: () => 'Thawed, then froze again: hard, icy pistes need a narrow ski that holds an edge', is: f => skiIcy(f) && f.skied < TOPUP_IN },
  { id: 'soft', kind: 'All-mountain ski', ideal: [88, 100], ok: [80, 112], egs: 'Völkl Kendo 88, Blizzard Black Pearl 88',
    ask: 'mid-width, for soft snow', how: ['Good on the pistes, less so in the soft heaps beside them',
      'Right at home: easy on soft pistes and in the heaps at the side',
      'Easy in soft snow, slower from edge to edge'],
    why: f => skiIcy(f) ? 'A little new snow over a hard base: an all-round ski copes with both' : skiWarm(f) ? 'Warm, softening snow: some width helps in the slush' : 'Some new snow on the pistes: an all-round ski is right', is: f => f.skied >= TOPUP_IN || f.before >= FRESH_IN || skiWarm(f) },
  { id: 'piste', kind: 'Piste ski', ideal: [72, 88], ok: [WAIST[0], 104], egs: 'Faction Dancer 79, Stöckli Stormrider 88',
    ask: 'narrower, for carving', how: ['Quick from edge to edge, less steady at speed',
      'Right at home carving groomed runs',
      'Good in long, fast turns, slower in short ones than a piste ski'],
    why: f => f.thawed && f.night != null && f.night <= 32 ? 'Thawed, then froze: firm or icy early, so sharp edges help' : f.high == null ? 'Mostly groomed runs' : 'Little new snow, so mostly groomed runs', is: () => true },
];
// Skis we know more about than their width: how their traits meet what the day needs, for someone on the
// piste and just beside it. LINE Pandora 99, the same ski since its first season (2024/25). Specs: lineskis.com;
// flex, camber and the 170 and 184 cm lengths as measured by blisterreview.com. Read December 2026.
// What people say: the ski tests and skiers' reviews in `links`. No long-term owners' thread turned up.
const PANDORA = {
  is: s => /pandora\W*99/i.test(s.name) && s.waist === 99,
  traits: {   // name, number
    width: ['Width', '99 mm'], rocker: ['Rocker', 'tip and tail'], camber: ['Camber', '2–3 mm'], turn: ['Sidecut', '16–19.5 m'], flex: ['Flex', 'stiff tail'],
  },
  specs: [
    ['Widths', '130 mm tip, 99 mm waist, 120 mm tail'],
    ['Lengths', '149, 156, 163, 170, 177 and 184 cm'],
    ['Rocker', 'tip raised 11 mm, tail 6 mm'],
    ['Camber', 'arched 2 mm underfoot (measured at 3–3.5 mm)'],
    ['Turn radius', '16 m at 170 cm, 18 m at 177, 19.5 m at 184'],
    ['Flex', 'tip 5–6 of 10, underfoot 10, tail 8.5 easing to 6'],
    ['Weight', 'about 1.7 kg a ski at 170 cm, 1.9 kg at 177'],
    ['Core', 'aspen and fibreglass, no metal'],
  ],
  says: [
    'Liked by nearly everyone: soft snow, chop, and fast turns on steeper pistes, where it comes alive.',
    'Its limits: ice, short slow turns, and steep bumps, where the stiff tail makes it less forgiving.',
    'They disagree on top speed in rough snow. Most call it calm, two call it too soft to stay stable.',
  ],
  links: [['Blister skier', 'https://blisterreview.com/view-ski-reviews-bcr/entry/2924'], ['Freeride', 'https://www.freeride.com/gear/skis/line-pandora-99.html'],
    ['Ski Essentials', 'https://www.skiessentials.com/2027-ski-test/skis/2027-line-pandora-99'], ['Fall Line', 'https://www.fall-line.co.uk/gear/guide/item/line-pandora-99-review/'],
    ['Forecast', 'https://forecastski.com/blogs/gear/line-pandora-99-review-2027-forecast-ski-test'], ['Pick a Ski', 'https://www.pick-a-ski.com/en/reviews/linepandora99'],
    ['Specs', 'https://lineskis.com/p/pandora-99-skis-2026'], ['Measured', 'https://blisterreview.com/gear-reviews/2024-2025-line-pandora-99']],
  // By what the day needs: rating, summary, [trait, 1 helps / 0 makes little difference / -1 holds it back, why], what people say
  how: {
    deep: f => ({ fit: 'Good', text: 'Plenty of ski for deep pistes and their edges. A wider one only pays off far from the piste', traits: [
      ['width', 1, `Rides up on ${skiAmt(f.skied)} instead of ploughing through it, though you will still sink a little in untouched snow`],
      ['rocker', 1, 'The raised tip climbs over new snow and heaps, so it doesn\'t dive'],
      ['turn', 1, 'Long, open turns suit deep and cut-up snow'],
      ['flex', 0, 'The soft tip rides over heaps. Stay centred, because the stiff tail won\'t forgive leaning back'],
      ['camber', 0, 'Does little in snow this soft'],
    ], say: 'One Ski Essentials tester found it a little small for a deep powder day, but good in the trees' }),
    fresh: f => f.high >= DAY_HEAVY_F ? { fit: 'Good', text: 'Floats and steers well, but warm, heavy snow gets hard to push through. Go early', traits: [
      ['width', 1, `Keeps you on top of ${skiAmt(f.skied)} of heavy snow`],
      ['rocker', 1, 'The raised tip climbs over sticky heaps instead of catching in them'],
      ['flex', -1, 'With a soft tip and no metal, heavy tracked snow knocks it about at speed'],
      ['turn', 0, 'Long, round turns take less effort than short ones in sticky snow'],
    ], say: 'Pick a Ski says heavy, tracked snow comes through more than on heavier skis with metal' }
      : { fit: 'Great', text: 'Its best kind of day, on the piste and beside it', traits: [
        ['width', 1, `${skiAmt(f.skied)} is the depth 99 mm is made for: it floats and still turns easily`],
        ['rocker', 1, 'The raised tip and tail let it pivot, and ride over the heaps that form by midday'],
        ['flex', 1, 'The soft tip soaks up chop while the firm middle and tail hold you steady'],
        ['camber', 0, 'Only matters where the new snow is scraped off, and there it helps you grip'],
      ], say: 'Testers at Ski Essentials and Fall Line liked it most in soft and choppy snow' },
    wet: () => ({ fit: 'Good', text: 'Handles wet, heavy pistes, but expect slow snow', traits: [
      ['width', 1, 'Stays on top of slush that a narrow ski cuts into'],
      ['rocker', 1, 'The raised tip climbs over wet heaps instead of catching'],
      ['flex', -1, 'With no metal in it, heavy piles push it around at speed'],
      ['camber', 0, 'Makes little difference in snow this soft'],
    ], say: 'We found nobody writing about it in the rain, so this goes by how it does in slush' }),
    icy: () => ({ fit: 'Weak', text: 'Skiable, but this is its weak spot. Make slower, rounder turns, or wait for the piste to soften', traits: [
      ['width', -1, 'About 25 mm wider than a carving ski, so it is slower on to its edge and harder to hold there'],
      ['rocker', -1, 'With the tip and tail raised, less of the edge touches the ice'],
      ['camber', 1, 'The arch presses the edge into the snow under your foot. Most of its grip comes from here'],
      ['flex', 1, 'Very stiff underfoot, so the edge doesn\'t fold away'],
      ['turn', 0, 'Wants long turns, and those pick up speed on ice'],
    ], say: 'A skier on Blister gives its edge hold 8 out of 10, very firm snow included. Two Ski Essentials testers still call ice its limit' }),
    soft: f => skiIcy(f) ? { fit: 'OK', text: 'Good in the new snow, but it can skid where the ice shows through', traits: [
      ['width', 0, 'Helps in the new snow, slows you down where it is scraped to ice'],
      ['camber', 1, 'Presses the edge down underfoot when you hit a hard patch'],
      ['rocker', -1, 'Less edge touches the ice, so expect a skid before it holds'],
      ['flex', 1, 'Stiff underfoot, so it stays steady from soft to hard'],
    ], say: 'Testers were pleased with its grip on firm patches, but not on real ice' }
      : skiWarm(f) ? { fit: 'Good', text: 'Easy in soft, slushy snow. It gets harder work once the bumps build up', traits: [
        ['width', 1, 'Stays on top of slush instead of sinking in'],
        ['rocker', 1, 'Smears and pivots easily, and the tip climbs over heaps'],
        ['flex', -1, 'The stiff tail can catch in bumps if you sit back'],
        ['turn', 0, 'Happier in open turns than in quick, short ones'],
      ], say: 'Forecast and Freeride both rate it in slush. A skier on Blister found it less forgiving in bumps' }
      : { fit: 'Great', text: 'Right at home on soft pistes and in the loose snow at the sides', traits: [
        ['width', 1, 'Glides over loose snow and the heaps at the piste edge'],
        ['camber', 1, 'Grips the groomed base under the soft layer'],
        ['rocker', 1, 'Starts turns easily and doesn\'t catch in the soft snow'],
        ['flex', 0, 'Steady at speed, but the stiff tail is hard work in steep bumps'],
      ], say: 'Testers and skiers agree it is good on soft pistes and in light chop' },
    piste: f => f.thawed && f.night != null && f.night <= 32 ? { fit: 'OK', text: 'The piste is likely firm or icy at first, so it gets better as the day warms', traits: [
      ['width', -1, 'Slower on to its edge than a piste ski, and you notice it on firm snow'],
      ['camber', 1, 'The arch presses the edge in under your foot, so firm snow is fine'],
      ['rocker', -1, 'Less edge touches the snow, so it skids sooner on icy patches'],
      ['turn', 0, 'Best in long turns, once the snow softens'],
    ], say: 'Testers were pleased with its grip on firm patches, but not on real ice' }
      : { fit: 'Good', text: 'Fun in fast, long turns. A narrower ski is quicker in short ones', traits: [
        ['turn', 1, 'Its 16–19.5 m radius, by length, is made for fast, long turns on open pistes'],
        ['camber', 1, 'Gives grip and some spring out of each turn'],
        ['flex', 1, 'The stiff tail holds and pushes you into the next turn, if you ski it with speed'],
        ['width', -1, 'About 20 mm wider than a piste ski, so slower from edge to edge'],
        ['rocker', 0, 'Starts turns easily, but a little less edge touches the snow'],
      ], say: 'Ski Essentials testers and a skier on Blister like it best going fast on steeper pistes, not in short, slow turns' },
  },
};
const KNOWN = [PANDORA];
const skiAmt = inches => `${U.snowTxt(inches)}${U.metric ? ' cm' : ''}`;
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
  const best = [...mySkis()].sort((x, y) => Math.abs(x.waist - mid) - Math.abs(y.waist - mid))[0] || null;   // your closest to ideal
  const own = best && best.waist <= need.ok[1] ? best : null;
  return { need, best, own, why: need.why(f), facts: f, rough: date >= addDays(b.today, DAY_ROUGH) };
}
const skiSide = (n, s) => s.waist < n.ideal[0] ? 0 : s.waist > n.ideal[1] ? 2 : 1;   // narrower than ideal, right, wider
const skiFit = (n, s) => skiSide(n, s) === 1 ? 'Great' : s.waist >= n.ok[0] && s.waist <= n.ok[1] ? 'Good' : skiSide(n, s) ? 'Weak' : 'OK';
const skiKnown = s => KNOWN.find(k => k.is(s));
const skiHow = (n, s, f) => skiKnown(s)?.how[n.id](f) || { fit: skiFit(n, s), text: n.how[skiSide(n, s)] };

// A pair of skis, drawn as wide as the ski is (70 mm slim, 115 mm fat): pointed tips, narrower waist
function skiIcon(waist) {
  const w = 1.1 + 1.3 * (Math.min(118, Math.max(68, waist)) - 68) / 50, e = w + 0.6;   // half widths: waist, ends
  const ski = `<path d="M0 -11C${e * 0.7} -9.6 ${e} -8 ${e} -6.4C${e} -3 ${w} -2 ${w} 1S${e} 6 ${e} 10.4H${-e}C${-e} 6 ${-w} 4 ${-w} 1S${-e} -3 ${-e} -6.4C${-e} -8 ${-e * 0.7} -9.6 0 -11z"/><path class="sk-bind" d="M${-w} -1.6h${2 * w}v1.5h${-2 * w}zM${-w} 2.6h${2 * w}v1.5h${-2 * w}z"/>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(7.4 12.2) rotate(-7)">${ski}</g><g transform="translate(16.6 12.2) rotate(7)">${ski}</g></svg>`;
}
const pickWaist = p => p.own ? p.own.waist : Math.round((p.need.ideal[0] + p.need.ideal[1]) / 2);
// Each trait of the ski against the day, then what people say
const TRAIT_MARK = { 1: ['up', 'Helps'], 0: ['mid', 'Neutral'], '-1': ['down', 'Holds back'] };
const skiTraits = (k, how) => `<ul class="sk-traits">${how.traits.map(([id, v, why]) => `<li><div><b>${k.traits[id][0]}</b><small>${k.traits[id][1]}</small></div><p><span class="${TRAIT_MARK[v][0]}">${TRAIT_MARK[v][1]}</span>${why}.</p></li>`).join('')}</ul>
    <p class="sk-say"><b>What skiers say:</b> ${how.say}.</p>`;
// The ski from the side, its lift and arch drawn far taller than they are
const SKI_SIDE = `<svg class="sk-side" viewBox="0 0 320 64" role="img" aria-label="Side view: raised tail, arched middle, raised tip"><path class="snow" d="M6 50h308"/><path class="ski" d="M12 34C30 44 48 49 70 49C110 49 125 41 160 41S210 49 235 49C265 49 288 38 308 18"/><text x="12" y="24">Tail 6 mm</text><text x="160" y="32" text-anchor="middle">Arch 2 mm</text><text x="294" y="14" text-anchor="end">Tip 11 mm</text></svg>`;
// The ski itself: its numbers and what people say about it. Kept open or closed from day to day
let skiAboutOpen = false;
const skiAbout = (k, s) => `<details class="sk-about"${skiAboutOpen ? ' open' : ''} ontoggle="skiAboutOpen = this.open"><summary>About the ${skiEsc(s.name)}</summary>${SKI_SIDE}
    <dl>${k.specs.map(([a, v]) => `<div><dt>${a}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <ul>${k.says.map(x => `<li>${x}</li>`).join('')}</ul>
    <p>From ${k.links.map(([a, u]) => `<a href="${u}" target="_blank" rel="noopener">${a}</a>`).join(', ')}. How it meets each day is our estimate, for skiing on the piste and just beside it.</p></details>`;
// The tapped day in full: what to take, why, and what to ask for at a rental shop
function skiDetail(b, date, resort) {
  const p = skiPick(b, date);
  if (!p) return '';
  const n = p.need, kind = n.kind.toLowerCase();
  // Your own location (resorts page) has no name to search shops by
  const place = !resort || resort.here ? '' : resort.name;
  const shops = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`ski rental ${place}`.trim())}`;
  const how = p.best && skiHow(n, p.best, p.facts), known = p.best && skiKnown(p.best), wider = p.best && skiSide(n, p.best) === 0;   // wider: not worth renting
  return `<div class="sk-day ${p.own ? 'own' : 'rent'}"><i class="sk-pic">${skiIcon(pickWaist(p))}</i><div>
      <p>Which ski${p.rough ? ' · rough guess this far out' : ''}</p>
      <h3>${p.own ? `Take your ${skiEsc(p.own.name)}` : `Rent a ${kind}`}</h3><small>${p.why}.</small></div></div>
    ${p.best ? `<p class="sk-how"><b>How your ${skiEsc(p.best.name)} would ski <span class="${how.fit.toLowerCase()}">${how.fit}</span></b>${how.text}.</p>${known ? skiTraits(known, how) : ''}` : ''}
    <p class="sk-ideal">Ideal: ${kind}, ${n.ideal[0]}–${n.ideal[1]} mm underfoot, ${n.ask}. For example ${n.egs}.${wider || how?.fit === 'Great' ? '' : ` <a href="${shops}" target="_blank" rel="noopener">Rental shops${place ? ' nearby' : ''}</a>`}</p>${known ? skiAbout(known, p.best) : ''}`;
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
