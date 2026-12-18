// Display units. The forecast maths (forecast-data.js, snow.js) works in inches, °F, mph and feet,
// as the original app did; this converts what the pages show. Metric is the default in the Alps;
// the choice is kept on this phone (localStorage) and set from the home page.
const U = (() => {
  const KEY = 'alps.units';
  let metric = true;
  try { metric = localStorage.getItem(KEY) !== 'us'; } catch { /* storage unavailable: metric */ }
  const r = v => Math.round(v);
  return {
    metric,
    set(m) { try { localStorage.setItem(KEY, m ? 'metric' : 'us'); } catch { /* not kept */ } location.reload(); },
    // numbers in the display unit
    snow: inches => inches == null ? null : metric ? inches * 2.54 : inches,
    water: inches => inches == null ? null : metric ? inches * 25.4 : inches,
    temp: f => f == null ? null : metric ? (f - 32) * 5 / 9 : f,
    wind: mph => mph == null ? null : metric ? mph * 1.609344 : mph,
    elev: ft => ft == null ? null : metric ? ft * 0.3048 : ft,
    // unit names
    snowU: metric ? 'cm' : 'in', waterU: metric ? 'mm' : 'in', tempU: metric ? '°C' : '°F',
    windU: metric ? 'km/h' : 'mph', elevU: metric ? 'm' : 'ft', snowName: metric ? 'Centimetres' : 'Inches',
    // snow amounts as short labels: 12" or 30 (cm, the unit shown once on the legend)
    snowMark: metric ? '' : '"',
    snowTxt(inches) { return inches == null ? '–' : `${r(this.snow(inches))}${this.snowMark}`; },
    // one decimal for small amounts (hourly, models table)
    snowTxt1(inches) { if (inches == null) return '–'; const v = this.snow(inches); return metric ? (v < 9.5 ? v.toFixed(1) : String(r(v))) : v.toFixed(1); },
    waterTxt(inches) { return inches == null ? '–' : metric ? (inches * 25.4).toFixed(1) : inches.toFixed(2); },
    tempTxt(f) { return f == null ? '–' : String(r(this.temp(f))); },
    windTxt(mph) { return mph == null ? '–' : String(r(this.wind(mph))); },
    // heights: to the nearest 100 ft or 50 m, with thousands separators
    elevTxt(ft, step) { if (ft == null) return '–'; const v = this.elev(ft), s = step || (metric ? 50 : 100); return (r(v / s) * s).toLocaleString('en-US'); },
    powderTxt() { return metric ? '15 cm' : '6"'; },
  };
})();
globalThis.U = U;
