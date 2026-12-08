import { describe, expect, test } from "vitest";
import {
  astro,
  constituents,
  fit,
  type FittedConstituent,
  type HarmonicConstituent,
  type HarmonicSample,
} from "../src/index.js";
import { fitLimits } from "../src/fit.js";

const truth = [
  { name: "M2", amplitude: 1.2, phase: 40 },
  { name: "S2", amplitude: 0.4, phase: 80 },
  { name: "N2", amplitude: 0.25, phase: 20 },
  { name: "K1", amplitude: 0.35, phase: 200 },
  { name: "O1", amplitude: 0.25, phase: 180 },
  { name: "M4", amplitude: 0.05, phase: 300 },
];
const names = truth.map(({ name }) => name);
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * One fit's twelve estimates all land inside their 95% intervals only about
 * half the time, so a single fit is held to three standard deviations
 * (99.7%), and `coverage` checks the 95% rate over many noise draws.
 */
const expectWithinIntervals = (
  fitted: readonly FittedConstituent[],
  expected: readonly HarmonicConstituent[],
) =>
  fitted.forEach((c, i) => {
    const bound = 3 / 1.96;
    expect(Math.abs(c.amplitude - expected[i].amplitude)).toBeLessThanOrEqual(
      bound * c.amplitudeInterval!,
    );
    expect(angleDiff(c.phase, expected[i].phase)).toBeLessThanOrEqual(bound * c.phaseInterval!);
  });

const tide = (time: Date) => {
  const state = astro(time);
  return truth.reduce((height, { name, amplitude, phase }) => {
    const c = constituents[name];
    const { f, u } = c.correction(state);
    return height + amplitude * f * Math.cos(((c.value(state) + u - phase) * Math.PI) / 180);
  }, 0.5);
};

// Seeded so every run sees the same noise.
const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gaussian = (next: () => number) => () =>
  Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());

const hourly = (days: number, start = Date.UTC(2015, 0, 1)) =>
  Array.from({ length: days * 24 }, (_, i) => new Date(start + i * 3600000));
const days60 = hourly(60);
const clean60 = days60.map(tide);

/** Hourly synthetic tide plus AR(1) noise: φ = 0 is white, φ near 1 is red. */
const noisy = (seed: number, sigma: number, phi = 0): HarmonicSample[] => {
  const noise = gaussian(random(seed));
  let level = 0;
  return days60.map((time, i) => {
    level = phi * level + sigma * noise();
    return { time, value: clean60[i] + level };
  });
};

const coverage = (phi: number) => {
  const trials = 60;
  let inside = 0;
  for (let seed = 1; seed <= trials; seed++) {
    const result = fit(noisy(seed, 0.1, phi), names, { confidence: true });
    result.constituents.forEach((c, i) => {
      if (Math.abs(c.amplitude - truth[i].amplitude) <= c.amplitudeInterval!) inside++;
      if (angleDiff(c.phase, truth[i].phase) <= c.phaseInterval!) inside++;
    });
  }
  return inside / (trials * names.length * 2);
};

const samples60 = () => noisy(9, 0.1);

describe("fit design diagnostics", () => {
  test("reports X rather than XᵀX and excludes the offset from pair correlations", () => {
    const samples = Array.from({ length: 2 * 7 * 24 }, (_, i) => {
      const year = Math.floor(i / (7 * 24));
      const hour = i % (7 * 24);
      const time = new Date(Date.UTC(2000, 0, 1) + (year * 365 * 24 + hour) * 3600000);
      return { time, value: tide(time) + 0.05 * Math.sin(i * 1.7) };
    });
    const result = fit(samples, ["K1", "P1"]);
    // The condition number of X is about 28; XᵀX's would be its square.
    expect(result.conditionNumber).toBeGreaterThan(20);
    expect(result.conditionNumber).toBeLessThan(40);
    expect(result.maxCoefficientCorrelation?.constituents).toEqual(["K1", "P1"]);
    expect(result.maxCoefficientCorrelation!.correlation).toBeGreaterThan(0.9);

    const offset = fit(samples, []);
    expect(offset.conditionNumber).toBe(1);
    expect(offset.maxCoefficientCorrelation).toBeUndefined();
  });

  test("uses the final weighted design at the actual sample times", () => {
    const samples = samples60();
    const weights = samples.map((_, i) => (i % 5 === 0 ? 0 : 1));
    const weighted = fit(samples, names, { weights });
    const removed = fit(
      samples.filter((_, i) => weights[i] > 0),
      names,
    );
    expect(weighted.conditionNumber).toBeCloseTo(removed.conditionNumber, 12);
    expect(weighted.maxCoefficientCorrelation?.constituents).toEqual(
      removed.maxCoefficientCorrelation?.constituents,
    );
    expect(weighted.maxCoefficientCorrelation!.correlation).toBeCloseTo(
      removed.maxCoefficientCorrelation!.correlation,
      12,
    );
  });

  test("keeps correlations and condition numbers invariant when all weights are rescaled", () => {
    const samples = Array.from({ length: 100 }, (_, i) => ({
      time: new Date(Date.UTC(2000, 0, 1) + i * 3600000),
      value: tide(new Date(Date.UTC(2000, 0, 1) + i * 3600000)),
    }));
    const baseline = fit(samples, ["M2", "S2"]);
    for (const scale of [1e-320, 1e-300, 1e-200, 1e200, 1e300]) {
      const scaled = fit(samples, ["M2", "S2"], { weights: samples.map(() => scale) });
      expect(scaled.conditionNumber).toBeCloseTo(baseline.conditionNumber, 11);
      expect(scaled.maxCoefficientCorrelation?.constituents).toEqual(
        baseline.maxCoefficientCorrelation?.constituents,
      );
      expect(scaled.maxCoefficientCorrelation!.correlation).toBeCloseTo(
        baseline.maxCoefficientCorrelation!.correlation,
        12,
      );
    }
  });

  test("keeps robust fits invariant under an extreme common weight scale", () => {
    const samples = Array.from({ length: 720 }, (_, i) => ({
      time: new Date(Date.UTC(2024, 0, 1) + i * 3600000),
      value: 1e10 * (Math.sin(i * 0.51) + (i === 100 ? 10 : 0)),
    }));
    const baseline = fit(samples, ["M2", "S2"], { robust: true });
    const scaled = fit(samples, ["M2", "S2"], {
      robust: true,
      weights: samples.map(() => 1e290),
    });
    expect(scaled.conditionNumber).toBeCloseTo(baseline.conditionNumber, 12);
    expect(scaled.maxCoefficientCorrelation?.constituents).toEqual(
      baseline.maxCoefficientCorrelation?.constituents,
    );
    expect(scaled.maxCoefficientCorrelation!.correlation).toBeCloseTo(
      baseline.maxCoefficientCorrelation!.correlation,
      12,
    );
  });

  test("preserves positive observations across an extreme mixed weight range", () => {
    const samples = [
      { time: new Date(Date.UTC(2024, 0, 1)), value: 0 },
      { time: new Date(Date.UTC(2024, 0, 1, 1)), value: 1 },
    ];
    const result = fit(samples, [], { weights: [1e100, 1e-240] });
    expect(result.offset).toBe(0);
    expect(result.rms / 1e-170).toBeCloseTo(1, 12);
  });

  test("keeps finite extreme responses representable after weight normalization", () => {
    const result = fit(
      [
        { time: new Date(Date.UTC(2024, 0, 1)), value: 1e308 },
        { time: new Date(Date.UTC(2024, 0, 1, 1)), value: 1e308 },
      ],
      [],
      { weights: [1e-200, 1e-200] },
    );
    expect(result.offset / 1e308).toBeCloseTo(1, 12);
    expect(result.rms / 1e308).toBeLessThan(1e-14);
  });

  test("preserves weighted small responses beside an extreme low-weight response", () => {
    const result = fit(
      [
        { time: new Date(Date.UTC(2024, 0, 1)), value: 1e-110 },
        { time: new Date(Date.UTC(2024, 0, 1, 1)), value: 1e-110 },
        { time: new Date(Date.UTC(2024, 0, 1, 2)), value: 1e230 },
      ],
      [],
      { weights: [1e100, 1e100, Number.MIN_VALUE] },
    );
    expect(result.offset / 1e-110).toBeCloseTo(1, 12);
  });

  test("keeps a maximum finite constant under unequal weights", () => {
    const result = fit(
      [
        { time: new Date(Date.UTC(2024, 0, 1)), value: Number.MAX_VALUE },
        { time: new Date(Date.UTC(2024, 0, 1, 1)), value: Number.MAX_VALUE },
      ],
      [],
      { weights: [0.1, 0.5] },
    );
    expect(Number.isFinite(result.offset)).toBe(true);
    expect(result.offset / Number.MAX_VALUE).toBeCloseTo(1, 12);
    expect(result.rms / Number.MAX_VALUE).toBeLessThan(1e-14);
  });

  test("keeps a near-maximum constant under uniformly tiny weights", () => {
    const value = Number.MAX_VALUE * 0.9999999999999999;
    const result = fit(
      [
        { time: new Date(Date.UTC(2024, 0, 1)), value },
        { time: new Date(Date.UTC(2024, 0, 1, 1)), value },
      ],
      [],
      { weights: [1e-200, 1e-200] },
    );
    expect(Number.isFinite(result.offset)).toBe(true);
    expect(result.offset / value).toBeCloseTo(1, 12);
  });

  test("keeps every positive-weight observation under an extreme value and weight range", () => {
    const result = fit(
      [
        { time: new Date(0), value: 1e308 },
        { time: new Date(1), value: 0 },
      ],
      [],
      { weights: [1e308, Number.MIN_VALUE] },
    );
    expect(result.offset / 1e308).toBeCloseTo(1, 12);
    expect(result.rms).toBeGreaterThan(0);
    expect(Number.isFinite(result.rms)).toBe(true);
  });

  test("preserves distinct minimum weights beside a maximum weight", () => {
    const result = fit(
      [
        { time: new Date(0), value: 1e308 },
        { time: new Date(1), value: 1e308 },
        { time: new Date(2), value: 0 },
      ],
      [],
      { weights: [1e308, Number.MIN_VALUE, 2 * Number.MIN_VALUE] },
    );
    expect(result.rms).toBeCloseTo(3.143455569405258e-8, 12);
  });

  test("preserves orthogonal response components across the finite exponent range", () => {
    const result = fit(
      [
        { time: new Date(Date.UTC(2000, 0, 1)), value: 1e308 },
        { time: new Date(Date.UTC(2000, 0, 1, 6)), value: 1e-110 },
        { time: new Date(Date.UTC(2000, 0, 1, 18)), value: -1e-110 },
      ],
      ["S1"],
    );
    expect(result.constituents[0].amplitude / 1e308).toBeCloseTo(1, 12);
    expect(Number.isFinite(result.offset)).toBe(true);
  });

  test("keeps confidence diagnostics finite for an extreme finite amplitude", () => {
    const noise = [1, -1, 0.5, -0.5, -0.75, 0.75, -0.25, 0.25];
    const result = fit(
      Array.from({ length: 12 }, (_, i) => ({
        time: new Date(Date.UTC(2000, 0, 1) + i * 3600000),
        value:
          8e307 * Math.cos((i * constituents.M2.speed * Math.PI) / 180) +
          noise[i % noise.length] * 1e292,
      })),
      ["M2"],
      { confidence: true },
    );
    expect(Number.isFinite(result.constituents[0].amplitudeInterval)).toBe(true);
    expect(Number.isFinite(result.constituents[0].phaseInterval)).toBe(true);
    expect(Number.isFinite(result.constituents[0].snr)).toBe(true);
  });

  test("reports the same diagnostics from QR and normal-equation solves", () => {
    const samples = samples60();
    const saved = fitLimits.normalLeastWork;
    try {
      fitLimits.normalLeastWork = Infinity;
      const qr = fit(samples, names);
      fitLimits.normalLeastWork = 0;
      const normal = fit(samples, names);
      expect(normal.conditionNumber).toBeCloseTo(qr.conditionNumber, 9);
      expect(normal.maxCoefficientCorrelation?.constituents).toEqual(
        qr.maxCoefficientCorrelation?.constituents,
      );
      expect(normal.maxCoefficientCorrelation!.correlation).toBeCloseTo(
        qr.maxCoefficientCorrelation!.correlation,
        10,
      );
    } finally {
      fitLimits.normalLeastWork = saved;
    }
  });
});

describe("fit weights", () => {
  const samples = noisy(1, 0.1);

  test("a weight of two counts a sample twice", () => {
    const weights = samples.map((_, i) => (i % 3 ? 1 : 2));
    const weighted = fit(samples, names, { weights });
    const repeated = fit(
      samples.flatMap((s, i) => (i % 3 ? [s] : [s, s])),
      names,
    );
    expect(weighted.offset).toBeCloseTo(repeated.offset, 10);
    expect(weighted.rms).toBeCloseTo(repeated.rms, 10);
    weighted.constituents.forEach((c, i) => {
      expect(c.amplitude).toBeCloseTo(repeated.constituents[i].amplitude, 10);
      expect(angleDiff(c.phase, repeated.constituents[i].phase)).toBeLessThan(1e-8);
    });
  });

  test("a zero weight leaves even an extreme sample out", () => {
    const spiked = samples.map((s, i) => (i === 100 ? { ...s, value: 1e308 } : s));
    const weights = samples.map((_, i) => (i === 100 ? 0 : 1));
    const weighted = fit(spiked, names, { weights, confidence: true });
    const removed = fit(
      samples.filter((_, i) => i !== 100),
      names,
      { confidence: true },
    );
    expect(weighted.offset).toBeCloseTo(removed.offset, 10);
    weighted.constituents.forEach((c, i) => {
      expect(c.amplitude).toBeCloseTo(removed.constituents[i].amplitude, 10);
      expect(c.snr).toBeCloseTo(removed.constituents[i].snr!, 6);
    });
  });

  test("zero weights leave samples out of the intervals and the span", () => {
    const masked = samples.map((_, i) => (i >= 240 && i < 600 ? 0 : i < 1080 ? 1 : 0));
    const weighted = fit(samples, names, { weights: masked, confidence: true });
    const removed = fit(
      samples.filter((_, i) => masked[i] > 0),
      names,
      { confidence: true },
    );
    weighted.constituents.forEach((c, i) => {
      expect(c.snr).toBeCloseTo(removed.constituents[i].snr!, 6);
      expect(c.amplitudeInterval).toBeCloseTo(removed.constituents[i].amplitudeInterval!, 10);
    });
    expect(weighted.unseparable).toEqual(removed.unseparable);
  });

  test("count only weighted samples toward the record's size and span", () => {
    const three = samples.map((_, i) => (i < 3 ? 1 : 0));
    expect(() => fit(samples, ["M2", "S2"], { weights: three, dropDependent: true })).toThrow(
      "invalidSamples",
    );
    const instant = samples.map((_, i) => (i === 5 ? 1 : 0));
    expect(() => fit(samples, [], { weights: instant })).toThrow("invalidSamples");
  });

  test.each([
    [[1, 1]],
    [samples.map((_, i) => (i ? 1 : -1))],
    [samples.map((_, i) => (i ? 1 : NaN))],
    [samples.map((_, i) => (i ? 1 : Infinity))],
    [samples.map(() => 0)],
    [
      Object.assign(new Array<number>(samples.length).fill(1), {
        length: samples.length + 1,
      }).slice(1),
    ],
  ])("rejects invalid weights %#", (weights) => {
    expect(() => fit(samples, names, { weights })).toThrow("invalidWeights");
  });
});

describe("robust fit", () => {
  // One sample in fifty is a 1 m surge the QC missed.
  const surge = random(7);
  const samples = noisy(2, 0.05).map((s) => (surge() < 0.02 ? { ...s, value: s.value + 1 } : s));

  test("recovers constants that spikes pull an ordinary fit away from", () => {
    const ordinary = fit(samples, names, { confidence: true });
    const robust = fit(samples, names, { robust: true, confidence: true });
    expect(Math.abs(ordinary.offset - 0.5)).toBeGreaterThan(0.015);
    expect(Math.abs(robust.offset - 0.5)).toBeLessThan(0.005);
    expectWithinIntervals(robust.constituents, truth);
    expect(robust.constituents[0].amplitudeInterval).toBeLessThan(
      ordinary.constituents[0].amplitudeInterval!,
    );
  });

  test("keeps the caller's weights", () => {
    const weights = samples.map((_, i) => (i < 720 ? 1 : 0));
    const result = fit(samples, names, { robust: true, weights });
    const firstHalf = fit(samples.slice(0, 720), names, { robust: true });
    expect(result.offset).toBeCloseTo(firstHalf.offset, 8);
  });

  test("keeps an overflowing zero-weight residual out of robust weights", () => {
    const values = [-1e308, -1.1e308, -0.9e308, -1.2e308, Number.MAX_VALUE];
    const result = fit(
      values.map((value, i) => ({ time: new Date(i * 3600000), value })),
      [],
      { robust: true, weights: [1, 1, 1, 1, 0] },
    );
    expect(Number.isFinite(result.rms)).toBe(true);
    expect(result.rms / 1.0850292082171477e307).toBeCloseTo(1, 12);
  });

  test("uses a scale-safe stopping test for extreme finite residuals", () => {
    const ordinary = Array.from({ length: 720 }, (_, i) => ({
      time: new Date(Date.UTC(2024, 0, 1) + i * 3600000),
      value: Math.sin(i * 0.51) + (i === 100 ? 10 : 0),
    }));
    const baseline = fit(ordinary, [], { robust: true });
    const scaled = fit(
      ordinary.map((sample) => ({ ...sample, value: sample.value * 1e154 })),
      [],
      { robust: true, weights: ordinary.map(() => 1e-100) },
    );
    expect(scaled.offset / 1e154).toBeCloseTo(baseline.offset, 12);
  });

  test("stops when most samples fit exactly", () => {
    const values = [0, 0, 0, 0, 10];
    const result = fit(
      values.map((value, i) => ({ time: new Date(i * 3600000), value })),
      [],
      { robust: true },
    );
    expect(result.offset).toBeCloseTo(2, 12);
  });
});

describe("rank-deficient fits", () => {
  const samples = noisy(3, 0.05);

  test("drop the later of two constituents on one line", () => {
    const result = fit(samples, ["M2", "MSf", "MSo"], { dropDependent: true });
    expect(result.dropped).toEqual(["MSo"]);
    expect(result.constituents.map((c) => c.name)).toEqual(["M2", "MSf"]);
  });

  test("drop a constituent that repeats the offset", () => {
    const result = fit(samples, [...names, "Z0"], { dropDependent: true, confidence: true });
    expect(result.dropped).toEqual(["Z0"]);
    expect(result.constituents.map((c) => c.name)).toEqual(names);
    expect(result.offset).toBeCloseTo(0.5, 2);
  });

  test("still throw without dropDependent", () => {
    expect(() => fit(samples, ["MSf", "MSo"])).toThrow("rankDeficient");
    expect(fit(samples, names).dropped).toEqual([]);
  });
});

describe("confidence intervals", () => {
  test.each([
    ["white", 0],
    ["red", 0.95],
  ])(
    "cover the true constants 95%% of the time under %s noise",
    (_, phi) => {
      const rate = coverage(phi);
      expect(rate).toBeGreaterThan(0.9);
      expect(rate).toBeLessThan(0.99);
    },
    30_000,
  );

  test("need more samples than parameters", () => {
    const three = days60.slice(0, 3).map((time, i) => ({ time, value: clean60[i] }));
    expect(() => fit(three, ["M2"], { confidence: true })).toThrow("invalidSamples");
    const weights = samples60().map((_, i) => (i < 3 ? 1 : 0));
    expect(() => fit(samples60(), ["M2"], { weights, confidence: true })).toThrow("invalidSamples");
  });

  test("widen where the residual spectrum is red", () => {
    const white = fit(noisy(4, 0.1), names, { confidence: true }).constituents;
    // AR(1) with φ = 0.95 and this innovation has about the same variance, mostly at low frequency.
    const red = fit(noisy(4, 0.1 * Math.sqrt(1 - 0.95 ** 2), 0.95), names, {
      confidence: true,
    }).constituents;
    const byName = (list: typeof white, name: string) => list.find((c) => c.name === name)!;
    // Diurnal noise rises much more than quarter-diurnal.
    expect(
      byName(red, "K1").amplitudeInterval! / byName(white, "K1").amplitudeInterval!,
    ).toBeGreaterThan(
      2 * (byName(red, "M4").amplitudeInterval! / byName(white, "M4").amplitudeInterval!),
    );
  });

  test("give SNR as amplitude squared over its variance", () => {
    const [m2] = fit(noisy(5, 0.1), names, { confidence: true }).constituents;
    expect(m2.snr).toBeCloseTo((m2.amplitude / (m2.amplitudeInterval! / 1.96)) ** 2, 6);
    expect(m2.snr).toBeGreaterThan(1000);
  });

  test("recover a multi-year record's constants within their intervals", () => {
    const noise = gaussian(random(6));
    const samples = hourly(730, Date.UTC(2018, 0, 1)).map((time) => ({
      time,
      value: tide(time) + 0.1 * noise(),
    }));
    const result = fit(samples, names, { confidence: true, robust: true });
    expectWithinIntervals(result.constituents, truth);
  }, 30_000);

  test("count a band with no frequencies to average, or no residual, as white", () => {
    const samples = hourly(2).map((time) => ({ time, value: tide(time) }));
    const result = fit(samples, ["M2", "K1"], { confidence: true });
    expect(result.constituents.every((c) => Number.isFinite(c.amplitudeInterval))).toBe(true);
    const flat = fit(
      [0, 1, 2].map((i) => ({ time: new Date(i * 3600000), value: 3 })),
      [],
      { confidence: true },
    );
    expect(flat.rms).toBe(0);
  });
});
