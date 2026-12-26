#!/usr/bin/env python3
"""Measured snow-to-water ratio for the Alps, by the air temperature while it falls (resorts.json "snow_ratio").

The original Wasatch app replaced the Kuchera formula with a ratio measured at Alta, because Kuchera
read too deep; it does here too (28-30% over a whole winter). One curve gives cm of new snow per
10 mm of water and counts rain as no snow, so it covers both the rain/snow split and the density.
Two steps, both on MeteoSwiss open data (CC BY 4.0):

  1. Shape, from every winter since 2010 at 54 stations: daily new snow and gauge water of the manual
     stations (hns000d0, rre150d0, 06-06 UTC), by the nearest automatic station's hourly temperature
     while it fell. Windy summits (WINDY) are left out: their gauges and boards measure drifting.
     Gauges catch less snow than falls, so this curve's level is too high by itself.
  2. Level and fine shape, from replaying a whole winter (REPLAY): what the app's models forecast 1-3
     days ahead at 20 stations against the new snow measured there. The curve is fitted to that and
     pulled towards step 1's shape (PULL, chosen by holding out 10-day blocks and whole stations),
     never rises with temperature, and is scaled so the winter's total is neither high nor low.

Usage: python3 tools/snow_ratio.py   (from the repo root; needs numpy and scipy). The first run takes
about 20 minutes: Open-Meteo's archive of past forecasts is slow. Downloads are kept in tools/.cache/.
Then run tools/calibrate_alps.py --refit, whose factors are on this curve's scale.
"""
import csv, io, json, math, os, subprocess, sys, time, urllib.parse
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import date, datetime, timedelta

import numpy as np
from scipy.optimize import nnls

from calibrate_alps import MODELS, PREV, ROOT

MS = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-'
CACHE = os.path.join(ROOT, 'tools', '.cache', 'snow_ratio')
FIRST_YEAR = 2010
WINDY = {'SAE', 'WFJ', 'GSB', 'GRH', 'CHM'}
MAX_KM, MAX_DZ, MIN_M = 12, 350, 900
REPLAY = ('2025-11-15', '2026-04-15')
REPLAY_AT = ['FIO', 'BSP', 'GRY', 'ABO', 'MVE', 'ANT', 'DIB', 'GRC', 'UNS', 'GSG', 'HER', 'SDO', 'ZER', 'SBE', 'DAV',
             'KAS', 'ARO', 'HOY', 'GRI', 'LEU']
LEADS = (1, 2, 3)
KNOTS = np.array([-10, -7, -5, -3.5, -2, -1, 0, .5, 1, 1.5, 2, 3])   # C; flat beyond the ends
PULL = 1


def download(url, name):
    path = os.path.join(CACHE, name)
    for _ in range(5):
        if os.path.exists(path) and os.path.getsize(path) > 200:
            return path
        ok = subprocess.run(['curl', '-sf', '-m', '150', '-o', path + '.part', url]).returncode == 0
        if ok:
            os.replace(path + '.part', path)
        else:
            time.sleep(10)
    return None


def rows(path):
    return csv.DictReader(io.StringIO(open(path, 'rb').read().decode('cp1252')), delimiter=';')


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def network(net):
    """{station: (m, lat, lon)} and {station: parameters still measured}"""
    st = {r['station_abbr']: tuple(float(r[k]) for k in ('station_height_masl', 'station_coordinates_wgs84_lat', 'station_coordinates_wgs84_lon'))
          for r in rows(download(f'{MS}{net}/ogd-{net}_meta_stations.csv', f'{net}_stations.csv'))}
    has = {}
    for r in rows(download(f'{MS}{net}/ogd-{net}_meta_datainventory.csv', f'{net}_datainventory.csv')):
        if not r['data_till'].strip():
            has.setdefault(r['station_abbr'], set()).add(r['parameter_shortname'])
    return st, has


def daily(s):
    """{date: (new snow cm, gauge mm)} for the 24 h from 06 UTC that day"""
    out = {}
    for part in ('historical', 'recent'):
        f = download(f'{MS}nime/{s.lower()}/ogd-nime_{s.lower()}_d_{part}.csv', f'ogd-nime_{s.lower()}_d_{part}.csv')
        for r in rows(f) if f else ():
            d = datetime.strptime(r['reference_timestamp'][:10], '%d.%m.%Y').date()
            if d.year >= FIRST_YEAR:
                out[d] = (num(r['hns000d0']), num(r['rre150d0']))
    return out


def hourly(s):
    """{UTC hour: (C, mm)} of the wet hours, October to May"""
    out = {}
    for part in ('historical_2010-2019', 'historical_2020-2029', 'recent'):
        f = download(f'{MS}smn/{s.lower()}/ogd-smn_{s.lower()}_h_{part}.csv', f'ogd-smn_{s.lower()}_h_{part}.csv')
        if not f:
            continue
        with open(f, encoding='cp1252') as fh:
            head = fh.readline().strip().split(';')
            i, j = head.index('tre200h0'), head.index('rre150h0')
            for line in fh:
                c = line.rstrip('\n').split(';')
                if c[1][3:5] in ('06', '07', '08', '09'):
                    continue
                t, p = num(c[i]), num(c[j])
                if t is not None and p:
                    out[c[1]] = (t, p)
    return out


def gauge_curve():
    """Step 1: new snow per 10 mm of gauge water at each knot, all winters"""
    man, mh = network('nime')
    aut, ah = network('smn')
    near = {}
    for s, (m, la, lo) in man.items():
        if m < MIN_M or s in WINDY or not {'hns000d0', 'rre150d0'} <= mh.get(s, set()):
            continue
        c = [(math.hypot((la - a[1]) * 111.2, (lo - a[2]) * 111.2 * math.cos(math.radians(46.5))), t) for t, a in aut.items()
             if {'tre200h0', 'rre150h0'} <= ah.get(t, set()) and abs(m - a[0]) <= MAX_DZ]
        if c and min(c)[0] <= MAX_KM:
            near[s] = min(c)[1]
    used = sorted(set(near.values()))
    with ProcessPoolExecutor() as ex:
        hours = dict(zip(used, ex.map(hourly, used)))
    days = []
    for s, t in near.items():
        lapse = (aut[t][0] - man[s][0]) * 0.0065
        for d, (cm, mm) in daily(s).items():
            if cm is None or mm is None or mm < 5:
                continue
            start = datetime(d.year, d.month, d.day, 6)
            wet = [hours[t][k] for q in range(24) if (k := (start + timedelta(hours=q)).strftime('%d.%m.%Y %H:%M')) in hours[t]]
            fell = sum(p for _, p in wet)
            if fell >= max(1.5, 0.3 * mm):
                days.append((sum(c * p for c, p in wet) / fell + lapse, cm, mm))
    t, cm, mm = np.array(days).T
    curve = []
    for k in KNOTS:
        k = max(k, -9)   # hardly any sheltered station has colder storms
        near_k = np.exp(-((t - k) / max(.35, abs(k) * .1)) ** 2 / 2)
        curve.append(10 * (near_k * cm).sum() / (near_k * mm).sum())
    print(f'{len(days)} days of 5 mm or more at {len(near)} stations since {FIRST_YEAR}')
    return np.minimum.accumulate(curve), len(days), man


def water_at_knots(p, t):
    """Each hour's water (mm / 10) shared between the two knots around its temperature"""
    tt = np.clip(t, KNOTS[0], KNOTS[-1])
    return np.stack([np.where(np.isnan(tt), np.nan, np.interp(tt, KNOTS, e)) for e in np.eye(len(KNOTS))], -1) * p[..., None] / 10


def replay(man, stations=REPLAY_AT):
    """Step 2's data: per station-day and lead, the models' mean water (mm / 10) at each knot, the snow measured, and (station, date)"""
    names = [f'{v}_previous_day{L}' for L in LEADS for v in ('precipitation', 'temperature_2m')]

    def fetch(a):
        s, m = a
        q = {'latitude': man[s][1], 'longitude': man[s][2], 'elevation': man[s][0], 'start_date': REPLAY[0], 'end_date': REPLAY[1],
             'timezone': 'GMT', 'models': m, 'hourly': ','.join(names)}
        return download(PREV + '?' + urllib.parse.urlencode(q, safe=','), f'{s}_{REPLAY[0][:4]}_{m}.json')

    with ThreadPoolExecutor(3) as ex:   # Open-Meteo refuses more at once
        files = list(ex.map(fetch, [(s, m) for s in stations for m in MODELS]))
    water, snow, keys = [], [], []
    for n, s in enumerate(stations):
        mine = files[n * len(MODELS):(n + 1) * len(MODELS)]
        if not all(mine):
            print('skipped, forecasts missing:', s, file=sys.stderr)
            continue
        runs = [json.load(open(f))['hourly'] for f in mine]
        at = {t: i for i, t in enumerate(runs[0]['time'])}
        obs = daily(s)
        for L in LEADS:
            get = lambda v: np.array([[np.nan if x is None else x for x in r[f'{v}_previous_day{L}']] for r in runs], float)
            p, t = get('precipitation'), get('temperature_2m')
            parts = water_at_knots(p, t)
            for d, (cm, _) in obs.items():
                i = at.get(f'{d}T07:00')
                if cm is None or i is None or i + 24 > len(at):
                    continue
                day = parts[:, i:i + 24].sum(1)
                day = day[~np.isnan(day).any(1)]
                if len(day):
                    water.append(day.mean(0)); snow.append(cm); keys.append((s, d))
    print(f'{len(snow)} forecasts replayed')
    return np.array(water), np.array(snow), keys


def main():
    os.makedirs(CACHE, exist_ok=True)
    shape, days, man = gauge_curve()
    water, snow, _ = replay(man)
    prior = shape * snow.sum() / (water @ shape).sum()
    falling = np.triu(np.ones((len(KNOTS),) * 2))   # a sum of steps that are 0 or more never rises
    pull = math.sqrt(PULL * (water ** 2).sum() / len(KNOTS)) * np.eye(len(KNOTS))
    curve = falling @ nnls(np.vstack([water @ falling, pull @ falling]), np.r_[snow, pull @ prior])[0]
    curve *= snow.sum() / (water @ curve).sum()
    path = os.path.join(ROOT, 'data', 'resorts.json')
    doc = json.load(open(path))
    doc['snow_ratio'] = {
        'what': 'Snow per unit of water by air temperature while it falls, measured in the Alps; counts rain as no snow (tools/snow_ratio.py)',
        'knots': [[round(c * 1.8 + 32, 1), round(r, 2)] for c, r in zip(KNOTS.tolist(), curve.tolist())],   # °F, as the app works in
        'source': f'MeteoSwiss manual stations: {days} days since {FIRST_YEAR}; forecasts replayed {REPLAY[0]} to {REPLAY[1]}',
        'updated': str(date.today()),
    }
    open(path, 'w').write(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')
    print('gauge shape, scaled / curve')
    for c, a, r in zip(KNOTS, prior, curve):
        print(f'{c:6.1f} C  {a:5.1f}  {r:5.1f}:1')


if __name__ == '__main__':
    main()
