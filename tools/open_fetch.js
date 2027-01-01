/* Reads each resort's own open / closed page (tools/open_map.json) into <folder>/<id>.json for the map (open.js).
 *
 *   node tools/open_fetch.js <folder> [id …]
 *
 * .github/workflows/open-status.yml runs this when asked (there is no timer on purpose), because the resort's site only lets its own pages read it from a browser.
 * All Portes du Soleil resort pages share this layout. A page that doesn't look right is an error, never an empty list.
 */
const fs = require('fs'), path = require('path');
const STATUS = { open: 'open', prepare: 'soon', closed: 'closed' };
const text = s => s.replace(/<[^>]+>/g, '').replace(/&#0?39;|&rsquo;|&#8217;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function parseOpen(html) {
  const items = [];
  for (const card of html.split(/<div class="cell snowflake-sector-single/).slice(1)) {
    const a = text(card.match(/class="sector-name">([^<]*)/)?.[1] || '').replace(/(^|\/|-| )\p{L}/gu, m => m.toUpperCase());
    for (const block of card.split('class="sector-sub-header"').slice(1)) {
      const head = text(block.match(/class="title">([^<]*)/)?.[1] || '');
      for (const [, attr, li] of block.split('</ul>')[0].matchAll(/<li class="item"([^>]*)>([\s\S]*?)<\/li>/g)) {
        const n = text(li.match(/class="title">([\s\S]*?)<\/span>/)?.[1] || ''), s = li.match(/class="status ([\w-]+)/)?.[1];
        if (!n || !STATUS[s]) throw new Error(`can't read "${n}" in ${a}: status ${s}`);
        const d = attr.match(/data-color="(\w*)"/)?.[1] || '';
        const k = /lift/i.test(head) ? 'lift' : /liaison|link/i.test(head) ? 'link' : /^snowpark/i.test(n) ? 'park' : /^rando/i.test(n) ? 'tour' : 'run';
        items.push({ a, k, d, s: STATUS[s], n, h: [...li.matchAll(/class="heuredeb">\s*([\d:]+)/g)].map(m => m[1]).join('-') });
      }
    }
  }
  if (!items.some(i => i.k === 'lift') || !items.some(i => i.k === 'run')) throw new Error('no runs or lifts on the page');
  return items;
}
async function readOpen(page) {
  const { execFileSync } = require('child_process');   // curl follows the proxy settings by itself
  return parseOpen(execFileSync('curl', ['-sSfL', '-m', '40', '--retry', '2', '-A', 'alps-snow-atlas', page], { maxBuffer: 1e8 }).toString());
}
module.exports = { parseOpen, readOpen };

if (require.main === module) (async () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'open_map.json'), 'utf8')), [dir, ...ids] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ids.length ? ids : Object.keys(cfg)) {
    try {
      const items = await readOpen(cfg[id].page);
      fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ at: Date.now(), items }));
      console.log(id, items.length, 'listed,', items.filter(i => i.s === 'open').length, 'open');
    } catch (e) { console.error(id, e.message); process.exitCode = 1; }   // its last good list stays
  }
})();
