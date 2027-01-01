// Reads the runs, lifts and links out of a resort's open / closed page. Plain text work, shared by open_fetch.js and worker/index.js
const STATUS = { open: 'open', prepare: 'soon', closed: 'closed' };
const text = s => s.replace(/<[^>]+>/g, '').replace(/&#0?39;|&rsquo;|&#8217;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  .replace(/(?<=\p{L})[À-Ý]/gu, c => c.toLowerCase());   // "Super-chÂtel"

function parseOpen(html) {
  const items = [];
  for (const card of html.split(/<div class="cell snowflake-sector-single/).slice(1)) {
    const a = text(card.match(/class="sector-name">([^<]*)/)?.[1] || '').replace(/(^|\/|-| )\p{L}/gu, m => m.toUpperCase()).replace(/^(Secteur|Remontees|Remontées|Pistes) (?=.)/, '');
    for (const block of card.split('class="sector-sub-header"').slice(1)) {
      const head = text(block.match(/class="title">([^<]*)/)?.[1] || '');
      for (const [, attr, li] of block.split('</ul>')[0].matchAll(/<li class="item"([^>]*)>([\s\S]*?)<\/li>/g)) {
        const n = text(li.match(/class="title">([\s\S]*?)<\/span>/)?.[1] || ''), s = li.match(/class="status ([\w-]+)/)?.[1];
        if (!n || !STATUS[s]) throw new Error(`can't read "${n}" in ${a}: status ${s}`);
        const d = attr.match(/data-color="(\w*)"/)?.[1] || '';
        const k = /lift/i.test(head) ? 'lift' : /liaison|link/i.test(head) ? 'link' : /^rando/i.test(n) ? 'tour'
          : /luge|nocturne|patinoire/i.test(n) ? '' : /(?<!bleue )snow ?park|superpark|fun slope|boarder|border ?cross/i.test(n) ? 'park' : d ? 'run' : '';
        if (!k) continue;   // sledging, ice rinks, ticket offices
        items.push({ a, k, d, s: STATUS[s], n, h: [...li.matchAll(/class="heuredeb">\s*([\d:]+)/g)].map(m => m[1]).join('-') });
      }
    }
  }
  if (!items.some(i => i.k === 'lift') || !items.some(i => i.k === 'run')) throw new Error('no runs or lifts on the page');
  return items;
}
module.exports = { parseOpen };
