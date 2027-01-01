// Hourly heights at subordinate tide stations where neighbouring tides are far apart,
// for the Swift and Kotlin half-cosine curves. The tides are the TypeScript engine's, and
// this file draws the curve between them, since TypeScript draws subordinates differently.
// Usage: node fixtures/generate/gen-subordinate-gaps.mjs [--check]
import { loadStations } from '@slackwater/database';
import { createTidePredictor } from '@slackwater/engine';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { writeJSON } from './write.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..');
// The database stores values as 32-bit floats; keep the precision NOAA publishes.
const round = (value) => Number(value.toPrecision(6));
const { accepted: stations } = await loadStations();

// Quatre Bayous Pass, Louisiana, and TPT2737 have tides over 15 hours apart with turns under
// 1 cm between them, so a request that reaches too little, or uses those turns, draws another
// curve. Each week holds such a gap and ends over 15 hours before its next tide, so the long
// request needs the wider search too.
const HOUR = 3600_000, WEEK = 7 * 24 * HOUR;
const halfCosine = (tides, time) => {
  const i = tides.findIndex((e) => e.time > time);
  const [a, b] = [tides[i - 1], tides[i]];
  return (a.level + b.level) / 2 + ((a.level - b.level) / 2) * Math.cos((Math.PI * (time - a.time)) / (b.time - a.time));
};
const longGaps = [
  ['noaa/8761557', '2027-03-11T03:00:00Z'],
  ['noaa/TPT2737', '2027-03-15T12:00:00Z'],
].map(([id, last]) => {
  const sub = stations.find((s) => s.id === id);
  if (!sub) throw new Error(`${id} is not in the station database`);
  const ref = stations.find((s) => s.id === sub.offsets.reference);
  const offset = round(ref.datums.MSL - ref.datums[ref.chart_datum]);
  const constituents = ref.harmonic_constituents
    .filter((c) => c.amplitude !== 0)
    .map((c) => ({ name: c.name, amplitude: round(c.amplitude), phase: round(c.phase) }));
  const { height, time } = sub.offsets;
  const offsets = {
    height: { type: height.type, high: round(height.high), low: round(height.low) },
    time: { high: time.high, low: time.low },
  };
  const end = new Date(last), start = new Date(end - WEEK);
  const predictor = createTidePredictor(constituents, { offset });
  const around = { start: new Date(start - 3 * 24 * HOUR), end: new Date(+end + 3 * 24 * HOUR) };
  // Unequal high and low offsets can reorder neighbours.
  const inOrder = (extremes) => extremes.sort((a, b) => a.time - b.time);
  const tides = inOrder(predictor.getExtremesPrediction({ ...around, offsets }));
  const turns = createTidePredictor(constituents, { offset, prominenceThreshold: 0 }).getExtremesPrediction({ ...around, offsets });
  const hidesTurns = tides.some((e, i) => {
    const next = tides[i + 1];
    return next && e.time >= start && next.time <= end && next.time - e.time > 15 * HOUR
      && turns.some((t) => t.time > e.time && t.time < next.time);
  });
  if (!hidesTurns || tides.find((e) => e.time > end).time - end < 15 * HOUR)
    throw new Error(`The week at ${id} no longer holds a 15-hour gap with smaller turns and ends in another; choose one that does`);
  const timeline = [];
  for (let t = +start; t <= +end; t += HOUR)
    timeline.push({ time: new Date(t).toISOString(), height: halfCosine(tides, t) });
  return {
    station: sub.id, reference: ref.id, start: start.toISOString(), end: end.toISOString(),
    offset, constituents, offsets, timeline,
  };
});
writeJSON(join(FIX, 'subordinate-tides-long-gap.json'), {
  note: 'Hourly heights in metres above chart datum, on a half-cosine between the TS engine\'s corrected tides, '
    + 'at subordinates whose tides can be over 15 hours apart. A shortWindow-second request starting at any of '
    + 'these times must give the same height as a request for the whole week. Time offsets in minutes.',
  timeFidelity: 3600, shortWindow: 1800, cases: longGaps,
});
