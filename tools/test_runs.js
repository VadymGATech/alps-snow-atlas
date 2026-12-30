// Checks the steepness maths in runs.js on made-up slopes, and data/runs.json for odd runs. Run: node tools/test_runs.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
vm.runInThisContext(read('runs.js') + ';globalThis.T = { runStats, runLine, runFacing, runBand };');
const { runStats, runLine, runFacing, runBand } = T;
const near = (a, b, e = 0.05) => assert(Math.abs(a - b) <= e, `${a} is not ${b}`);
const deg = d => Math.tan(d * Math.PI / 180);

// an even 20° slope, 500 m on the ground
let s = runStats(Array.from({ length: 51 }, (_, i) => 2000 - i * 10 * deg(20)), 10);
near(s.max, 20); near(s.avg, 20); near(s.drop, 500 * deg(20)); near(s.len, 500 / Math.cos(20 * Math.PI / 180)); near(s.up, 0);
near(s.share[2], 1); s.deg.forEach(d => near(d, 20));
// 10° with 100 m at 35° in the middle: found, in the right place
let z = [2000]; for (let i = 1; i <= 60; i++) z.push(z[i - 1] - 10 * deg(i > 30 && i <= 40 ? 35 : 10));
s = runStats(z, 10);
near(s.max, 35); assert(s.from >= 30 && s.to <= 40); near(Math.max(...s.deg), 35);
// a single 10 m bump doesn't count as 50 m of steep
z = [2000]; for (let i = 1; i <= 60; i++) z.push(z[i - 1] - 10 * deg(i === 30 ? 45 : 10));
assert(runStats(z, 10).max < 20);
// shorter than the 50 m stretch
near(runStats([100, 95, 90], 10).max, Math.atan(0.5) * 180 / Math.PI);
assert.deepStrictEqual([0, 7.9, 8, 14, 22, 30, 60].map(runBand), [0, 0, 1, 2, 3, 4, 4]);
assert.deepStrictEqual(runLine('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
assert.strictEqual(runFacing([[7, 46], [7.01, 46]]), 'E'); assert.strictEqual(runFacing([[7, 46], [7, 45.9]]), 'S');

if (fs.existsSync(path.join(__dirname, '../data/runs.json'))) {
  const runs = JSON.parse(read('data/runs.json')).runs, ids = new Set();
  for (const r of runs) {
    let v = 0; const h = r.z.map(d => (v += d) / 10), l = runLine(r.g), st = runStats(h, r.l / (h.length - 1));
    assert(!ids.has(r.i), `${r.i} twice`); ids.add(r.i);
    assert(l.length > 1 && h.length > 1 && h.every(x => x > 300 && x < 4500), `${r.i} heights`);
    assert(h[0] >= h.at(-1) - 3.1, `${r.i} runs uphill`);
    assert(st.max < 60, `${r.i} ${r.n} ${st.max}°`);
  }
  console.log(runs.length, 'runs checked');
}
console.log('ok');
