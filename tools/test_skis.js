// Checks which ski skis.js picks on made-up days. Run: node tools/test_skis.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem(k, v) { store[k] = v; } };
vm.runInThisContext(['units.js', 'snow.js', 'forecast-data.js', 'daytypes.js', 'skis.js'].map(read).join('\n')
  + ';globalThis.T = { SKI_NEEDS, skiPick, skiDetail, setSkis, mySkis };');

// Three days of hours, dry, -2 °C by day and -7 °C at night unless told otherwise
function make({ before, night, lift, pm } = {}, date = '2027-01-10') {
  const hs = [];
  for (const d of [addDays(date, -2), addDays(date, -1), date]) for (let h = 0; h < 24; h++) {
    const t = `${d}T${String(h).padStart(2, '0')}:00`, run = d === date && h > 9 && h <= 16;
    const o = run ? { ...lift, ...(h > 12 && pm) } : t <= `${addDays(date, -1)}T16:00` ? before : t <= `${date}T09:00` ? night : {};
    hs.push({ t, snow: 0, water: 0, frac: null, sun: 1, wg: 10, tempF: run ? 28 : 20, app: 20, ...o });
  }
  return { allHours: hs, today: date };
}
const wide = { name: 'Fat', waist: 112 }, slim = { name: 'Slim', waist: 74 }, pan = { name: 'Pandora 99', waist: 99 };
const D = '2027-01-10', ice = { before: { water: 0.02, frac: 0 } };
const CASES = [   // what the day needs, the morning and afternoon on the Pandora, the closest of all three skis
  ['piste', {}, 'Good/Good', slim],
  ['deep', { night: { snow: 0.7 } }, 'Great/Good', wide],   // it dumps all night: powder, then chopped up
  ['deep', { night: { snow: 0.7 }, lift: { tempF: 33 } }, 'Good/OK', wide],
  ['deep', { night: { snow: 0.7 }, pm: { water: 0.05, frac: 0.6, snow: 0 } }, 'Great/Good', wide],
  ['fresh', { night: { snow: 0.3 } }, 'Perfect/Good', pan],
  ['fresh', { night: { snow: 0.3 }, lift: { wg: 30 } }, 'Good/Good', pan],
  ['fresh', { night: { snow: 0.3 }, lift: { snow: 0.6 } }, 'Perfect/Great', pan],
  ['fresh', { pm: { snow: 1.2 } }, 'Good/Great', pan],   // starts snowing at noon
  ['soft', { night: { snow: 0.1 } }, 'Great/Good', pan], ['soft', { night: { snow: 0.17 } }, 'Perfect/Great', pan],
  ['soft', { before: { snow: 0.3 } }, 'Great/Good', pan],
  ['icy', ice, 'No', slim], ['soft', { ...ice, night: { snow: 0.1 } }, 'OK/OK', pan], ['piste', { ...ice, lift: { tempF: 36 } }, 'OK/Good', slim],
  ['wet', { lift: { water: 0.02, frac: 0.1, tempF: 38 } }, 'OK', pan],
  ['piste', { lift: { wg: 30 } }, 'OK', slim],
  ['soft', { lift: { tempF: 41 } }, 'Good/Good', pan, '2027-04-05'],
];
assert.deepStrictEqual(T.mySkis(), [pan]);
for (const [need, o, ok, best, date = D] of CASES) {
  const b = make(o, date), html = () => T.skiDetail(b, date, { name: 'Verbier' });
  T.setSkis([pan]);
  const p = T.skiPick(b, date), one = html();
  assert.deepStrictEqual([p.need.id, p.ride.map(r => r.ok).join('/')], [need, ok], JSON.stringify(o));
  assert(one.includes('Pandora 99') && one.includes('Ideal: ') && one.includes('Rent one') === (ok === 'No'), one);
  T.setSkis([wide, slim, pan]);
  assert.strictEqual(T.skiPick(b, date).ski, best, need);
  T.setSkis([]);
  assert(html().includes('Ideal: ') && html().includes('Rent one'));
  assert(!/null|NaN|undefined/.test(one + html()));
}
for (const n of T.SKI_NEEDS) assert(CASES.some(c => c[0] === n.id), `no case for ${n.id}`);
// Too narrow is only OK, never a reason to rent wider
T.setSkis([slim]);
assert.strictEqual(T.skiPick(make({ night: { snow: 0.7 } }), D).ride[0].ok, 'OK');
assert(!T.skiDetail(make({ night: { snow: 0.7 } }), D).includes('Rent'));
assert.strictEqual(T.skiPick({ allHours: [], today: D }, D), null);
T.setSkis([{ name: '<b>x', waist: 99 }]);
assert(!T.skiDetail(make(), D).includes('<b>x'));
console.log(`${CASES.length} days: all as expected`);
