// The records `fixtures/fit-version.json` holds results of, built the same way by its
// generator and by the engine's test, so the test sees when `fit` or `selectConstituents`
// moves. They take each path the fit has: the QR for a small fit, for exact data and for
// columns near dependent; the normal equations for long ones, plain, robust and weighted; a
// dropped copy of a constituent; selections whose verdicts include each reason; and
// Foreman's corrections with yearly nodal terms.

/** Tolerances a result keeps from the fixture's while `fitVersion` stays the same. */
export const tolerances = { amplitude: 1e-9, phase: 1e-6, snr: 1e-6 };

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

/** Each case's name and what the engine returns for it now. */
export function fitVersionCases(engine) {
  const { fit, selectConstituents, constituents } = engine;
  const year2015 = Date.UTC(2015, 0, 1);
  const short = record(engine, { days: 30, start: year2015, lines: TIDE.slice(0, 6), noise: 0.05, seed: 3 });
  const long = record(engine, { days: 450, start: year2015, lines: TIDE, noise: 0.2, seed: 5 });
  const exact = record(engine, { days: 450, start: year2015, lines: TIDE, noise: 0, seed: 5 });
  // Two-minute values over 40 days, fitted for lines they can't separate: K1 from P1, S1, ψ1, φ1, and Sa from Ssa.
  const dense = record(engine, { days: 40, start: year2015, lines: TIDE, noise: 0.05, seed: 7, step: 120000 });
  const UNRESOLVED = ["M2", "S2", "K2", "N2", "K1", "P1", "O1", "Q1", "S1", "T2", "R2", "pi1", "psi1", "phi1", "M4", "Sa", "Ssa", "Mm", "MSf", "Mf"];
  // Three-hourly values over 60 days, which alias the fastest candidates and leave many pairs unseparated.
  const sparse = long.filter((_, i) => i < 60 * 24 && i % 3 === 0);
  const again = {
    name: "M2_AGAIN",
    speed: constituents.M2.speed,
    coefficients: constituents.M2.coefficients,
    members: [["M2", 1]],
  };
  const weights = long.map((_, i) => (i % 5 ? 1 : 0.25) * (i % 97 ? 1 : 0));
  const selection = selectConstituents(long, { robust: true, minSnr: 2 });
  const shortSelection = selectConstituents(sparse, { minSnr: 2 });
  return [
    { name: "a month, by the QR", result: plain(fit(short, NAMES.slice(0, 6))) },
    { name: "450 days, by the normal equations", result: plain(fit(long, NAMES)) },
    {
      name: "450 days with robust weights and intervals, by the normal equations",
      result: plain(fit(long, NAMES, { robust: true, confidence: true, nodeCorrections: "schureman" })),
    },
    {
      name: "450 days weighted, some samples zero",
      result: plain(fit(long, NAMES, { weights, robust: true, confidence: true })),
    },
    { name: "450 days of exact data, by the QR", result: plain(fit(exact, NAMES)) },
    {
      name: "40 days of lines the record can't separate, by the QR",
      result: plain(fit(dense, UNRESOLVED, { confidence: true })),
    },
    {
      name: "a copy of M2, dropped",
      result: plain(fit(long, [...NAMES, "M2_AGAIN"], { definitions: [again], dropDependent: true })),
    },
    {
      name: "a selection from Foreman's candidates over 450 days",
      result: { ...plain(selection.fit), selection: verdicts(selection) },
    },
    {
      name: "a selection over 60 days of three-hourly values",
      result: { ...plain(shortSelection.fit), selection: verdicts(shortSelection) },
    },
    {
      name: "450 days with Foreman's corrections, yearly",
      result: plain(
        fit(long, NAMES.filter((n) => n !== "M3"), { nodeCorrections: "foreman", latitude: 48, nodal: "yearly" }),
      ),
    },
  ];
}

/** Where `actual` differs from `expected` past the tolerances, one line each; empty where it doesn't. */
export function fitVersionDifferences(expected, actual) {
  const out = [];
  const walk = (a, b, path, key) => {
    if (typeof a === "number" && typeof b === "number") {
      const limit =
        key === "phase" || key === "phaseInterval"
          ? null
          : key === "snr"
            ? tolerances.snr * Math.max(Math.abs(a), 1)
            : tolerances.amplitude;
      const d =
        limit === null ? Math.abs(((a - b + 540) % 360) - 180) : Math.abs(a - b);
      if (!(d <= (limit ?? tolerances.phase)) && !(a === b)) out.push(`${path}: ${a} → ${b}`);
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) out.push(`${path}: ${a.length} entries → ${b.length}`);
      else a.forEach((x, i) => walk(x, b[i], `${path}[${b[i]?.name ?? i}]`, key));
      return;
    }
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], `${path}.${k}`, k);
      return;
    }
    if (a !== b) out.push(`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  };
  walk(expected, actual, "", "");
  return out;
}
