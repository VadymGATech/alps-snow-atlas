// Checks which ski skis.js picks on made-up days. Run: node tools/test_skis.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem(k, v) { store[k] = v; } };
vm.runInThisContext(['units.js', 'snow.js', 'forecast-data.js', 'daytypes.js', 'skis.js'].map(read).join('\n')
  + ';globalThis.T = { PANDORA, SKI_NEEDS, skiPick, skiDetail, setSkis, mySkis };');

// Three days of hours, dry, -2 °C by day and -7 °C at night unless told otherwise
function make({ before, night, lift } = {}, date = '2027-01-10') {
  const hs = [];
  for (const d of [addDays(date, -2), addDays(date, -1), date]) for (let h = 0; h < 24; h++) {
    const t = `${d}T${String(h).padStart(2, '0')}:00`, run = d === date && h > 9 && h <= 16;
    const o = run ? lift : t <= `${addDays(date, -1)}T16:00` ? before : t <= `${date}T09:00` ? night : {};
    hs.push({ t, snow: 0, water: 0, frac: null, sun: 1, wg: 10, tempF: run ? 28 : 20, app: 20, ...o });
  }
  return { allHours: hs, today: date };
}
const wide = { name: 'Fat', waist: 112 }, slim = { name: 'Slim', waist: 74 }, pan = { name: 'Pandora 99', waist: 99 };
const CASES = [   // what the day needs, the pick with only the Pandora, the pick with all three
  ['piste', {}, pan, slim], ['deep', { night: { snow: 0.7 } }, pan, wide], ['fresh', { night: { snow: 0.3 } }, pan, pan],
  ['soft', { night: { snow: 0.1 } }, pan, pan], ['soft', { before: { snow: 0.3 } }, pan, pan],
  ['icy', { before: { water: 0.02, frac: 0 } }, null, slim],
  ['wet', { lift: { water: 0.02, frac: 0.1, tempF: 38 } }, pan, pan],
  ['soft', { lift: { tempF: 41 } }, pan, pan, '2027-04-05'],
];
assert.deepStrictEqual(T.mySkis(), [pan]);
for (const [need, o, one, all, date = '2027-01-10'] of CASES) {
  const b = make(o, date), pick = skis => { T.setSkis(skis); return T.skiPick(b, date); };
  assert.strictEqual(pick([pan]).need.id, need, JSON.stringify(o));
  assert.strictEqual(T.skiPick(b, date).own, one, need);
  assert.strictEqual(pick([wide, slim, pan]).own, all, need);
  assert.strictEqual(pick([]).own, null);
  assert(!/null|NaN|undefined/.test(T.skiDetail(b, date, { name: 'Verbier' })));
}
// Never a wider rental; how the Pandora does, and the ideal, are still said. A narrower one can be rented
T.setSkis([pan]);
const deep = T.skiDetail(make({ night: { snow: 0.7 } }), '2027-01-10', { name: 'Verbier' }), ice = T.skiDetail(make({ before: { water: 0.02, frac: 0 } }), '2027-01-10', { name: 'Verbier' });
assert(deep.includes('Take your Pandora 99') && deep.includes('Plenty of ski for deep pistes') && deep.includes('100–112 mm') && !/Rent/.test(deep));
assert(ice.includes('Rent a carving ski') && ice.includes('How your Pandora 99 would ski') && ice.includes('Rental shops'));
// Real ice is a rental day; a few cm of new snow over it isn't. A ski nobody has notes on goes by its width
const crust = make({ before: { water: 0.02, frac: 0 }, night: { snow: 0.1 } });
assert.strictEqual(T.skiPick(crust, '2027-01-10').own.name, 'Pandora 99');
assert(T.skiDetail(crust, '2027-01-10').includes('where the ice shows through'));
T.setSkis([{ name: 'Other', waist: 99 }]);
assert(T.skiDetail(make({ night: { snow: 0.7 } }), '2027-01-10').includes('sinks into the new snow'));
for (const n of T.SKI_NEEDS) assert(CASES.some(c => c[0] === n.id), `no case for ${n.id}`);
// Every kind of day compares at least four of the Pandora's traits and says what skiers think of it
const seen = new Set();
T.setSkis([pan]);
for (const [, o, , , date = '2027-01-10'] of [...CASES, [0, { before: { water: 0.02, frac: 0 }, night: { snow: 0.1 } }], [0, { night: { snow: 0.3 }, lift: { tempF: 33 } }], [0, { before: { water: 0.02, frac: 0 }, lift: { tempF: 36 } }]]) {
  const p = T.skiPick(make(o, date), date), h = T.PANDORA.how[p.need.id](p.facts);
  assert(['Great', 'Good', 'OK', 'Weak'].includes(h.fit) && h.text && h.say && h.traits.length >= 4, p.need.id);
  assert.strictEqual(new Set(h.traits.map(t => t[0])).size, h.traits.length);
  for (const [id, v, why] of h.traits) assert(T.PANDORA.traits[id] && [1, 0, -1].includes(v) && why);
  seen.add(h.text);
}
assert.strictEqual(seen.size, 10);
assert.strictEqual(T.skiPick({ allHours: [], today: '2027-01-10' }, '2027-01-10'), null);
T.setSkis([{ name: '<b>x', waist: 99 }]);
assert(!T.skiDetail(make(), '2027-01-10').includes('<b>x'));
console.log(`${CASES.length} days: all as expected`);
