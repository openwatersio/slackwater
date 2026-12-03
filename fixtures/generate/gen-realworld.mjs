// Real-world validation fixtures: predict from published harmonic constants, compare
// to the tide authority's own official predictions.
// Constituents come from @slackwater/database (sourced from NOAA); the comparison
// target is NOAA's live CO-OPS prediction API — an independent authority check.
import { loadStations } from '@slackwater/database';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { writeJSON } from './write.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..');
const write = (name, obj) => writeJSON(join(FIX, name), obj);

const BEGIN = '20260715', END = '20260717';
const startISO = '2026-07-15T00:00:00Z', endISO = '2026-07-17T23:59:00Z';

const { accepted: stations } = await loadStations();
function referenceStation(id) {
  const station = stations.find((s) => s.id === id);
  if (!station) throw new Error(`Missing NOAA reference station ${id} in @slackwater/database`);
  return station;
}
const fh = referenceStation('noaa/9449880');
// The database stores values as 32-bit floats; round off the float32 noise so
// the fixture holds the source data's precision (NOAA publishes 1-3 decimals).
const round = (value) => Number(value.toPrecision(6));
const offset = round(fh.datums.MSL - fh.datums.MLLW); // shift MSL-relative harmonics to chart datum MLLW

const url = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=${BEGIN}&end_date=${END}`
  + `&station=9449880&product=predictions&datum=MLLW&interval=hilo&units=metric&time_zone=gmt&format=json`;
async function noaaPredictions(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`NOAA HTTP ${res.status} for ${url}`);
  const data = await res.json();
  if (!Array.isArray(data.predictions) || data.predictions.length === 0) {
    throw new Error(`No NOAA predictions for ${url}: ${data.error?.message ?? 'empty response'}`);
  }
  return data.predictions;
}

const official = (await noaaPredictions(url)).map((p) => ({
  time: p.t.replace(' ', 'T') + ':00Z',
  height: parseFloat(p.v),
  kind: p.type === 'H' ? 'high' : 'low',
}));

write('realworld-friday-harbor.json', {
  note: 'Friday Harbor NOAA 9449880. Constituents from @slackwater/database (NOAA source); '
    + 'official hi/lo from NOAA CO-OPS API (datum MLLW, GMT). offset = MSL-MLLW.',
  station: 'noaa/9449880',
  datum: 'MLLW',
  offset,
  start: startISO,
  end: endISO,
  constituents: fh.harmonic_constituents.map((c) => ({ name: c.name, amplitude: round(c.amplitude), phase: round(c.phase) })),
  official,
});
console.log(`offset=${offset.toFixed(3)}m, ${official.length} official extremes, ${fh.harmonic_constituents.length} constituents`);

// Use the ordinary catalog lines at both stations so the native test only needs
// the harmonic constants and NOAA's independent MSL heights.
const yearlyStations = [];
for (const station of [fh, referenceStation('noaa/8443970')]) {
  const id = station.id.split('/')[1];
  const source = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=20261231&end_date=20270101`
    + `&station=${id}&product=predictions&datum=MSL&interval=h&units=metric&time_zone=gmt&format=json`;
  const hours = await noaaPredictions(source);
  if (hours.length !== 48) throw new Error(`Expected 48 NOAA hourly predictions for ${station.id}`);
  const start = Date.parse('2026-12-31T00:00:00Z');
  yearlyStations.push({
    station: station.id,
    source,
    constituents: station.harmonic_constituents.map(({ name, amplitude, phase }) => ({
      name, amplitude: round(amplitude), phase: round(phase),
    })),
    official: hours.map(({ t, v }, i) => {
      const time = new Date(start + i * 3600_000).toISOString();
      if (t !== time.slice(0, 16).replace('T', ' ') || typeof v !== 'string' || !v.trim() || !Number.isFinite(Number(v))) {
        throw new Error(`Invalid NOAA hourly prediction for ${station.id} at ${time}`);
      }
      return { time, height: Number(v) };
    }),
  });
}
write('realworld-noaa-yearly.json', {
  note: 'NOAA hourly predictions in metres above MSL. Station constants come from @slackwater/database and official heights come from NOAA CO-OPS.',
  stations: yearlyStations,
});
