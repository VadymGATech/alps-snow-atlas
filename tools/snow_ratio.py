#!/usr/bin/env python3
"""Measured snow-to-water ratio for the Alps, by the air temperature while it falls (resorts.json "snow_ratio").

The original Wasatch app replaced the Kuchera formula with a ratio measured at Alta, because Kuchera
read far too deep; it does here too (cold storms of 19-25 Dec 2026 came out 1.6 times too deep at the
SLF study plots). This is the same idea for the Alps. One smooth curve gives cm of snow per 10 mm of
water and counts rain as no snow, so it covers both the rain/snow split and the density. From:

  1. Shape: Alta's measured curve (ALTA below, 273 days 2022-2026, from the original's tools/snow_ratio.py).
  2. Level: Swiss new snow averages 98 kg/m3, 10.2:1, over 4,182 new-snow days at 41 stations in six
     winters (Magnusson and Jonas 2025). Alta's curve gives 11.6:1 at -4 C, taken here as the usual
     Swiss storm temperature (an assumption), so it's scaled by 10.2 / 11.6.
  3. This winter's own weighings: SLF observers melt the new snow (HNW_1D) under each day's depth
     (HN_1D). Each day of 10 cm or more moves the curve near its temperature; the curve above counts
     as PRIOR_DAYS such days, so it follows the stations as the winter goes on. Above 0.5 C only the
     curve's shape is used: days are weighed only when enough snow lay, which would hide the rain.

The storm temperature is the models' day-ahead forecast at the plot, weighted by their precipitation:
the same temperature the app reads the curve with. The SLF API serves the last 7 days, so each run
adds them to data/calibration/snow_density.json.

Usage: python3 tools/snow_ratio.py [--refit]   (from the repo root; --refit uses the saved days only),
then tools/calibrate_alps.py --refit, whose factors are on this curve's scale.
"""
import json, math, os, sys, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

from calibrate_alps import MODELS, PREV, ROOT, SLF, get

# [C, cm of snow per 10 mm of water]
ALTA = [[-9.1, 15.44], [-6.3, 14.57], [-5.4, 12.97], [-4.1, 11.63], [-2.4, 10.31], [-1.0, 8.83], [0.3, 7.76], [1.5, 3.31], [4.9, 0.25]]
SWISS_LEVEL = 10.2 / 11.6
PRIOR_DAYS = 30
NEAR_C = 1.5            # how far (standard deviation) a day's weighing counts along the curve
MIN_CM = 10             # under this a depth rounded to 1 cm is too coarse
SANE = (3, 25)          # outside this a reading is a typing or gauge error, or several days' water
HIST = os.path.join(ROOT, 'data', 'calibration', 'snow_density.json')


def fetch(days):
    """Add the last 7 days' weighings to days: {'<plot>/<date>': [storm C, cm, mm]}"""
    plots = {s['code']: s for s in get(SLF + '/study-plot/stations')}
    found = {}
    def read(code):
        try:
            return code, get(f'{SLF}/study-plot/station/{code}/measurements?period_in_days=7', tries=2)
        except Exception as e:   # plots not reporting answer 404
            print(f'  {code}: {e}', file=sys.stderr)
            return code, []
    with ThreadPoolExecutor(6) as ex:
        for code, obs in ex.map(read, plots):
            for o in obs:
                if (o.get('HN_1D') or 0) >= MIN_CM and o.get('HNW_1D'):
                    found.setdefault(code, []).append(o)
    codes = sorted(found)
    for i in range(0, len(codes), 8):
        part = [plots[c] for c in codes[i:i + 8]]
        q = {k: ','.join(str(s[f]) for s in part) for k, f in (('latitude', 'lat'), ('longitude', 'lon'), ('elevation', 'elevation'))}
        q |= {'models': ','.join(MODELS), 'past_days': 8, 'forecast_days': 1, 'timezone': 'GMT',
              'hourly': 'precipitation_previous_day1,temperature_2m_previous_day1'}
        res = get(PREV + '?' + urllib.parse.urlencode(q, safe=','))
        for s, r in zip(part, res if isinstance(res, list) else [res]):
            h = r['hourly']
            at = {t: j for j, t in enumerate(h['time'])}
            for o in found[s['code']]:
                end = datetime.fromisoformat(o['measure_date'][:13] + ':00')
                idx = [at.get((end - timedelta(hours=k)).strftime('%Y-%m-%dT%H:00')) for k in range(24)]
                num = den = 0.0
                for m in MODELS:
                    p, t = h.get(f'precipitation_previous_day1_{m}'), h.get(f'temperature_2m_previous_day1_{m}')
                    for j in idx:
                        if j is not None and p and t and p[j] and t[j] is not None:
                            num += p[j] * t[j]; den += p[j]
                if den > 0.5:
                    days[f"{s['code']}/{o['measure_date'][:10]}"] = [round(num / den, 2), o['HN_1D'], o['HNW_1D']]
        time.sleep(1)


def curve(days):
    days = [d for d in days if SANE[0] <= 10 * d[1] / d[2] <= SANE[1]]
    out, scale = [], 1
    for c, alta in ALTA:
        prior = alta * SWISS_LEVEL
        if c <= 0.5:
            k = [math.exp(-((d[0] - c) / NEAR_C) ** 2 / 2) for d in days]
            mm = sum(a * d[2] for a, d in zip(k, days))
            seen = 10 * sum(a * d[1] for a, d in zip(k, days)) / mm if mm else prior
            r = (PRIOR_DAYS * prior + sum(k) * seen) / (PRIOR_DAYS + sum(k))
            scale = r / prior
        else:
            r = prior * scale
        out.append([c, r])
    for i in range(len(out) - 2, -1, -1):   # colder snow is never denser
        out[i][1] = max(out[i][1], out[i + 1][1])
    return out, len(days)


def main():
    days = json.load(open(HIST)) if os.path.exists(HIST) else {}
    if '--refit' not in sys.argv[1:]:
        fetch(days)
        json.dump(dict(sorted(days.items())), open(HIST, 'w'), indent=0)
    knots, n = curve(list(days.values()))
    path = os.path.join(ROOT, 'data', 'resorts.json')
    doc = json.load(open(path))
    doc['snow_ratio'] = {
        'what': 'Snow per unit of water by air temperature while it falls, measured in the Alps; counts rain as no snow (tools/snow_ratio.py)',
        'knots': [[round(c * 1.8 + 32, 1), round(r, 2)] for c, r in knots],   # °F, as the app works in
        'days': n, 'updated': max(k.split('/')[1] for k in days) if days else None,
    }
    open(path, 'w').write(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')
    print(f'{n} weighed days')
    for c, r in knots:
        print(f'{c:6.1f} C  {r:5.1f}:1')


if __name__ == '__main__':
    main()
