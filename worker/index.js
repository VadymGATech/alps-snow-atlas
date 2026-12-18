// Cloudflare Worker for the Alps Snow Atlas: serves the static site, stamps each deploy's version
// into the offline copy (sw.js), and passes Open-Meteo requests for the resorts' own forecast points
// through Cloudflare's cache (/api/om/forecast|ensemble|previous), for when Open-Meteo turns a phone
// away: its free service limits each internet address, and a phone network shares one address among
// many people. The Wasatch original's nightly scorecard, Alta report and powder alerts aren't here.

import resortsCfg from '../data/resorts.json';

const OM_UP = {
  forecast: 'https://api.open-meteo.com/v1/forecast',
  ensemble: 'https://ensemble-api.open-meteo.com/v1/ensemble',
  previous: 'https://previous-runs-api.open-meteo.com/v1/forecast',
};
const OM_MAX_AGE = 900;   // 15 min

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/sw.js') return stampedServiceWorker(request, env);
    const om = url.pathname.match(/^\/api\/om\/(forecast|ensemble|previous)$/);
    if (om) return openMeteo(url, om[1]);
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};

// The offline copy (sw.js) serves the app's files from its own cache, so each deploy gives that cache
// a new name: the deploy's version id goes on the end of CACHE
async function stampedServiceWorker(request, env) {
  const r = await env.ASSETS.fetch(request);
  if (!r.ok) return r;
  const id = (env.VERSION?.id || 'dev').slice(0, 8);
  const body = (await r.text()).replace(/const CACHE = '([^']+)'/, (m, name) => `const CACHE = '${name}-${id}'`);
  return new Response(body, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
}

// Only the resorts' own points, so the worker can't be used as an open proxy
async function openMeteo(url, kind) {
  const lat = +url.searchParams.get('latitude'), lon = +url.searchParams.get('longitude');
  if (!resortsCfg.resorts.some(r => Math.abs(r.point.lat - lat) < 0.001 && Math.abs(r.point.lon - lon) < 0.001)) return new Response('Not found', { status: 404 });
  const cache = caches.default, key = new Request(url.toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  let r;
  try { r = await fetch(`${OM_UP[kind]}?${url.searchParams}`, { headers: { 'User-Agent': 'alps-snow-atlas' }, signal: AbortSignal.timeout(20000) }); }
  catch (e) { return new Response(`Open-Meteo didn't answer: ${e.message || e}`, { status: 504, headers: { 'cache-control': 'no-store' } }); }
  if (!r.ok) return new Response(`${r.status} from Open-Meteo`, { status: 502, headers: { 'cache-control': 'no-store' } });
  const res = new Response(r.body, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${OM_MAX_AGE}` } });
  await cache.put(key, res.clone());
  return res;
}
