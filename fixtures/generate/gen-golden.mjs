// Generate golden-vector fixtures from the Slackwater JS reference (@slackwater/engine).
// Slackwater is the oracle: Slackwater (Swift) must match these to the tolerances in the plan.
// Usage: node fixtures/generate/gen-golden.mjs
import { astro, constituents, createTidePredictor, foremanLines } from '@slackwater/engine';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { writeJSON } from './write.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..');
const write = (name, obj) => writeJSON(join(FIX, name), obj);
const iso = (d) => new Date(d).toISOString();
const unwrap = (a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, (v && typeof v === 'object' && 'value' in v) ? v.value : v]));

// Spread of UTC timestamps across the 18.6-year nodal cycle to exercise corrections.
const TIMES = [
  '2000-01-01T00:00:00Z', '2010-06-15T12:00:00Z', '2020-03-21T06:30:00Z',
  '2026-07-12T00:00:00Z', '2026-07-12T18:45:00Z', '2031-11-02T09:15:00Z',
  '2035-09-23T00:00:00Z', '2040-12-31T23:00:00Z',
];

// ---- Task 1: astronomy ----
write('astronomy.json', {
  note: 'Slackwater astro(date) unwrapped to plain degrees; Slackwater must match within 1e-6.',
  times: TIMES,
  values: TIMES.map((t) => ({ time: iso(t), astro: unwrap(astro(new Date(t))) })),
});

// ---- Task 2: node corrections (IHO — the default scheme prediction uses) ----
const IHO_NAMES = ['Mm', 'Mf', 'O1', 'K1', 'J1', 'M1', 'M1C', 'M1A', 'M1B', 'M2', 'K2', 'M3', 'L2', 'gamma2', 'alpha2', 'delta2', 'xi2', 'eta2'];
const ncTimes = ['2020-03-21T06:30:00Z', '2026-07-12T00:00:00Z', '2035-09-23T00:00:00Z'];
write('node-corrections.json', {
  note: 'Slackwater IHO fundamentals via constituents[name].correction(astro). f dimensionless, u degrees.',
  entries: ncTimes.map((t) => ({
    time: iso(t),
    corrections: Object.fromEntries(IHO_NAMES.map((n) => {
      const c = constituents[n].correction(astro(new Date(t)));
      return [n, { f: c.f, u: c.u }];
    })),
  })),
});

// ---- Task 3: constituent V0 + resolved node corrections ----
const SAMPLE_CONSTITUENTS = [
  'M2', 'S2', 'N2', 'K2', 'K1', 'O1', 'P1', 'Q1', 'J1', 'M1', 'Mm', 'Mf', 'Sa', 'Ssa',
  'M4', 'M6', 'MS4', 'MN4', 'MK3', '2MK3', 'MK4', '2N2', 'nu2', 'mu2', 'L2', 'lambda2',
  'T2', 'R2', 'OO1', 'rho1', 'S4', 'S6', 'M3', '2MS6', 'MSf', 'MSm', 'SO3', 'MO3', 'SK3',
];
const c3Times = ['2020-03-21T06:30:00Z', '2026-07-12T00:00:00Z'];
write('constituents.json', {
  note: 'Slackwater c.value(astro) (V0, degrees) and c.correction(astro) (f,u) for sample constituents.',
  entries: c3Times.map((t) => {
    const a = astro(new Date(t));
    return {
      time: iso(t),
      constituents: Object.fromEntries(SAMPLE_CONSTITUENTS.filter((n) => constituents[n]).map((n) => {
        const c = constituents[n];
        const corr = c.correction(a);
        return [n, { v0: c.value(a), f: corr.f, u: corr.u }];
      })),
    };
  }),
});

// ---- Task 4: timeline prediction ----
// Representative mixed-tide constituent set (Victoria-like magnitudes). The point of
// this fixture is engine equivalence vs Slackwater; real CHS constants are validated in Task 6.
const PREDICT_SET = [
  { name: 'M2', amplitude: 0.96, phase: 128 }, { name: 'S2', amplitude: 0.26, phase: 155 },
  { name: 'N2', amplitude: 0.21, phase: 108 }, { name: 'K2', amplitude: 0.08, phase: 150 },
  { name: 'K1', amplitude: 0.84, phase: 268 }, { name: 'O1', amplitude: 0.50, phase: 250 },
  { name: 'P1', amplitude: 0.26, phase: 264 }, { name: 'Q1', amplitude: 0.09, phase: 236 },
  { name: 'M4', amplitude: 0.02, phase: 40 }, { name: 'MS4', amplitude: 0.01, phase: 70 },
  { name: 'Mf', amplitude: 0.03, phase: 300 }, { name: 'Mm', amplitude: 0.02, phase: 20 },
];
const predStart = new Date('2026-07-12T00:00:00Z');
const predEnd = new Date(predStart.getTime() + 48 * 3600e3);
const predictor = createTidePredictor(PREDICT_SET);
const timeline = predictor.getTimelinePrediction({ start: predStart, end: predEnd });
write('prediction-victoria.json', {
  note: 'Slackwater getTimelinePrediction for a representative mixed-tide set. 48h @ 600s. Heights in metres.',
  constituents: PREDICT_SET,
  start: iso(predStart), end: iso(predEnd), step: 600,
  points: timeline.map((p) => ({ time: iso(p.time), height: p.level })),
});

// ---- Task 5: extremes ----
const extremes = predictor.getExtremesPrediction({ start: predStart, end: predEnd });
write('extremes-victoria.json', {
  note: 'Slackwater getExtremesPrediction for the same set/window. Heights metres, times ISO.',
  start: iso(predStart), end: iso(predEnd),
  extremes: extremes.map((e) => ({ time: iso(e.time), height: e.level, kind: e.high ? 'high' : 'low' })),
});

// ---- Task 5b: a turn on UTC midnight ----
// Willets Point, NY (noaa/8516990) puts the high of 21 June 2006 on 00:00 UTC, where each day's
// search hands over to the next day's parameters: the outgoing day's put it after midnight and
// the incoming day's before, so neither day's own search sees h' change sign. Its constants are
// a copy, so a database update can't move the high off midnight.
const willets = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'willets-point-ny.json'), 'utf8'));
const midnightSet = willets.constituents;
const midnightStart = new Date('2006-06-20T12:00:00Z');
const midnightEnd = new Date('2006-06-22T12:00:00Z');
write('extremes-midnight.json', {
  note: 'Slackwater getExtremesPrediction for noaa/8516990, whose high of 2006-06-21 falls on 00:00 UTC. Heights metres, times ISO.',
  station: willets.station,
  constituents: midnightSet,
  start: iso(midnightStart), end: iso(midnightEnd),
  extremes: createTidePredictor(midnightSet).getExtremesPrediction({ start: midnightStart, end: midnightEnd })
    .map((e) => ({ time: iso(e.time), height: e.level, kind: e.high ? 'high' : 'low' })),
});

// ---- Task 6: Foreman's nodal corrections ----
// Every line Foreman's tables give, each with its own amplitude and phase, so a wrong f or u on any
// one of them shows in the heights, and catalog lines they don't give, which fall back to their
// members or to no correction, and M1, which takes t_tide's NO1 by alias. UTide's own f and u are in foreman-utide.json.
const foreman = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'engine', 'src', 'node-corrections', 'foreman.json'), 'utf8'));
const foremanSet = [...Object.keys(foreman.satellites), ...Object.keys(foreman.products), 'M1', 'MSo', 'M1A', 'M1B', 'M1C', '2MN2', '3MS2'].map((name, i) => ({
  name, amplitude: Number((0.05 + 0.01 * (i % 7)).toFixed(2)), phase: (i * 37) % 360,
}));
const foremanStart = new Date('2024-03-10T00:00:00Z');
const foremanEnd = new Date(foremanStart.getTime() + 48 * 3600e3);
write('prediction-foreman.json', {
  note: "Slackwater predictions with Foreman's nodal corrections, at latitudes north and south and either side of the equator, where t_tide holds them 5 degrees off. 48h @ 3600s. Heights in metres.",
  constituents: foremanSet,
  start: iso(foremanStart), end: iso(foremanEnd), step: 3600,
  cases: [59.9, -33.9, 2, -2].map((latitude) => {
    const predictor = createTidePredictor(foremanSet, { nodeCorrections: 'foreman', latitude });
    return {
      latitude,
      points: predictor.getTimelinePrediction({ start: foremanStart, end: foremanEnd, timeFidelity: 3600 })
        .map((p) => ({ time: iso(p.time), height: p.level })),
      extremes: predictor.getExtremesPrediction({ start: foremanStart, end: foremanEnd })
        .map((e) => ({ time: iso(e.time), height: e.level, kind: e.high ? 'high' : 'low' })),
    };
  }),
  // Names a Foreman station refuses, and the catalog line t_tide means by each.
  refused: Object.fromEntries(['Sa', 'SA', 'S1', 'OQ2', 'OO2', 'H1', 'H2'].map((name) => [name, foremanLines[constituents[name]?.name ?? name]])),
});

// Include every Schureman fundamental, a constituent with no such formula, and
// NOAA's SIGMA1, whose corrections come from its custom compound definition.
const schuremanSet = ['Mm', 'Mf', 'O1', 'K1', 'J1', 'OO1', 'M2', 'K2', 'L2', 'M1', 'M3', 'M4', 'M1A', 'SIGMA1']
  .map((name, i) => ({ name, amplitude: 0.04 + 0.01 * i, phase: (i * 47) % 360 }));
const definitions = [{
  name: 'SIGMA1', speed: 12.9271398, coefficients: [1, -3, 2, 0, 0, 0, 1],
  members: [{ name: 'O1', factor: 2 }],
}];
const schuremanPredictor = createTidePredictor(schuremanSet, {
  nodeCorrections: 'schureman',
  definitions: definitions.map((line) => ({ ...line, aliases: [], members: line.members.map(({ name, factor }) => [name, factor]) })),
});
write('prediction-schureman.json', {
  note: 'TypeScript single-instant water levels in metres with Schureman nodal corrections and a custom SIGMA1 definition.',
  constituents: schuremanSet,
  definitions,
  points: TIMES.map((t) => {
    const time = new Date(t);
    const point = schuremanPredictor.getWaterLevelAtTime({ time });
    return { time: iso(point.time), height: point.level };
  }),
});

// Each sampled year has its own terms. The one-line cases catch an extremum
// crossing midnight in either direction as those terms change.
const yearlyConstants = [
  { name: 'M2', amplitude: 1.2, phase: 100 },
  { name: 'M1', amplitude: 0.25, phase: 300 },
];
const yearly = createTidePredictor(yearlyConstants, { nodeCorrections: 'schureman', nodal: 'yearly' });
const midnight = new Date('2027-01-01T00:00:00Z');
const yearlyBoundary = { start: new Date('2026-12-31T23:40:00Z'), end: new Date('2027-01-01T00:10:00Z') };
const yearlyExtremes = { start: new Date('2026-12-31T16:00:00Z'), end: new Date('2027-01-01T12:00:00Z') };
const yearlyPoint = ({ time, level }) => ({ time: iso(time), level });
write('yearly-tide-prediction.json', {
  constants: yearlyConstants,
  points: yearly.getTimelinePrediction({
    start: new Date('2026-12-31T23:00:00Z'), end: new Date('2027-01-01T01:00:00Z'), timeFidelity: 3600,
  }).map(yearlyPoint),
  boundaryStart: iso(yearlyBoundary.start),
  boundaryEnd: iso(yearlyBoundary.end),
  boundaryConstants: [
    { name: 'M2', amplitude: 1, phase: 167.15 },
    { name: 'O1', amplitude: 1, phase: 149.35 },
  ].map((constant) => {
    const p = createTidePredictor([constant], { nodal: 'yearly', prominenceThreshold: 0 });
    const turns = p.getExtremesPrediction(yearlyBoundary);
    if (turns.length !== 1 || !turns[0].high) {
      throw new Error(`Expected one yearly high near midnight for ${constant.name}`);
    }
    return { ...constant, ...yearlyPoint(turns[0]) };
  }),
  ihoAtMidnight: createTidePredictor(yearlyConstants, { nodal: 'yearly' }).getWaterLevelAtTime({ time: midnight }).level,
  extremeStart: iso(yearlyExtremes.start),
  extremeEnd: iso(yearlyExtremes.end),
  extremes: yearly.getExtremesPrediction(yearlyExtremes).map(yearlyPoint),
});

console.log('done');
