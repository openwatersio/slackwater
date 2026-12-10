// What `fixtures/fit-version.json` holds, built the same way by its generator and by the
// engine's test, so the test sees when `fit`, `selectConstituents` or the predictions from
// fitted constants move: the fit's columns for every catalog line under each set of nodal
// corrections, levels and extremes predicted from a set of constants, and fits of records
// that take each path the fit has. The QR answers a small fit, exact data, near-dependent columns and a
// column of rounding noise; the normal equations answer long fits, plain, robust, weighted
// and wide. A copy of a constituent is dropped, the selections' verdicts include every
// reason, and Foreman's corrections run with yearly nodal terms. Each case says which solver
// it expects to answer its solves, which the test checks: the normal equations are named
// where they answered one, as they do before the QR takes exact data.

/** Tolerances a result keeps from the fixture's while `fitVersion` stays the same. */
export const tolerances = {
  amplitude: 1e-9,
  phase: 1e-6,
  snr: 1e-6,
  conditionNumber: 1e-6,
  coefficientCorrelation: 1e-6,
};

const HOUR = 3600000;

function record({ astro, constituents }, { days, start, lines, noise, seed, step = HOUR }) {
  let state = seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647 - 0.5;
  return Array.from({ length: Math.floor((days * 24 * HOUR) / step) }, (_, i) => {
    const time = new Date(start + i * step);
    const sky = astro(time);
    const value = lines.reduce((sum, [name, amplitude, phase]) => {
      const c = constituents[name];
      const { f, u } = c.correction(sky);
      return sum + amplitude * f * Math.cos(((c.value(sky) + u - phase) * Math.PI) / 180);
    }, 1.5 + noise * random());
    return { time, value };
  });
}

const TIDE = [
  ["M2", 1.2, 110],
  ["S2", 0.4, 140],
  ["N2", 0.25, 90],
  ["K2", 0.11, 135],
  ["K1", 0.35, 200],
  ["O1", 0.24, 185],
  ["P1", 0.11, 198],
  ["Q1", 0.05, 170],
  ["M4", 0.03, 20],
  ["MS4", 0.02, 60],
  ["M6", 0.01, 300],
];
const NAMES = [
  ...TIDE.map(([name]) => name),
  "2N2", "mu2", "nu2", "L2", "T2", "J1", "OO1", "M3", "MN4",
];

const plain = (result) => ({
  offset: result.offset,
  rms: result.rms,
  dropped: result.dropped,
  conditionNumber: result.conditionNumber,
  maxCoefficientCorrelation: result.maxCoefficientCorrelation ?? null,
  constituents: result.constituents.map(({ name, amplitude, phase, amplitudeInterval, phaseInterval, snr }) => ({
    name,
    amplitude,
    phase,
    ...(amplitudeInterval === undefined ? {} : { amplitudeInterval, phaseInterval, snr }),
  })),
});

const verdicts = (selection) =>
  selection.selection.map(({ name, kept, reason, conflict, snr }) => ({
    name,
    kept,
    reason: reason ?? null,
    conflict: conflict ?? null,
    snr: snr ?? null,
  }));

/**
 * Each catalog line's columns under each set of nodal corrections, through the predictor:
 * f·cos(V + u) at one time and f·sin(V + u) at another, which move with any change to the
 * line's argument, factor or phase correction. Null where the set refuses the line.
 */
function catalogColumns({ constituents, createTidePredictor }) {
  const [first, second] = [new Date(Date.UTC(1995, 3, 7, 5)), new Date(Date.UTC(2031, 9, 19, 17))];
  const sets = [
    ["iho", {}],
    ["schureman", { nodeCorrections: "schureman" }],
    ["foreman", { nodeCorrections: "foreman", latitude: 48 }],
  ];
  const lines = [...new Set(Object.values(constituents))].map((c) => c.name).sort();
  const level = (name, phase, time, options) => {
    try {
      return createTidePredictor([{ name, amplitude: 1, phase }], { offset: false, ...options })
        .getWaterLevelAtTime({ time }).level;
    } catch {
      return null;
    }
  };
  return Object.fromEntries(
    sets.map(([set, options]) => [
      set,
      Object.fromEntries(
        lines.map((name) => [name, [level(name, 0, first, options), level(name, 90, second, options)]]),
      ),
    ]),
  );
}


/**
 * What the predictor gives from constants such as a fit's, under each set of nodal
 * corrections: hourly levels over a day, and a fortnight's highs and lows, their times in
 * hours from its start. Consumers store scores and datums from these beside the constants.
 */
function predictions({ createTidePredictor }) {
  const constants = TIDE.map(([name, amplitude, phase]) => ({ name, amplitude, phase }));
  const start = new Date(Date.UTC(2015, 6, 1));
  const day = new Date(Date.UTC(2015, 6, 2));
  const fortnight = new Date(Date.UTC(2015, 6, 15));
  const sets = [
    ["iho", {}],
    ["schureman", { nodeCorrections: "schureman" }],
    ["foreman", { nodeCorrections: "foreman", latitude: 48 }],
  ];
  return Object.fromEntries(
    sets.map(([set, options]) => {
      const predictor = createTidePredictor(constants, { offset: false, ...options });
      return [
        set,
        {
          levels: predictor
            .getTimelinePrediction({ start, end: day, timeFidelity: 3600 })
            .map((p) => p.level),
          extremes: predictor
            .getExtremesPrediction({ start, end: fortnight })
            .map((e) => ({ hours: (e.time.getTime() - start.getTime()) / HOUR, level: e.level, high: e.high })),
        },
      ];
    }),
  );
}

/**
 * Each case: its name, the solvers it expects to answer its solves, and what it returns,
 * computed when `run` is called.
 */
export function fitVersionCases(engine) {
  const { astro, fit, selectConstituents, constituents } = engine;
  const year2015 = Date.UTC(2015, 0, 1);
  const short = record(engine, { days: 30, start: year2015, lines: TIDE.slice(0, 6), noise: 0.05, seed: 3 });
  const long = record(engine, { days: 450, start: year2015, lines: TIDE, noise: 0.2, seed: 5 });
  const exact = record(engine, { days: 450, start: year2015, lines: TIDE, noise: 0, seed: 5 });
  // Five-minute values over 90 days, fitted for lines they can't separate (K1 from P1, S1, ψ1,
  // φ1, and Sa from Ssa): enough to inflate a variance past the normal equations' limit, not
  // so far that the QR's answer turns on the last bits of each platform's arithmetic.
  const dense = record(engine, { days: 90, start: year2015, lines: TIDE, noise: 0.05, seed: 7, step: 300000 });
  const UNRESOLVED = ["M2", "S2", "K2", "N2", "K1", "P1", "O1", "Q1", "S1", "T2", "R2", "pi1", "psi1", "phi1", "M4", "Sa", "Ssa", "Mm", "MSf", "Mf"];
  // Six-hourly values at 00, 06, 12 and 18 UTC, where S2's sine column is rounding noise.
  const sixHourly = record(engine, { days: 7 * 365, start: year2015, lines: TIDE, noise: 0.05, seed: 11, step: 6 * HOUR });
  // Three-hourly values over 60 days, which alias the fastest candidates and leave many pairs unseparated.
  const sparse = long.filter((_, i) => i < 60 * 24 && i % 3 === 0);
  // One week in each nominal year: its calendar span separates K1 and P1 by
  // Rayleigh, while the sample times leave their fitted coefficients correlated.
  const seasonal = long.filter((_, i) => i % (365 * 24) < 7 * 24);
  const seasonalP1 = seasonal.map(({ time }, i) => {
    const state = astro(time);
    const c = constituents.P1;
    const { f, u } = c.correction(state);
    return {
      time,
      value: f * Math.cos(((c.value(state) + u) * Math.PI) / 180) + Math.sin(i * 1.7) * 0.05,
    };
  });
  // A year of hourly values, fitted for every catalog line the year separates from the rest.
  const year = long.slice(0, 365 * 24);
  const again = {
    name: "M2_AGAIN",
    speed: constituents.M2.speed,
    coefficients: constituents.M2.coefficients,
    members: [["M2", 1]],
  };
  const weights = long.map((_, i) => (i % 5 ? 1 : 0.25) * (i % 97 ? 1 : 0));
  const select = (samples, options) => {
    const selection = selectConstituents(samples, options);
    return { ...plain(selection.fit), selection: verdicts(selection) };
  };
  return [
    { name: "the catalog's columns", solvers: [], run: () => catalogColumns(engine) },
    { name: "a month, by the QR", solvers: ["qr"], run: () => plain(fit(short, NAMES.slice(0, 6))) },
    { name: "450 days, by the normal equations", solvers: ["normal"], run: () => plain(fit(long, NAMES)) },
    {
      name: "450 days with robust weights and intervals, by the normal equations",
      solvers: ["normal"],
      run: () => plain(fit(long, NAMES, { robust: true, confidence: true, nodeCorrections: "schureman" })),
    },
    {
      name: "450 days weighted, some samples zero",
      solvers: ["normal"],
      run: () => plain(fit(long, NAMES, { weights, robust: true, confidence: true })),
    },
    {
      name: "a year of 150 lines, by the normal equations",
      solvers: ["normal"],
      run: () => plain(fit(year, WIDE, { confidence: true, nodeCorrections: "schureman" })),
    },
    { name: "450 days of exact data, by the QR", solvers: ["normal", "qr"], run: () => plain(fit(exact, NAMES)) },
    {
      name: "90 days of lines the record can't separate, by the QR",
      solvers: ["qr"],
      run: () => plain(fit(dense, UNRESOLVED, { confidence: true })),
    },
    {
      name: "six-hourly values whose S2 sine is rounding noise, S2 dropped by the QR",
      solvers: ["qr"],
      run: () => plain(fit(sixHourly, NAMES, { dropDependent: true })),
    },
    {
      name: "a copy of M2, dropped",
      solvers: ["normal"],
      run: () => plain(fit(long, [...NAMES, "M2_AGAIN"], { definitions: [again], dropDependent: true })),
    },
    {
      name: "a selection from Foreman's candidates over 450 days",
      solvers: ["normal"],
      run: () => select(long, { robust: true, minSnr: 2 }),
    },
    {
      name: "a selection over 60 days of three-hourly values",
      solvers: ["qr"],
      run: () => select(sparse, { minSnr: 2 }),
    },
    {
      name: "a sparse selection with a coefficient-correlation cut",
      solvers: ["qr"],
      run: () =>
        select(seasonal, {
          candidates: [{ name: "K1" }, { name: "P1" }],
          minSnr: 12,
          maxCoefficientCorrelation: 0.8,
        }),
    },
    {
      name: "an unresolved sparse selection decided by candidate priority",
      solvers: ["qr"],
      run: () =>
        select(seasonalP1, {
          candidates: [{ name: "K1" }, { name: "P1" }],
          minSnr: 12,
          maxCoefficientCorrelation: 0.8,
        }),
    },
    {
      name: "a selection with a copy of M2, which the fit drops",
      solvers: ["normal", "qr"],
      run: () =>
        select(long, {
          definitions: [again],
          candidates: [...NAMES.map((name) => ({ name })), { name: "M2_AGAIN", comparison: "K1" }],
          minSnr: 2,
        }),
    },
    {
      name: "a selection with Foreman's corrections, on his lines",
      solvers: ["normal"],
      run: () => select(long, { nodeCorrections: "foreman", latitude: 48, minSnr: 2 }),
    },
    {
      name: "450 days with Foreman's corrections, yearly",
      solvers: ["qr"],
      run: () =>
        plain(fit(long, NAMES.filter((n) => n !== "M3"), { nodeCorrections: "foreman", latitude: 48, nodal: "yearly" })),
    },
    {
      name: "450 days with Schureman's corrections and M1, yearly",
      solvers: ["qr"],
      run: () => plain(fit(long, ["M1", ...NAMES.slice(0, 18)], { nodeCorrections: "schureman", nodal: "yearly" })),
    },
    {
      name: "predictions from fitted constants",
      solvers: [],
      run: () => predictions(engine),
    },
    {
      name: "a selection at the defaults",
      solvers: ["normal"],
      run: () => select(long, {}),
    },
  ];
}

/**
 * 150 catalog lines below 0.5 cycles an hour that a year separates from each other and
 * from zero: the slowest such lines when the fixture was written, named so that a line
 * the catalog gains doesn't change the case.
 */
const WIDE = ["Ssa", "MSm", "Mm", "MSf", "Mf", "Snu2", "SN", "Mfm", "2SM", "MSqm", "Mqm", "2SMN", "ALP1", "NJ1", "nuJ1", "NK1", "rho1", "O1", "MP1", "BET1", "M1B", "LP1", "pi1", "S1", "RP1", "lambdaO1", "J1", "2PO1", "SO1", "OO1", "ups1", "2MN2S2", "3M(SK)2", "3MS2", "OQ2", "MNS2", "MnuS2", "2MS2K2", "2MK2", "mu2", "SNK2", "3N2", "NB2", "MKL2S2", "MSK2", "M2", "MKS2", "M2(KS)2", "2SN(MK)2", "lambda2", "L2", "2SK2", "S2", "K2", "MSnu2", "MSN2", "eta2", "2KM(SN)2", "2SM2", "2MS2N2", "2Snu2", "2SN2", "SKN2", "3S2M2", "2SK2M2", "MQ3", "MO3", "2MP3", "M3", "SO3", "MK3", "NSO3", "2MQ3", "SP3", "SK3", "K3", "2SO3", "4MS4", "2MNK4", "2MNS4", "2MnuS4", "3MK4", "3MS4", "MSNK4", "MN4", "Mnu4", "2MSK4", "M4", "2MKS4", "SN4", "3MN4", "2SMK4", "MS4", "MK4", "2SNM4", "SL4", "2MKN4", "ST4", "SK4", "K4", "3SM4", "2SKM4", "MNO5", "2NKMS5", "2MO5", "3MP5", "NSO5", "M5", "MSO5", "3MO5", "NSK5", "3MQ5", "MSP5", "MSK5", "3KM5", "2SP5", "2SK5", "(SK)K5", "2(MN)K6", "5MKS6", "5M2S6", "3MNK6", "3MNS6", "3MnuS6", "4MK6", "4MS6", "2MSNK6", "2MN6", "2Mnu6", "3MSK6", "M6", "3MKS6", "MTN6", "2ML6", "MKnu6", "2(MS)K6", "2MS6", "2MK6", "2SN6", "MSL6", "3MKN6", "MST6", "MSK6", "2KM6", "2MSTN6", "2MSKN6", "S6", "2MNO7", "4MK7", "MNSO7"];

const ANGLES = new Set(["phase"]);
const RELATIVE = new Set(["snr", "conditionNumber", "correlation"]);
const DEGREES = new Set(["phaseInterval"]);

/**
 * Where `actual`'s cases differ from `expected`'s past the tolerances, one line each,
 * matched by name. `added` names the cases, and the entries of a case such as a catalog
 * line, that `expected` lacks, and `removed` the cases `actual` lacks; neither is a change
 * to a result.
 */
export function fitVersionDifferences(expected, actual) {
  const differences = [];
  const added = [];
  const walk = (a, b, path, key) => {
    if (typeof a === "number" && typeof b === "number") {
      const d = ANGLES.has(key) ? Math.abs(((a - b + 540) % 360) - 180) : Math.abs(a - b);
      const limit =
        ANGLES.has(key) || DEGREES.has(key)
          ? tolerances.phase
          : RELATIVE.has(key)
            ? (key === "conditionNumber"
                ? tolerances.conditionNumber
                : key === "correlation"
                  ? tolerances.coefficientCorrelation
                  : tolerances.snr) * Math.max(Math.abs(a), 1)
            : tolerances.amplitude;
      if (!(d <= limit) && a !== b) differences.push(`${path}: ${a} → ${b}`);
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) differences.push(`${path}: ${a.length} entries → ${b.length}`);
      else a.forEach((x, i) => walk(x, b[i], `${path}[${b[i]?.name ?? i}]`, key));
      return;
    }
    if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      // The phase of a line fitted at no amplitude is the angle of rounding residue.
      const empty = (x) => typeof x.amplitude === "number" && Math.abs(x.amplitude) <= tolerances.amplitude;
      const noise = empty(a) && empty(b);
      for (const k of Object.keys(a)) if (!(noise && k === "phase")) walk(a[k], b[k], `${path}.${k}`, k);
      for (const k of Object.keys(b)) if (!Object.hasOwn(a, k)) added.push(`${path}.${k}`);
      return;
    }
    if (a !== b) differences.push(`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  };
  const byName = new Map(actual.map((c) => [c.name, c]));
  const removed = [];
  for (const c of expected) {
    const now = byName.get(c.name);
    if (now) walk(c.result, now.result, c.name, "");
    else removed.push(c.name);
  }
  const names = new Set(expected.map((c) => c.name));
  added.push(...actual.filter((c) => !names.has(c.name)).map((c) => c.name));
  return { differences, added, removed };
}

/**
 * `recorded` with what `current` adds beside it: new keys of objects, element by element
 * through arrays of the same length. Everything `recorded` has keeps its recorded value.
 */
export function mergeRecorded(recorded, current) {
  if (Array.isArray(recorded) && Array.isArray(current))
    return recorded.length === current.length
      ? recorded.map((x, i) => mergeRecorded(x, current[i]))
      : recorded;
  if (recorded && current && typeof recorded === "object" && typeof current === "object")
    return Object.fromEntries(
      Object.keys(current)
        .map((k) => [k, Object.hasOwn(recorded, k) ? mergeRecorded(recorded[k], current[k]) : current[k]]),
    );
  return recorded;
}
