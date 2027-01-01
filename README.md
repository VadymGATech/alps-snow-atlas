# Alps Snow Atlas

A phone app (installable web app) for skiing in the Alps: snow forecasts for chosen resorts, today's
European avalanche danger, and a 3D slope map. Built on [Wasatch BC Atlas](https://github.com/skitech007/wasatch-bc-atlas)
by its author, MIT licensed, adapted from the Central Wasatch to the Alps. Static site with no build step.

## Run locally

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080 (the short page addresses like `/resorts` need the Worker or `npx wrangler@4 dev`).

## What changed from the Wasatch original

- **Resorts** (`data/resorts.json`): 24 resorts covered by Vadym's pass partners (Verbier 4 Vallées, Espace San
  Bernardo, AlpsPass, Compagnie du Mont Blanc, Montgenèvre and all of the Portes du Soleil), grouped by pass with the
  pass days on each card. Each has a forecast point halfway between base and top, its time zone and its EAWS region. Add one by copying an entry, then run
  `python3 tools/resort_relief.py` for its card picture.
- **Ski day types** (`daytypes.js`, icons there too, wide pictures in `img/days`, tests in `tools/test_daytypes.js`): each day's name and mini picture (Bluebird pow, Storm day, Flat light…),
  from the snow, sun, wind and temperature forecast for 9:00–16:00 at mid-mountain.
- **Which ski** (`skis.js`, tests in `tools/test_skis.js`): tap a day on a resort's page for how your ski suits the snow in the morning
  and in the afternoon (Perfect, Great, Good, OK or No), and the ideal ski for that day. It starts with a Pandora 99; add or remove skis under My skis.
- **Forecast models** (`forecast-data.js`): MeteoSwiss ICON-CH1/CH2, Météo-France AROME/ARPEGE, DWD ICON-D2/EU/global,
  ECMWF IFS HRES, ECMWF's AI model AIFS, ItaliaMeteo ICON-2I and GFS, averaged; ECMWF and GFS ensembles for days 5–15 and the ranges. Snow is model water ×
  a snow-to-water ratio measured in the Alps, by temperature (`tools/snow_ratio.py`: MeteoSwiss stations since 2010, levelled by
  replaying the models' forecasts for the whole 2025-26 winter against the new snow measured at 20 stations), with each
  resort's own correction from the snow stations around it (`tools/local_snow.py`).
  The snow level is the models' own snowfall height.
- **Saved forecasts** (`forecast-data.js`): each resort's last forecast is kept packed (about 73 KB), so all 24 fit on the phone.
  Ensembles are reused for 3 hours, as they are most of what a forecast costs at Open-Meteo.
- **Offline copy** (`sw.js`): bump `CACHE` with every change, and `STATIC` too when a file in `lib/`, `img/relief/` or `data/eaws_alps.geojson` changes.
- **Units** (`units.js`): metric by default, US units as an option on the home page. The maths inside stays in
  inches, °F, mph and feet, as in the original.
- **Avalanche danger** (`avalanche.js`, `risk.js`): EAWS daily levels for every Alpine micro-region from
  avalanche.report's combined file, the level above and below the elevation line, the last 7 days, and a link to the
  service that writes the bulletin (SLF, Météo-France, avalanche.report, the Austrian and Bavarian services, AINEVA, ARSO).
  The map shades every region by today's level; the button shows the region under the middle of the map.
- **Map** (`app.js`): OpenTopoMap and Esri World Imagery base maps; slope, aspect and the avalanche rose shading
  work anywhere from AWS Terrain Tiles. The rose's elevation bands are 2,000 m and 2,600 m.
- **Not ported yet**: tours, slide paths, ATES and runout layers, low-angle mode (needs runout data), live cams on
  the page (each resort links to its cam page), observed snow, powder alerts and the accuracy scorecard.
- **Worker** (`worker/index.js`): serves the site and passes Open-Meteo requests for the resorts' points through
  Cloudflare's cache, as the original did.

## Deploy

```bash
npx wrangler@4 deploy
```

## Data sources

| Data | Source |
|---|---|
| Elevation, slope, aspect | AWS Terrain Tiles (Terrarium), calculated in the browser |
| Base maps | OpenTopoMap (OpenStreetMap data, CC-BY-SA); Esri World Imagery |
| Ski runs on the map | Lines: OpenStreetMap (ODbL). Heights along them: swissALTI3D (swisstopo), RGE ALTI (IGN), AWS Terrain Tiles elsewhere. Built by `tools/ski_runs.py` |
| Open and closed runs and lifts | The resorts' own lists on portesdusoleil.com and lesgets.com. "Check now" on the map starts `.github/workflows/open-status.yml`, which saves them to the `live` branch; with `worker/index.js` deployed on Cloudflare and its address in `OPEN_WORKER` (open.js) it reads them directly instead. Names are tied to OpenStreetMap lines by `tools/open_map.js`; add a resort in `tools/open_map.json` |
| Forecast models | Open-Meteo forecast and ensemble APIs, fetched live |
| Avalanche danger | EAWS member services via static.avalanche.report/eaws_bulletins (daily max level per micro-region) |
| Avalanche regions | EAWS micro-regions, gitlab.com/eaws/eaws-regions (CC0), simplified by `tools/eaws_regions.py` |
| Resort card backgrounds | Shaded relief from AWS Terrain Tiles (`tools/resort_relief.py`) |
| Red-flag thresholds | avalanche.org "Loading / Loading Rate"; Avalanche Canada glossary, wind transport |
| Tour answer (once tours exist) | Avalanche Canada's Avaluator 3.0 Trip Planner |

## License

The code is MIT licensed (`LICENSE`). MapLibre GL JS in `lib/` keeps its own BSD-3 licence. The files in `data/` and `tiles/` are derived from the sources in the table above and stay under those sources' terms, including OpenStreetMap data (© OpenStreetMap contributors, ODbL). Tour notes paraphrase and link the pages they came from. Resort logos are each resort's trademark, so they aren't in the repo: `logos/` is git-ignored, and without it the app shows each resort's initials instead. The home-screen app icon is Alta's own (alta.com/icons/android-chrome-512x512.png, saved as `logos/app-icon-512.png` and scaled to 192 and 180); a copy without `logos/` can point the `apple-touch-icon` links and `manifest.webmanifest` back at the plain `icon-*.png` files. The home page's Resorts and Backcountry tiles use pictures Matt supplied, also kept in `logos/`: the two photos (`tile-resorts-photo.webp`, `tile-backcountry-photo.webp`), the Alta mountain sticker (`tile-alta-sticker.png`) and the Cottonwood Canyons "Roads to Recreation" seal (`tile-cottonwood.png`), each cut out of its background; without them the tiles show their plain art.

This is a planning aid, not an avalanche forecast. Check the Utah Avalanche Center and make your own decisions in the field.

## Station corrections

`tools/calibrate_alps.py` writes `data/<resort>_calibration.json`:

- **Snowfall** (`tools/local_snow.py`): one factor per resort, estimated from all the snow stations around it
  (MeteoSwiss manual stations over winter 2025-26 and this winter, SLF study plots since December 2026).
  Stations count by distance, height and how much snow they have seen; the reach and strength are fitted
  to the data. Where no station is near (La Rosière, La Thuile, Les Houches, Montgenèvre) it comes out at about 1.
  `python3 tools/local_snow.py` tests it on stations and dates it wasn't given.
- **Temperature**: the bias against the nearest SLF automatic station, capped at ±2 °F, used in dry hours.

The SLF API only serves the last 7 days, so each run saves them in `data/calibration/`; run it after
storms so the corrections rest on more snow. Station data: SLF and MeteoSwiss, CC BY 4.0.
