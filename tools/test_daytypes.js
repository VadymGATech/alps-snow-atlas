// Checks the ski day types (daytypes.js) on made-up days, and that every type has its picture saved
// for offline use. Run: node tools/test_daytypes.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
globalThis.localStorage = { getItem: () => globalThis.unitsPref || null, setItem() {} };
vm.runInThisContext(['units.js', 'snow.js', 'forecast-data.js', 'daytypes.js'].map(read).join('\n')
  + ';globalThis.T = { DAY_TYPES, DAY_ICON, dayType, dayNotes, dayDetail, dayTile, dayTypeKey };');

// Three days of hours, sunny and -2 °C by day (-7 °C at night) unless told otherwise. before: the lift
// day before; night: 17:00 to 9:00; lift: 10:00 to 16:00
function make({ before, night, lift, am, pm } = {}, date = '2027-01-10') {
  const hs = [];
  for (const d of [addDays(date, -2), addDays(date, -1), date]) for (let h = 0; h < 24; h++) {
    const t = `${d}T${String(h).padStart(2, '0')}:00`, run = d === date && h > 9 && h <= 16;
    const o = run ? { ...lift, ...(h <= 12 ? am : h >= 14 ? pm : {}) } : t > `${addDays(date, -1)}T16:00` && t <= `${date}T09:00` ? night : t <= `${addDays(date, -1)}T16:00` ? before : {};
    hs.push({ t, snow: 0, water: 0, frac: null, sun: 1, cc: 0, wg: 10, tempF: run ? 28 : 20, app: 20, ...o });
  }
  return { allHours: hs, today: date };
}
const CASES = [
  ['bluebird', {}], ['bluebird', { lift: { tempF: 41 } }],
  ['bluebird', { lift: { sun: null, cc: 5 } }],            // a forecast saved before sunshine was asked for
  ['bluebird', { lift: { snow: 0.1, water: 0.01, frac: 1 } }],   // a trace of snow under full sun
  ['bluebird', { night: { tempF: 34 }, lift: { tempF: 47 } }],   // mild and sunny in January isn't slush
  ['mixed', { lift: { sun: 0.5 } }], ['flat', { lift: { sun: 0.1 } }],
  ['wind', { lift: { wg: 36 } }], ['cold', { lift: { app: -6 } }],
  ['rain', { lift: { water: 0.02, frac: 0.1, tempF: 38 } }],
  ['storm', { lift: { snow: 0.4, water: 0.04, frac: 1, sun: 0 } }], ['flurries', { lift: { snow: 0.1, water: 0.01, frac: 1, sun: 0.3 } }],
  ['bluebird-pow', { night: { snow: 0.3 } }], ['powder', { night: { snow: 0.3 }, lift: { sun: 0.2 } }],
  ['heavy', { night: { snow: 0.3 }, lift: { tempF: 33 } }],
  ['leftover', { before: { snow: 0.3 } }], ['choppy', { before: { snow: 0.3 }, lift: { tempF: 34 } }],
  ['dusting', { night: { snow: 0.1 } }],
  // sun isn't enough for "Bluebird": not over chop, wind or a refrozen thaw, nor pow under half a sky
  ['choppy', { night: { snow: 0.2 } }], ['choppy', { night: { snow: 0.1 }, lift: { tempF: 33 } }],
  ['choppy', { night: { snow: 0.1 }, lift: { snow: 0.15, water: 0.02, frac: 1 } }], ['sunny', { lift: { wg: 28 } }],
  ['sunny', { before: { tempF: 47 }, lift: { tempF: 38 } }], ['powder', { night: { snow: 0.3 }, lift: { sun: 0.6 } }],
  ['powder', { night: { snow: 0.3 }, lift: { wg: 28 } }],
  ['icy', { before: { water: 0.02, frac: 0 } }], ['icy', { before: { tempF: 47 } }],
  ['slush', { night: { tempF: 35 }, lift: { tempF: 48, sun: 0.4 } }], ['slush', { night: { tempF: 35 }, lift: { tempF: 48 } }, '2027-04-05'],
  ['spring', { lift: { tempF: 41 } }, '2027-04-05'], ['bluebird', {}, '2027-03-28'], ['bluebird', {}, '2027-01-01'],
];
for (const [want, o, date] of CASES) assert.strictEqual(T.dayType(make(o, date), date || '2027-01-10')?.id, want, JSON.stringify([o, date]));
for (const t of T.DAY_TYPES) assert(CASES.some(c => c[0] === t.id), `no case for ${t.id}`);

// Gaps in the data: no hours, too few, and hours with nothing in them name no day and break nothing
const D = '2027-01-10', full = make();
const blank = { ...full, allHours: full.allHours.map(h => ({ t: h.t, snow: null, water: null, frac: null, sun: null, cc: null, wg: null, tempF: null, app: null })) };
for (const b of [{ allHours: [], today: D }, { ...full, allHours: full.allHours.filter(h => h.t <= `${D}T12:00`) }, blank]) {
  assert.strictEqual(T.dayType(b, D), null);
  assert(T.dayDetail(b, D).includes('Not enough')); assert(T.dayTile(null));
}
const bare = make(); for (const h of bare.allHours) h.wg = h.app = h.tempF = null;
assert(!/null|NaN|undefined/.test(T.dayDetail(bare, D)));

const pistes = o => /likely ([^.]*)\./.exec(T.dayDetail(make(o), D))[1];
assert.strictEqual(pistes({}), 'groomed, bumpier late in the day');
assert.strictEqual(pistes({ night: { snow: 0.3 } }), 'deep at first, choppy and bumpy by midday');
assert.strictEqual(pistes({ before: { water: 0.02, frac: 0 } }), 'hard and icy');
const notes = o => T.dayNotes(T.dayType(make(o), D)).join('|');
assert.strictEqual(notes({ am: { sun: 0 } }), 'Clears in the afternoon');
assert.strictEqual(notes({ pm: { sun: 0 } }), 'Best sun in the morning');
assert.strictEqual(notes({ lift: { wg: 28 } }), 'Gusty');
assert(T.dayType({ ...full, today: '2027-01-03' }, D).rough && !T.dayType(full, D).rough);

assert.deepStrictEqual(Object.keys(T.DAY_ICON).sort(), T.DAY_TYPES.map(t => t.id).sort());
const sw = read('sw.js'), pics = fs.readdirSync(path.join(root, 'img/days')).sort();
assert.deepStrictEqual(pics, T.DAY_TYPES.map(t => `${t.id}.svg`).sort());
for (const p of pics) assert(sw.includes(`'img/days/${p}'`), `sw.js doesn't save ${p}`);
assert(!/null|NaN|undefined/.test(T.dayTypeKey()));
console.log(`${CASES.length} days, ${T.DAY_TYPES.length} types: all as expected`);
