// Checks the open / closed list reader and data/openmap.json. Run: node tools/test_open.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const { parseOpen } = require('./open_fetch.js');
vm.runInThisContext(read('open.js') + ';globalThis.T = { openKey, openName, openCount };');
const { openKey, openName, openCount } = T;

const li = (n, s, c = '', h = '') => `<li class="item" ${c && `data-color="${c}"`} ><span class="title">${n}</span><div class="horaires">${h}</div><span class="status ${s}">x</span></li>`;
const block = (t, l) => `<div class="sector-sub-header"><span class="title">${t}</span></div><ul class="sector-content">${l}</ul>`;
const page = (...b) => `<div class="cell snowflake-sector-single x"><span class="sector-name">Plateau/station</span>${b.join('')}</div>`;
const html = page(block('Slopes', li('La cr&ecirc;te', 'open', 'blue') + li("Le q&#039;mont", 'prepare', 'blue') + li('Snowpark stash', 'closed')),
  block('Ski lifts', li('Td4 mossettes', 'closed', '', '<span class="heuredeb">09:15</span><p>-</p><span class="heuredeb">16:30</span>')), block('Liaisons', li('Avoriaz - les crosets via mossettes france', 'open')));
const it = parseOpen(html);
assert.deepStrictEqual(it.map(i => [i.k, i.s, i.d, i.h]), [['run', 'open', 'blue', ''], ['run', 'soon', 'blue', ''], ['park', 'closed', '', ''], ['lift', 'closed', '', '09:15-16:30'], ['link', 'open', '', '']]);
assert.strictEqual(it[0].a, 'Plateau/Station'); assert.strictEqual(it[1].n, "Le q'mont");
assert.strictEqual(openName(it[3]), 'Mossettes'); assert.strictEqual(openName(it[4]), 'Avoriaz – les Crosets via Mossettes France');
assert.strictEqual(openKey({ k: 'run', n: 'La  Crête' }), 'run|la crete');
assert.deepStrictEqual(openCount(it, 'run'), [1, 2]);
// a changed page or a new status word is an error, never an empty or guessed list
assert.throws(() => parseOpen('<html></html>')); assert.throws(() => parseOpen(page(block('Slopes', li('A', 'maybe')))));

const map = JSON.parse(read('data/openmap.json')).resorts, runs = new Set(JSON.parse(read('data/runs.json')).runs.map(r => r.i));
for (const [id, c] of Object.entries(map)) {
  const own = new Set(c.lines.map(l => l.i)), seen = new Map();
  for (const [k, ids] of Object.entries(c.on)) for (const i of ids) {
    assert(runs.has(i) || own.has(i), `${id} ${k}: no line ${i}`);
    assert(!seen.has(i), `${id}: line ${i} is both ${seen.get(i)} and ${k}`); seen.set(i, k);
  }
  assert(JSON.parse(read('data/resorts.json')).resorts.find(r => r.id === id).open_list, `${id} has no open_list in resorts.json`);
}
console.log('ok');
