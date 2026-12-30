"""Builds data/runs.json: every downhill run around the app's resorts, with a height profile along it.

Runs: OpenStreetMap (piste:type=downhill) through the Overpass API, ODbL.
Heights, best source first, one source for a whole run:
  0  swissALTI3D 2 m (swisstopo), Switzerland
  1  IGN RGE ALTI 1-5 m (data.geopf.fr), France
  2  AWS Terrain Tiles, about 25-30 m here: the rest (Italy). Reads short steep pitches too gentle.

    pip install rasterio pyproj numpy pillow
    python3 tools/ski_runs.py            # downloads are kept in tools/.cache; delete it to refresh
    python3 tools/ski_runs.py --compare  # how far source 2 is off, on the Swiss runs

After a rebuild bump CACHE and STATIC in sw.js, or phones keep the old runs.
"""
import hashlib, io, json, math, os, re, sys, time, urllib.parse, urllib.request
from collections import Counter, defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(HERE, '.cache')
OVERPASS = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter']
STEP = 10        # metres between heights along a run
MIN_LEN = 80     # shorter pieces are links and stubs
PAD = (0.15, 0.10)   # degrees of lon, lat around each resort's point
DIFF = {'novice': 'n', 'easy': 'e', 'intermediate': 'i', 'advanced': 'a', 'expert': 'x', 'extreme': 'x', 'freeride': 'f'}


def cached(name, get):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        b = get()
        with open(p + '.part', 'wb') as f:
            f.write(b)
        os.replace(p + '.part', p)
    with open(p, 'rb') as f:
        return f.read()


def fetch(url, data=None, tries=5):
    for k in range(tries):
        try:
            rq = urllib.request.Request(url, data=data, headers={'User-Agent': 'ski-run-profiles/1.0'})
            with urllib.request.urlopen(rq, timeout=240) as r:
                return r.read()
        except Exception as e:
            if k == tries - 1:
                raise
            print('  retry', url[:70], e, file=sys.stderr)
            time.sleep(4 * 2 ** k)


def dist(a, b):
    r = math.radians
    h = math.sin(r(b[1] - a[1]) / 2) ** 2 + math.cos(r(a[1])) * math.cos(r(b[1])) * math.sin(r(b[0] - a[0]) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


# ---------- runs ----------
def boxes():
    rs = json.load(open(os.path.join(ROOT, 'data/resorts.json')))['resorts']
    out = [[r['point']['lon'] - PAD[0], r['point']['lat'] - PAD[1], r['point']['lon'] + PAD[0], r['point']['lat'] + PAD[1]] for r in rs]
    merged = True
    while merged:      # join boxes that overlap
        merged = False
        for i in range(len(out)):
            for j in range(i + 1, len(out)):
                a, b = out[i], out[j]
                if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                    out[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    del out[j]
                    merged = True
                    break
            if merged:
                break
    return out


def pieces(size=0.32):
    """The boxes cut small: the public Overpass servers time out on big ones."""
    for w, s, e, n in boxes():
        nx, ny = math.ceil((e - w) / size), math.ceil((n - s) / size)
        for i in range(nx):
            for j in range(ny):
                yield [w + (e - w) * i / nx, s + (n - s) * j / ny, w + (e - w) * (i + 1) / nx, s + (n - s) * (j + 1) / ny]


def osm(box):
    bb = f'{box[1]:.4f},{box[0]:.4f},{box[3]:.4f},{box[2]:.4f}'
    q = f'''[out:json][timeout:200];
way["piste:type"~"downhill"]({bb})->.w;
rel["route"="piste"](bw.w)->.r;
.w out body; .r out body; node(w.w); out skel qt;'''

    def get():
        for k in range(16):      # busy servers answer 504 at once; take turns, slower each time
            try:
                b = fetch(OVERPASS[k % 4 == 3], urllib.parse.urlencode({'data': q}).encode(), 1)
                if b'"remark"' in b and b'error' in b:
                    raise RuntimeError('Overpass: ' + json.loads(b)['remark'])
                return b
            except Exception as e:
                if k == 15:
                    raise
                print('  next server:', e, file=sys.stderr)
                time.sleep(2 + k)
    return json.loads(cached('osm_' + hashlib.md5(q.encode()).hexdigest()[:10] + '.json', get))


def sections():
    """OSM ways as {id, key: (name, ref, difficulty), tags, nodes}, and node positions."""
    ways, nodes, rel = {}, {}, {}
    for b in pieces():
        d = osm(b)
        for e in d['elements']:
            if e['type'] == 'node':
                nodes[e['id']] = (e['lon'], e['lat'])
            elif e['type'] == 'way':
                ways[e['id']] = e
            elif e['type'] == 'relation' and 'downhill' in e['tags'].get('piste:type', 'downhill'):
                for m in e['members']:
                    if m['type'] == 'way':
                        rel.setdefault(m['ref'], e['tags'])
    out = []
    for i, w in ways.items():
        t, n = w['tags'], w['nodes']
        if t.get('area') == 'yes' or (n[0] == n[-1] and t.get('area') != 'no') or t.get('piste:abandoned') == 'yes':
            continue    # an outline of the snow, not a line down it
        if len(n) < 2 or any(k not in nodes for k in n):
            continue
        r = rel.get(i, {})
        name = t.get('piste:name') or t.get('name') or r.get('piste:name') or r.get('name') or ''
        ref = t.get('piste:ref') or t.get('ref') or r.get('piste:ref') or r.get('ref') or ''
        diff = DIFF.get(t.get('piste:difficulty') or r.get('piste:difficulty'), '')
        out.append({'id': i, 'key': (name.strip(), ref.strip(), diff), 'tags': t, 'nodes': n})
    return out, nodes


def orient(secs, nodes):
    """Every section top to bottom. OSM draws pistes downhill; a few are not."""
    coarse, turned = Terrarium(), 0
    for s in secs:
        a, b = coarse.at([nodes[s['nodes'][0]], nodes[s['nodes'][-1]]])
        if b - a > 8:
            s['nodes'] = s['nodes'][::-1]
            turned += 1
    print(f'{turned} of {len(secs)} sections turned downhill')


def join(secs, nodes):
    """Sections of the same run, end to end, become one. Where a run splits, the straighter way carries on."""
    starts = defaultdict(list)
    touch = Counter(n for s in secs for n in (s['nodes'][0], s['nodes'][-1]))
    for s in secs:
        starts[(s['key'], s['nodes'][0])].append(s)

    def bearing(p, q):
        return math.atan2((q[0] - p[0]) * math.cos(math.radians(p[1])), q[1] - p[1])
    pairs = []
    for s in secs:
        end = s['nodes'][-1]
        for t in starts[(s['key'], end)]:
            if t is s or (not any(s['key'][:2]) and touch[end] != 2):   # nameless: only if nothing else meets there
                continue
            d = bearing(nodes[s['nodes'][-2]], nodes[end]) - bearing(nodes[end], nodes[t['nodes'][1]])
            pairs.append((abs((d + math.pi) % (2 * math.pi) - math.pi), s['id'], t['id']))
    nxt, prv = {}, {}
    for _, a, b in sorted(pairs):
        if a in nxt or b in prv:
            continue
        e = b
        while e in nxt:
            e = nxt[e]
        if e == a:
            continue    # would close a ring
        nxt[a], prv[b] = b, a
    by = {s['id']: s for s in secs}
    runs = []
    for s in secs:
        if s['id'] in prv:
            continue
        chain = [s]
        while chain[-1]['id'] in nxt:
            chain.append(by[nxt[chain[-1]['id']]])
        n, spans = [chain[0]['nodes'][0]], []
        for c in chain:
            a = len(n) - 1
            n += c['nodes'][1:]
            if any(c['tags'].get(k, 'no') != 'no' for k in ('tunnel', 'bridge', 'covered')):
                spans.append((a, len(n) - 1))
        runs.append({'id': s['id'], 'key': s['key'], 'tags': [c['tags'] for c in chain], 'line': [nodes[k] for k in n], 'spans': spans})
    return runs


def along(line, step=STEP):
    """Points every ~step metres along the line, ends included, and the exact spacing."""
    d = [0]
    for a, b in zip(line, line[1:]):
        d.append(d[-1] + dist(a, b))
    n = max(1, round(d[-1] / step))
    at = np.linspace(0, d[-1], n + 1)
    return list(zip(np.interp(at, d, [p[0] for p in line]), np.interp(at, d, [p[1] for p in line]))), d[-1]


# ---------- heights: at(points) -> array, NaN where the source has none ----------
class Terrarium:
    Z = 14
    tiles = {}

    def tile(self, x, y):
        if (x, y) not in self.tiles:
            from PIL import Image
            b = cached(f'dem_{self.Z}_{x}_{y}.png', lambda: fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{self.Z}/{x}/{y}.png'))
            a = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(float)
            self.tiles[(x, y)] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return self.tiles[(x, y)]

    def at(self, pts):
        n, out = 2 ** self.Z * 256, []
        for lon, lat in pts:
            r = math.radians(lat)
            u = (lon + 180) / 360 * n - .5
            v = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n - .5
            x, y = math.floor(u), math.floor(v)
            g = lambda i, j: self.tile(i // 256, j // 256)[j % 256, i % 256]
            fx, fy = u - x, v - y
            out.append((g(x, y) * (1 - fx) + g(x + 1, y) * fx) * (1 - fy) + (g(x, y + 1) * (1 - fx) + g(x + 1, y + 1) * fx) * fy)
        return np.array(out)


class Swiss:
    """swissALTI3D: 1 km squares named by their south-west corner in LV95 kilometres."""
    def __init__(self, box):
        from pyproj import Transformer
        self.tf, self.grids, self.href = Transformer.from_crs(4326, 2056, always_xy=True), {}, {}
        url = 'https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items?limit=100&bbox=' + ','.join(f'{v + d:.4f}' for v, d in zip(box, (-.08, -.08, .08, .08)))   # runs reach past the box
        k = 0
        key = hashlib.md5(url.encode()).hexdigest()[:10]
        while url:
            d = json.loads(cached(f'stac_{key}_{k}.json', lambda: fetch(url)))
            for f in d['features']:
                m = re.match(r'swissalti3d_(\d+)_(\d+)-(\d+)$', f['id'])
                tif = next((a['href'] for n, a in f['assets'].items() if re.search(r'_2_2056_\d+\.tif$', n)), None)
                if m and tif:
                    e = (int(m[2]), int(m[3]))
                    self.href[e] = max(self.href.get(e, (0, '')), (int(m[1]), tif))    # newest survey
            url = next((x['href'] for x in d['links'] if x['rel'] == 'next'), None)
            k += 1

    def download(self, lines):
        """The squares these lines cross, a few at a time."""
        from concurrent.futures import ThreadPoolExecutor
        E, N = self.tf.transform([p[0] for l in lines for p in l], [p[1] for l in lines for p in l])
        need = {(int(a // 1000), int(b // 1000)) for a, b in zip(E, N)} & set(self.href)
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(lambda e: cached('alti_%d_%d.tif' % e, lambda: fetch(self.href[e][1])), need))
        print(len(need), 'Swiss height squares')

    def grid(self, e):
        if e not in self.grids:
            if e not in self.href:
                self.grids[e] = None
            else:
                import rasterio
                b = cached('alti_%d_%d.tif' % e, lambda: fetch(self.href[e][1]))
                with rasterio.MemoryFile(b) as m, m.open() as f:
                    a = f.read(1).astype(float)
                    a[a < -100] = np.nan
                    self.grids[e] = (a, f.transform)
        return self.grids[e]

    def at(self, pts):
        out = []
        for E, N in zip(*self.tf.transform([p[0] for p in pts], [p[1] for p in pts])):
            g = self.grid((int(E // 1000), int(N // 1000)))
            if g is None:
                return None
            a, t = g
            u = min(max((E - t.c) / t.a - .5, 0), a.shape[1] - 1.001)
            v = min(max((N - t.f) / t.e - .5, 0), a.shape[0] - 1.001)
            x, y = int(u), int(v)
            fx, fy = u - x, v - y
            out.append((a[y, x] * (1 - fx) + a[y, x + 1] * fx) * (1 - fy) + (a[y + 1, x] * (1 - fx) + a[y + 1, x + 1] * fx) * fy)
        out = np.array(out)
        return None if np.isnan(out).any() else out


class French:
    URL = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json'

    def many(self, lists):
        """Heights for several runs at once, 1,000 points a request."""
        flat = [p for l in lists for p in l]
        z = []
        for i in range(0, len(flat), 1000):
            c = flat[i:i + 1000]
            body = json.dumps({'lon': '|'.join(f'{p[0]:.6f}' for p in c), 'lat': '|'.join(f'{p[1]:.6f}' for p in c),
                               'resource': 'ign_rge_alti_wld', 'delimiter': '|', 'indent': 'false', 'measures': 'false', 'zonly': 'true'}).encode()

            def get():
                rq = urllib.request.Request(self.URL, data=body, headers={'Content-Type': 'application/json', 'User-Agent': 'ski-run-profiles/1.0'})
                for k in range(5):
                    try:
                        with urllib.request.urlopen(rq, timeout=120) as r:
                            b = r.read()
                        if len(json.loads(b)['elevations']) != len(c):
                            raise RuntimeError('short answer')
                        time.sleep(.3)
                        return b
                    except Exception as e:
                        if k == 4:
                            raise
                        print('  retry IGN', e, file=sys.stderr)
                        time.sleep(3 * 2 ** k)
            z += json.loads(cached('ign_' + hashlib.md5(body).hexdigest()[:12] + '.json', get))['elevations']
        out, i = [], 0
        for l in lists:
            a = np.array(z[i:i + len(l)], float)
            i += len(l)
            out.append(None if (a < -100).any() else a)
        return out


# ---------- writing ----------
def level_spans(r):
    """In a tunnel or on a bridge the ground's height isn't the run's: a straight line between its ends."""
    d = [0]
    for a, b in zip(r['line'], r['line'][1:]):
        d.append(d[-1] + dist(a, b))
    x = np.linspace(0, d[-1], len(r['z']))
    for a, b in r['spans']:
        i, j = np.searchsorted(x, d[a], 'right') - 1, min(np.searchsorted(x, d[b]), len(x) - 1)
        r['z'][i:j + 1] = np.linspace(r['z'][i], r['z'][j], j - i + 1)


def polyline(line):
    out, la, lo = '', 0, 0
    for lon, lat in line:
        for v, p in ((round(lat * 1e5), la), (round(lon * 1e5), lo)):
            n = v - p
            n = ~(n << 1) if n < 0 else n << 1
            while n >= 0x20:
                out += chr((0x20 | (n & 0x1f)) + 63)
                n >>= 5
            out += chr(n + 63)
        la, lo = round(lat * 1e5), round(lon * 1e5)
    return out


def steepest(z, step, win=50):
    k = max(1, round(win / step))
    return max((abs(z[i] - z[i + k]) / (k * step) for i in range(len(z) - k)), default=abs(z[0] - z[-1]) / (step * (len(z) - 1)))


def main():
    secs, nodes = sections()
    orient(secs, nodes)
    runs = [r for r in join(secs, nodes)]
    for r in runs:
        r['pts'], r['len'] = along(r['line'])
    runs = [r for r in runs if r['len'] >= MIN_LEN]
    print(f'{len(secs)} sections, {len(runs)} runs')

    coarse = Terrarium()
    swiss = []
    for b in boxes():
        s = Swiss(b)
        if s.href:
            s.download([r['pts'] for r in runs if b[0] - .1 <= r['line'][0][0] <= b[2] + .1 and b[1] - .1 <= r['line'][0][1] <= b[3] + .1])
            swiss.append((b, s))
    for r in runs:
        r['z'] = None
        for b, s in swiss:
            if b[0] - .1 <= r['line'][0][0] <= b[2] + .1 and b[1] - .1 <= r['line'][0][1] <= b[3] + .1:
                r['z'] = s.at(r['pts'])
                if r['z'] is not None:
                    r['src'] = 0
                    break
    if '--compare' in sys.argv:
        d = []
        for r in runs:
            if r['z'] is not None:
                st = r['len'] / (len(r['pts']) - 1)
                d.append((steepest(r['z'], st), steepest(coarse.at(r['pts']), st)))
        f, c = np.degrees(np.arctan(np.array(d))).T
        print(f'{len(f)} Swiss runs, steepest 50 m: 2 m data median {np.median(f):.1f}°, coarse {np.median(c):.1f}°; '
              f'coarse minus fine: median {np.median(c - f):+.1f}°, middle 80% {np.percentile(c - f, 10):+.1f} to {np.percentile(c - f, 90):+.1f}°')
        return
    left = [r for r in runs if r['z'] is None]
    for r, z in zip(left, French().many([r['pts'] for r in left])):
        r['z'], r['src'] = (z, 1) if z is not None else (coarse.at(r['pts']), 2)

    out = []
    for r in runs:
        level_spans(r)
        z = r['z']
        if z[-1] - z[0] > 3:      # the exact heights say it runs the other way
            z, r['line'] = z[::-1], r['line'][::-1]
        dm = [round(v * 10) for v in z]
        name, ref, diff = r['key']
        o = {'i': r['id'], 'd': diff, 'h': r['src'], 'l': round(r['len'], 1), 'g': polyline(r['line']),
             'z': [dm[0]] + [b - a for a, b in zip(dm, dm[1:])]}
        if name:
            o['n'] = name
        if ref and ref != name:
            o['r'] = ref
        tags = r['tags']
        if all(t.get('piste:lit', t.get('lit')) == 'yes' for t in tags):
            o['lit'] = 1
        if all(t.get('piste:grooming') in ('backcountry', 'mogul', 'no') for t in tags):
            o['raw'] = 1       # not groomed
        out.append(o)
    out.sort(key=lambda o: o['i'])
    path = os.path.join(ROOT, 'data/runs.json')
    with open(path, 'w') as f:
        json.dump({'what': 'Downhill runs. Lines © OpenStreetMap contributors (ODbL). z: heights every l/(n-1) m along the run, '
                   'first in dm, then differences. h: 0 swissALTI3D 2 m (swisstopo), 1 RGE ALTI (IGN), 2 AWS Terrain Tiles.',
                   'built': time.strftime('%Y-%m-%d'), 'runs': out}, f, ensure_ascii=False, separators=(',', ':'))
    print(os.path.getsize(path) // 1024, 'KB', Counter(o['h'] for o in out), Counter(o['d'] for o in out), sum('n' in o for o in out), 'named')


if __name__ == '__main__':
    main()
