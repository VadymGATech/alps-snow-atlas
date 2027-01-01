/* Reads each resort's own open / closed page (tools/open_map.json) into <folder>/<id>.json for the map (open.js).
 *
 *   node tools/open_fetch.js <folder> [id …]
 *
 * .github/workflows/open-status.yml runs this when asked (there is no timer on purpose), because the resort's site only lets its own pages read it from a browser.
 * All Portes du Soleil resort pages share this layout. A page that doesn't look right is an error, never an empty list.
 */
const fs = require('fs'), path = require('path');
const { parseOpen } = require('./open_parse.js');

async function readOpen(page) {
  const run = require('util').promisify(require('child_process').execFile);   // curl follows the proxy settings by itself
  return parseOpen((await run('curl', ['-sSfL', '-m', '40', '--retry', '2', '-A', 'alps-snow-atlas', page], { maxBuffer: 1e8 })).stdout);
}
module.exports = { parseOpen, readOpen };

if (require.main === module) (async () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'open_map.json'), 'utf8')), [dir, ...ids] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  await Promise.all((ids.length ? ids : Object.keys(cfg)).map(async id => {
    try {
      const items = await readOpen(cfg[id].page);
      fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ at: Date.now(), items }));
      console.log(id, items.length, 'listed,', items.filter(i => i.s === 'open').length, 'open');
    } catch (e) { console.error(id, e.message); process.exitCode = 1; }   // its last good list stays
  }));
})();
