#!/usr/bin/env python3
"""Station corrections for the Alps resorts (data/<id>_calibration.json).

  - snow: each resort's own correction, from all the snow stations around it (tools/local_snow.py)
  - temperature: what each model forecast 1-7 days ahead (Open-Meteo Previous Runs API) against the
    30-minute air temperature of the nearest IMIS automatic station (SLF measurement API, CC BY 4.0;
    within MAX_KM and MAX_DZ). The API only serves the last 7 days, so every run adds those days to
    data/calibration/history.json and works from everything saved (up to KEEP_DAYS).

Writes, per resort:
  factors[model][lead]                 snowfall multiplier (forecast-data.js factorAt); the same for
                                       every model and lead, because the place is what's measured
  temperature_bias_month_3h[model][m]  °F to add per 3-hour block in dry hours (tempBiasAt)
and sets resorts.json "calibration" to say which stations and when.

Usage: python3 tools/calibrate_alps.py [--refit]   (from the repo root; needs numpy and scipy)
  --refit: work the corrections out again from the saved days, without fetching new ones
"""
import json, math, os, sys, time, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone

SLF = 'https://measurement-api.slf.ch/public/api'
PREV = 'https://previous-runs-api.open-meteo.com/v1/forecast'
MODELS = ['meteoswiss_icon_seamless', 'meteofrance_seamless', 'icon_seamless', 'ecmwf_ifs', 'gfs_global',
          'ecmwf_aifs025_single', 'italia_meteo_arpae_icon_2i']
LEADS = range(1, 8)
MAX_KM, MAX_DZ = 30, 700
KEEP_DAYS = 150
LEAST = 0.03   # a snow station is named on the page when it has at least this share of the say
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HIST = os.path.join(ROOT, 'data', 'calibration', 'history.json')


def get(url, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'alps-snow-atlas calibration'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            if k == tries - 1:
                raise
            time.sleep(5 * (k + 1))


def km(a, b):
    r = math.pi / 180
    h = math.sin((b[1] - a[1]) * r / 2) ** 2 + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin((b[0] - a[0]) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def nearest(st, lon, lat, elev):
    best = None
    for s in st:
        d = km((lon, lat), (s['lon'], s['lat']))
        if d <= MAX_KM and abs(s['elevation'] - elev) <= MAX_DZ and (best is None or d < best[1]):
            best = (s, d)
    return best


def prev_runs(lat, lon, elev, var):
    """{model: {lead: {utc 'YYYY-MM-DDTHH:00': value}}} for the last 8 days"""
    out = {}
    for m in MODELS:
        q = {'latitude': lat, 'longitude': lon, 'elevation': elev, 'models': m, 'past_days': 8, 'forecast_days': 1,
             'timezone': 'GMT', 'hourly': ','.join(f'{var}_previous_day{L}' for L in LEADS)}
        try:
            h = get(PREV + '?' + urllib.parse.urlencode(q))['hourly']
        except Exception as e:
            print(f'  {m}: {e}', file=sys.stderr)
            continue
        out[m] = {L: {t: v for t, v in zip(h['time'], h.get(f'{var}_previous_day{L}', [])) if v is not None} for L in LEADS}
        time.sleep(1)
    return out


def shrink(x, n, k, lo, hi, base=1.0):
    return round(min(hi, max(lo, base + (x - base) * n / (n + k))), 3)


def main():
    import local_snow   # it uses this file's helpers
    resorts_path = os.path.join(ROOT, 'data', 'resorts.json')
    doc = json.load(open(resorts_path))
    hist = json.load(open(HIST)) if os.path.exists(HIST) else {'temp': {}}
    imis = [s for s in get(SLF + '/imis/stations') if s.get('type', '').startswith('SNOW')]
    refit = '--refit' in sys.argv[1:]
    if not refit:
        local_snow.update(doc['resorts'])
    snow_at, snow_days, snow_names = local_snow.load()
    local = local_snow.Local(snow_at, snow_days)
    now = datetime.now(timezone.utc)
    today = now.strftime('%Y-%m-%d')

    pick = {}
    for r in doc['resorts']:
        p, ft = r['point'], r['point']['ft']
        elev = ft / 3.28084
        pick[r['id']] = nearest(imis, p['lon'], p['lat'], elev)

    # ---- air temperature at the IMIS stations: hourly obs against each model, kept as daily sums per 3-hour block ----
    for code in [] if refit else sorted({v[0]['code'] for v in pick.values() if v}):
        s = next(x for x in imis if x['code'] == code)
        print('imis', code, s['label'], file=sys.stderr)
        obs = get(f'{SLF}/imis/station/{code}/measurements?period_in_days=7')
        hourly = {}
        for o in obs:
            t = o['measure_date']
            if o.get('TA_30MIN_MEAN') is not None and t[14:16] == '00':
                hourly[t[:13] + ':00'] = o['TA_30MIN_MEAN']
        fc = prev_runs(s['lat'], s['lon'], s['elevation'], 'temperature_2m')
        H = hist['temp'].setdefault(code, {})
        days = {}
        for t, ta in hourly.items():
            day = t[:10]
            if day == today:
                continue   # only whole days, so a day is saved once
            blk = str(((int(t[11:13]) + 1) % 24) // 3)   # 3-hour blocks of Central European (standard) time
            for m, by in fc.items():
                for L in LEADS:
                    f = by[L].get(t)
                    if f is None:
                        continue
                    d = days.setdefault(day, {}).setdefault(m, {}).setdefault(str(L), {}).setdefault(blk, [0.0, 0])
                    d[0] += ta - f; d[1] += 1
        for day, v in days.items():
            H[day] = {m: {L: {b: [round(x[0], 2), x[1]] for b, x in bl.items()} for L, bl in ls.items()} for m, ls in v.items()}

    # keep KEEP_DAYS
    cut = (now - timedelta(days=KEEP_DAYS)).strftime('%Y-%m-%d')
    for code in hist['temp']:
        hist['temp'][code] = {d: v for d, v in sorted(hist['temp'][code].items()) if d >= cut}
    os.makedirs(os.path.dirname(HIST), exist_ok=True)
    json.dump(hist, open(HIST, 'w'), separators=(',', ':'))

    # ---- corrections per resort ----
    month = now.month
    for r in doc['resorts']:
        sta, p = pick[r['id']], r['point']
        cal = {'what': f"Station corrections for {r['name']} (tools/calibrate_alps.py)", 'updated': today}
        info = {'updated': today}
        k, say = local.factor(p['ft'] / 3.28084, p['lat'], p['lon'])
        cal['factors'] = {m: {str(L): round(k, 3) for L in LEADS} for m in MODELS}
        used = [s for s, w in say if w >= LEAST]
        cal['snow_factor'] = round(k, 3)
        cal['snow_stations'] = [snow_names[s] for s in used]
        cal['snow_days'] = sum(o >= 1 for s in used for o, _ in snow_days[s].values())
        if sta:
            days = hist['temp'].get(sta[0]['code'], {})
            cal['temp_station'] = info['temp_station'] = f"{sta[0]['label']} ({sta[0]['code']}, {round(sta[0]['elevation'])} m, {sta[1]:.0f} km)"
            # not applied while it snows or rains: the days it's measured on are mostly dry, and dry-weather
            # inversions don't say how far off the models are in a storm (forecast-data.js tempBiasAt)
            cal['temperature_dry_only'] = True
            cal['temperature_bias_month_3h'] = {}
            for m in MODELS:
                blocks = []
                for b in range(8):
                    s = n = 0
                    for v in days.values():
                        for L in ('1', '2', '3'):
                            x = v.get(m, {}).get(L, {}).get(str(b))
                            if x:
                                s += x[0]; n += x[1]
                    # capped at ±2°F: one dry week of December inversions is not enough to move rain/snow more than that
                    blocks.append(shrink(s / n * 1.8, n, 30, -2, 2, 0.0) if n >= 10 else 0)
                # the same table for every month: re-run often so it follows the season
                cal['temperature_bias_month_3h'][m] = {str(mo): blocks for mo in range(1, 13)}
        json.dump(cal, open(os.path.join(ROOT, 'data', f"{r['id']}_calibration.json"), 'w'), indent=1, ensure_ascii=False)
        r['calibration'] = info
        print(r['id'], json.dumps(info, ensure_ascii=False), file=sys.stderr)
    open(resorts_path, 'w').write(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')


if __name__ == '__main__':
    main()
