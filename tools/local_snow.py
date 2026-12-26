#!/usr/bin/env python3
"""Each resort's own snowfall correction, worked out from the stations around it.

Some places get more or less snow than the models say, winter after winter: a valley that catches
storms, a village in the lee. At a station that is steady enough to correct (last winter's first
half predicts its second), but it is shared only with places close by. So instead of borrowing the
nearest station's number, every resort gets the best estimate from all of them (kriging): stations
count by how near they are, how close in height, and how much snow they have seen, and with nothing
near the correction goes to 1, the models as they are.

How far a correction carries, how strong it is and how much is storm luck are fitted to the stations
themselves each time (maximum likelihood); no resort has a number typed in. A storm the models misplaced
is off at every station it crossed, so neighbours that only saw the same few storms count as little more
than one.

Stations: MeteoSwiss manual snow stations (a replay of winter 2025-26 plus this winter) and SLF study
plots (their API keeps 7 days, so days are saved on each run). The app's model average, 1-3 days
ahead, is compared with the 24-hour new snow. Everything is kept in data/calibration/local_snow.json
as water by temperature, so it stays right if the snow-to-water curve is fitted again.

Run by tools/calibrate_alps.py. `python3 tools/local_snow.py` tests it instead: each station is
predicted from the others, and each station's later winter from its earlier one.
"""
import json, math, os, sys, time, urllib.parse
from datetime import date, datetime, timedelta

import numpy as np
from scipy.optimize import minimize

from calibrate_alps import MODELS, PREV, ROOT, SLF, get, km
from snow_ratio import CACHE, KNOTS, LEADS, MIN_M, REPLAY, REPLAY_AT, WINDY, daily, network, replay, rows, water_at_knots

STORE = os.path.join(ROOT, 'data', 'calibration', 'local_snow.json')
NEAR_KM = 30     # MeteoSwiss stations this close to a resort are followed (REPLAY_AT are too)
SEEN_CM = 5      # added to both totals, so a station that has seen little can't show a wild ratio
# Fitted values start here and are held loosely (a factor of e either way) around it:
# strength (variance), reach in km, reach in height (km), storm luck, what is the station's own, how far
# a storm's error reaches (km)
START = np.log([.08, 10, 1, 2, .03, 30])


def recent(sites, since, until):
    """{site: {hour: water at each knot, mean of the models and leads}} for a few weeks, 12 sites a request"""
    out = {}
    names = list(sites)
    for n in range(0, len(names), 12):
        some = names[n:n + 12]
        total = {s: 0 for s in some}
        for L in LEADS:
            var = (f'precipitation_previous_day{L}', f'temperature_2m_previous_day{L}')
            q = {k: ','.join(str(sites[s][i]) for s in some) for k, i in (('elevation', 0), ('latitude', 1), ('longitude', 2))}
            q |= {'start_date': since, 'end_date': until, 'timezone': 'GMT', 'models': ','.join(MODELS), 'hourly': ','.join(var)}
            got = get(PREV + '?' + urllib.parse.urlencode(q, safe=','))
            for s, x in zip(some, got if isinstance(got, list) else [got]):
                h = x['hourly']
                p, t = (np.array([[np.nan if v is None else v for v in h.get(f'{name}_{m}') or [None] * len(h['time'])]
                                  for m in MODELS], float) for name in var)
                total[s] = total[s] + water_at_knots(p, t)   # model x hour x knot, NaN where a model has nothing
                out[s] = h['time']
            time.sleep(1)
        out |= {s: (out[s], total[s] / len(LEADS)) for s in some}
    return out


def day_water(series, end):
    """The models' mean water at each knot over the 24 hours up to `end` (each hour's sum is for the hour before it)"""
    times, w = series
    try:
        i = times.index(end.strftime('%Y-%m-%dT%H:00'))
    except ValueError:
        return None
    if i < 23:
        return None
    d = w[:, i - 23:i + 1].sum(1)
    d = d[~np.isnan(d).any(1)]
    return d.mean(0) if len(d) else None


def update(resorts):
    """Add the days measured since the last run to the store"""
    doc = json.load(open(STORE)) if os.path.exists(STORE) else {'stations': {}}
    st = doc['stations']

    names = {}

    def save(key, at, day, cm, water):
        s = st.setdefault(key, {'name': names[key], 'at': [round(v, 4) for v in at], 'days': {}})
        if cm >= .5 or water.sum() >= .05:   # dry days say nothing
            s['days'][str(day)] = [cm, *(round(float(v), 3) for v in water)]

    today = date.today()
    os.makedirs(CACHE, exist_ok=True)
    man, has = network('nime')
    names |= {'M:' + r['station_abbr']: r['station_name'] for r in rows(os.path.join(CACHE, 'nime_stations.csv'))}
    follow = [s for s, (m, la, lo) in man.items() if 'hns000d0' in has.get(s, ()) and m >= MIN_M and s not in WINDY and
              (s in REPLAY_AT or min(km((r['point']['lon'], r['point']['lat']), (lo, la)) for r in resorts) <= NEAR_KM)]
    first = [s for s in follow if not any(d <= REPLAY[1] for d in st.get('M:' + s, {'days': ()})['days'])]
    if first:
        print('replaying last winter at', *first, file=sys.stderr)
        water, snow, keys = replay(man, first)
        by = {}
        for k, w, cm in zip(keys, water, snow):
            by.setdefault(k, (cm, []))[1].append(w)
        for (s, d), (cm, w) in by.items():
            save('M:' + s, man[s], d + timedelta(days=1), cm, np.mean(w, 0))

    # this winter: from the last day saved, or 15 November
    winter = f'{today.year - (today.month < 9)}-11-15'
    seen = [d for k, s in st.items() if k[0] == 'M' for d in s['days'] if d > winter]
    since = str(date.fromisoformat(max(seen)) - timedelta(days=4)) if seen else winter
    for s in follow:
        f = os.path.join(CACHE, f'ogd-nime_{s.lower()}_d_recent.csv')
        if os.path.exists(f) and date.fromtimestamp(os.path.getmtime(f)) < today:
            os.remove(f)
    got = recent({s: man[s] for s in follow}, since, str(today))
    for s in follow:
        for d, (cm, _) in daily(s).items():
            if cm is not None and str(d) >= since:
                w = day_water(got[s], datetime(d.year, d.month, d.day, 6) + timedelta(days=1))
                if w is not None:
                    save('M:' + s, man[s], d + timedelta(days=1), cm, w)

    plots, obs = {}, {}
    for p in get(SLF + '/study-plot/stations'):
        try:
            read = get(f"{SLF}/study-plot/station/{p['code']}/measurements?period_in_days=7", tries=1)
        except Exception as e:
            print('  no data from plot', p['code'], e, file=sys.stderr)
            continue
        obs[p['code']] = [(datetime.fromisoformat(o['measure_date'][:16]).replace(minute=0), o['HN_1D']) for o in read if o.get('HN_1D') is not None]
        names['S:' + p['code']] = p['label']
        plots[p['code']] = (p['elevation'], p['lat'], p['lon'])
    got = recent(plots, str(today - timedelta(days=8)), str(today))
    for c, days in obs.items():
        for end, cm in days:
            w = day_water(got[c], end)
            if w is not None:
                save('S:' + c, plots[c], end.date(), cm, w)

    doc = {'what': 'New snow measured (cm) and the forecast water for it (mm / 10) at each temperature of `knots_c`, by day (tools/local_snow.py)',
           'knots_c': KNOTS.tolist(), 'stations': {k: s for k, s in sorted(st.items()) if s['days']}}
    json.dump(doc, open(STORE, 'w'), separators=(',', ':'), ensure_ascii=False)


class Local:
    """The correction anywhere, from {station: (m, lat, lon)} and {station: {day: (measured cm, forecast cm)}}"""

    def __init__(self, at, days):
        self.names = [s for s in days if sum(o + f for o, f in days[s].values()) >= 2 * SEEN_CM]
        self.at = np.array([at[s] for s in self.names], float)
        tot = np.array([np.sum(list(days[s].values()), 0) for s in self.names]) + SEEN_CM
        self.y = np.log(tot[:, 0] / tot[:, 1])
        # storm luck: a day's error grows with its forecast (variance), and is shared on days both stations saw
        every = {d: i for i, d in enumerate(sorted({d for s in self.names for d in days[s]}))}
        root = np.zeros((len(self.names), len(every)))
        for i, s in enumerate(self.names):
            for d, (_, f) in days[s].items():
                root[i, every[d]] = math.sqrt(f)
        self.luck = root @ root.T / np.outer(tot[:, 1], tot[:, 1])
        self.luck[np.diag_indices(len(self.y))] = 1 / tot[:, 1]
        self.apart = self._apart(self.at, self.at)
        self.fit = minimize(self._miss, START, method='Nelder-Mead', options={'maxiter': 2000}).x
        self._solve(np.arange(len(self.y)))

    @staticmethod
    def _apart(a, b):
        """Distance and height difference, km"""
        return (np.hypot((a[:, None, 1] - b[None, :, 1]) * 111.2, (a[:, None, 2] - b[None, :, 2]) * 76.5),
                np.abs(a[:, None, 0] - b[None, :, 0]) / 1000)

    @staticmethod
    def _shared(apart, fit):
        return np.exp(fit[0] - apart[0] / np.exp(fit[1]) - apart[1] / np.exp(fit[2]))

    def _all(self, fit):
        return (self._shared(self.apart, fit) + self.luck * np.exp(fit[3] - self.apart[0] / np.exp(fit[5])) +
                np.exp(fit[4]) * np.eye(len(self.y)))

    def _miss(self, fit):
        c = np.linalg.cholesky(self._all(fit))
        a = np.linalg.solve(c, self.y)
        return a @ a / 2 + np.log(np.diag(c)).sum() + ((fit - START)[[1, 2, 4, 5]] ** 2).sum() / 2

    def _solve(self, use):
        self.use, self.inv = use, np.linalg.inv(self._all(self.fit)[np.ix_(use, use)])

    def factor(self, m, lat, lon):
        """(factor, [(station, share of the say)])"""
        w = self._shared(self._apart(np.array([[m, lat, lon]], float), self.at[self.use]), self.fit)[0] @ self.inv
        order = np.argsort(-w)
        return math.exp(w @ self.y[self.use]), [(self.names[self.use[i]], float(w[i])) for i in order]


def load():
    """{station: (m, lat, lon)}, {station: {day: (measured cm, forecast cm)}}, {station: name}"""
    doc = json.load(open(STORE))
    kn = json.load(open(os.path.join(ROOT, 'data', 'resorts.json')))['snow_ratio']['knots']
    curve = np.interp(np.array(doc['knots_c']) * 1.8 + 32, *zip(*kn))
    st = doc['stations']
    return ({k: s['at'] for k, s in st.items()},
            {k: {d: (v[0], float(np.dot(v[1:], curve))) for d, v in s['days'].items()} for k, s in st.items()},
            {k: s['name'] for k, s in st.items()})


def test():
    at, days, _ = load()
    loc = Local(at, days)
    e = np.exp(loc.fit)
    print(f'{len(loc.names)} stations. Local differences ±{math.sqrt(e[0]):.0%}, carrying {e[1]:.0f} km and {e[2] * 1000:.0f} m of height; '
          f'a station\'s own ±{math.sqrt(e[4]):.0%}; a storm\'s error reaches {e[5]:.0f} km')

    def score(label, pairs):
        a, b, n = np.sum([(abs(o - f), abs(o - f * k), 1) for o, f, k in pairs if o >= 1 or f >= 1], 0)
        print(f'{label:52s} daily miss {a / n:.2f} -> {b / n:.2f} cm ({b / a - 1:+.1%}, {n:.0f} days)')

    out, near = {}, {}
    everyone = np.arange(len(loc.names))
    for i, s in enumerate(loc.names):
        near[s] = np.delete(loc.apart[0][i], i).min()
        loc._solve(np.delete(everyone, i))
        out[s] = loc.factor(*loc.at[i])[0]
    for label, ok in (('station within 8 km', lambda s: near[s] <= 8), ('none within 8 km', lambda s: near[s] > 8)):
        score('from the other stations, ' + label, [(*v, out[s]) for s in loc.names if ok(s) for v in days[s].values()])
    err = [(abs(y), abs(y - math.log(out[s]))) for s, y in zip(loc.names, loc.y)]
    print(f'{"from the other stations, season total off by":52s} {np.mean(err, 0)[0]:.1%} -> {np.mean(err, 0)[1]:.1%}')

    ms = [s for s in days if s[0] == 'M']
    # by what was forecast: picking days by what fell makes any imperfect forecast look low on big days
    o, f = np.array([v for s in ms for v in days[s].values()]).T
    for lo, hi in ((1, 5), (5, 10), (10, 15), (15, 999)):
        k = (f >= lo) & (f < hi)
        print(f'{k.sum():5d} days forecast at {lo}{"+" if hi > 99 else f"-{hi}"} cm: measured/forecast {o[k].sum() / f[k].sum():.2f}')
    for label, cut in (("last winter's second half, from its first", '2026-01-25'), ('this winter, from last winter', '2026-09-01')):
        old = Local(at, {s: v for s in ms if (v := {d: x for d, x in days[s].items() if d < cut})})
        # at a station itself its own steady part counts too
        pairs = []
        for i, s in enumerate(old.names):
            w = old._shared(old.apart, old.fit)[i]
            w[i] += math.exp(old.fit[4])
            k = math.exp(w @ old.inv @ old.y)
            pairs += [(*x, k) for d, x in days[s].items() if d >= cut]
        score('at the stations, ' + label, pairs)


if __name__ == '__main__':
    test()
