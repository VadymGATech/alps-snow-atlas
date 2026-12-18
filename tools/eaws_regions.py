# Build data/eaws_alps.geojson: Alps EAWS micro-regions (CC0), simplified, with English names
import json, sys, glob, os
src, out = sys.argv[1], sys.argv[2]
names = json.load(open(f'{src}/micro-regions_names/en.json'))
files = ['AT-02','AT-03','AT-04','AT-05','AT-06','AT-07','AT-08','CH','DE-BY','FR','IT-21','IT-23','IT-25','IT-32-BZ','IT-32-TN','IT-34','IT-36','IT-57','SI']
def dp(pts, tol):
    if len(pts) < 4: return pts
    a, b = pts[0], pts[-1]; dmax, idx = 0, 0
    ax, ay, bx, by = *a, *b
    L = ((bx-ax)**2 + (by-ay)**2) ** .5 or 1e-12
    for i in range(1, len(pts)-1):
        px, py = pts[i]
        d = abs((by-ay)*px - (bx-ax)*py + bx*ay - by*ax) / L
        if d > dmax: dmax, idx = d, i
    if dmax > tol: return dp(pts[:idx+1], tol)[:-1] + dp(pts[idx:], tol)
    return [a, b]
def ring(r):
    r = [q[:2] for q in r]; h = len(r) // 2
    return dp(r[:h + 1], 0.0015)[:-1] + dp(r[h:], 0.0015)
feats = []
for f in files:
    d = json.load(open(f'{src}/micro-regions/{f}_micro-regions.geojson.json'))
    for ft in d['features']:
        p = ft['properties']
        if p.get('end_date'): continue
        if f == 'FR' and not any(p['id'].startswith(f'FR-{k:02d}') for k in range(1, 24)): continue
        g = ft['geometry']; polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        np_ = []
        for poly in polys:
            rings = [[[round(x, 4), round(y, 4)] for x, y in ring(r)] for r in poly]
            rings = [r for r in rings if len(r) >= 4]
            if rings: np_.append(rings)
        if not np_: continue
        feats.append({'type': 'Feature', 'properties': {'id': p['id'], 'name': names.get(p['id'], p['id'])}, 'geometry': {'type': 'MultiPolygon', 'coordinates': np_}})
json.dump({'type': 'FeatureCollection', 'source': 'EAWS micro-regions (gitlab.com/eaws/eaws-regions, CC0), simplified; names from its en.json', 'features': feats}, open(out, 'w'), separators=(',', ':'))
print(len(feats), os.path.getsize(out))
