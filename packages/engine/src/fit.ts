import { astro, type AstroData } from "./tidal-astronomy.js";
import { yearlyEpoch } from "./yearly-epoch.js";
import { constituentModels } from "./constituents/index.js";
import type { Constituent, ConstituentDefinition } from "./constituents/types.js";
import type { NodalCorrection } from "./node-corrections/types.js";
import type { HarmonicConstituent } from "./harmonics/index.js";
import {
  checkForemanLine,
  correctionsFor,
  type NodeCorrections,
} from "./node-corrections/resolve.js";

export interface HarmonicSample {
  time: Date;
  value: number;
}

export interface FittedConstituent extends HarmonicConstituent {
  /** Half-width of the 95% confidence interval for `amplitude`, with `confidence`. */
  amplitudeInterval?: number;
  /** Half-width of the 95% confidence interval for `phase`, in degrees, with `confidence`. */
  phaseInterval?: number;
  /** Signal-to-noise ratio: amplitude squared over its variance, with `confidence`. */
  snr?: number;
}

export interface HarmonicFit {
  constituents: FittedConstituent[];
  offset: number;
  /** Root mean square residual, weighted by the weights of the final solve, robust weights included. */
  rms: number;
  unseparable: { constituents: [string, string]; requiredDays: number }[];
  /** Names left out with `dropDependent`, because the record can't tell them from names before them. */
  dropped: string[];
  /** Condition number of the final weighted design matrix X, not of XᵀX. */
  conditionNumber: number;
  /** Largest absolute correlation between coefficients of two estimated constituents. */
  maxCoefficientCorrelation?: {
    correlation: number;
    constituents: [string, string];
  };
}

export interface FitOptions {
  /** Constituents to add to the catalog, or to replace catalog entries of the same name. */
  definitions?: readonly ConstituentDefinition[];
  /**
   * A nonnegative reliability weight for each sample, in sample order, scaling
   * its influence on the estimates. A zero weight leaves the sample out.
   */
  weights?: readonly number[];
  /**
   * Downweight outliers by iteratively reweighted least squares with Cauchy
   * weights, as UTide does by default (Codiga 2011, §II.B.1).
   */
  robust?: boolean;
  /**
   * Leave out a constituent the record can't separate from the names before
   * it, and list it in `dropped`, rather than throw `rankDeficient`. Pass
   * names in priority order, so the weaker of a pair is the one dropped.
   */
  dropDependent?: boolean;
  /**
   * Add 95% confidence intervals and SNR to each constituent, from the
   * residual spectrum in its frequency band (Pawlowicz, Beardsley and Lentz 2002).
   * Needs more weighted samples than fitted parameters.
   */
  confidence?: boolean;
  /** Nodal correction formulas. Foreman's take the site's `latitude`. Defaults to IHO's. */
  nodeCorrections?: NodeCorrections;
  /** Degrees north, for Foreman's corrections. */
  latitude?: number;
  /**
   * When f, u and the argument are evaluated. `exact` evaluates them at each sample.
   * `yearly` takes the argument at the start of each UTC calendar year, advanced at
   * the constituent's speed, and f and u at July 2, as NOAA analyzes a year of
   * observations (Parker 2007, Tidal Analysis and Prediction, pp. 41 and 94).
   */
  nodal?: "exact" | "yearly";
  /**
   * The most a fit keeps of its design rows between passes, in bytes, so
   * later passes don't compute them again: a fit with `robust` or
   * `confidence`, or one large enough for the normal equations, keeps them.
   * Rows past it are computed on each pass. The memory is outside the
   * JavaScript heap. Defaults to 256 MiB; 0 keeps none.
   */
  rowCacheBytes?: number;
}

/**
 * The version of what `fit` and `selectConstituents` return, and of what the
 * predictors give from fitted constants, which a consumer stores scores and
 * datums from beside them. It is raised by a change that moves a fit's
 * constants, offset, RMS, intervals, SNR, dropped names, condition number or
 * coefficient correlations, a selection's verdicts, or a prediction's levels or extremes, past the tolerances in
 * `fixtures/fit-version.json` on its cases, or that is meant to change any of
 * them elsewhere, and by no other, so a consumer that stores fits refits when
 * it changes and needn't on any other release. A change within the
 * tolerances can still flip a decision made at a threshold, such as an SNR at
 * the cut or a robust fit's stopping test, for a fit that sits within
 * rounding of it. `test/fit-version.test.ts` fails when the cases move and it
 * wasn't raised.
 */
export const fitVersion = 2;

const radians = Math.PI / 180;
// UTide's defaults for its Cauchy weight function and for stopping (robustfit.py).
const ROBUST_TUNE = 2.385;
const ROBUST_TOLERANCE = 0.001;
const ROBUST_ITERATIONS = 50;
// UTide's bands for the residual spectrum, in cycles per hour (periodogram.py).
const BANDS: readonly [number, number][] = [
  [0.0001, 0.00417],
  [0.03192, 0.04859],
  [0.07218, 0.08884],
  [0.11243, 0.1291],
  [0.15269, 0.16936],
  [0.19295, 0.20961],
  [0.2332, 0.251],
  [0.26, 0.29],
  [0.3, 0.5],
];
// Most frequencies averaged in each band, as UTide caps its Lomb-Scargle grid.
const BAND_FREQUENCIES = 100;

/** Fit an offset and caller-selected harmonics. */
export function fit(
  samples: readonly HarmonicSample[],
  names: readonly string[],
  {
    definitions,
    weights,
    robust = false,
    dropDependent = false,
    confidence = false,
    nodeCorrections,
    latitude,
    nodal = "exact",
    rowCacheBytes = ROW_CACHE_BYTES,
  }: FitOptions = {},
): HarmonicFit {
  const fundamentals = correctionsFor(nodeCorrections, latitude);
  if (nodal !== "exact" && nodal !== "yearly") throw new RangeError(`invalidNodal: ${nodal}`);
  if (typeof rowCacheBytes !== "number" || !(rowCacheBytes >= 0))
    throw new RangeError(`invalidRowCacheBytes: ${rowCacheBytes}`);
  const count = samples.length;
  if (
    count < Math.max(2, 1 + 2 * names.length) ||
    count > 0x7fffffff ||
    samples.some(
      (s, i) =>
        !Number.isFinite(s.value) ||
        !Number.isFinite(s.time.getTime()) ||
        (i > 0 && s.time < samples[i - 1].time),
    ) ||
    samples[count - 1].time <= samples[0].time
  )
    throw new RangeError("invalidSamples");
  checkWeights(weights, count);
  // A common factor changes neither a weighted fit nor its confidence/SNR, but
  // leaving it in can underflow the QR rows or overflow robust convergence.
  // Keep normalized square-root weights throughout: their wider representable
  // ratio preserves positive observations that normalizing the weights first
  // could round to zero.
  const roots = weights
    ? Float64Array.from(weights, (weight) => Math.sqrt(weight))
    : new Float64Array(count).fill(1);
  const largestRoot = roots.reduce((largest, scale) => Math.max(largest, scale), 0);
  // Normalize the largest row scale to one. Every possible finite positive
  // weight ratio remains representable after taking square roots; reducing
  // this common factor further for a large response can collapse distinct
  // subnormal row scales and silently change their relative weights.
  const commonScale = 1 / largestRoot;
  const prior = roots.map((scale) => scale * commonScale);
  // Samples weighted zero are out of the record, so they count toward neither its size nor its span.
  const active = samples.filter((_, i) => prior[i] > 0);
  if (active.length < 1 + 2 * names.length || active[active.length - 1].time <= active[0].time)
    throw new RangeError("invalidSamples");
  // Solve a uniformly scaled response when its finite magnitude is near the
  // arithmetic limit. This keeps QR updates finite without changing the row
  // scales (and therefore without collapsing distinct extreme weights).
  const largestWeightedResponse = samples.reduce(
    (largest, sample, i) => Math.max(largest, Math.abs(sample.value) * prior[i]),
    0,
  );
  const smallestResponse = samples.reduce(
    (smallest, sample, i) =>
      prior[i] > 0 && sample.value !== 0 ? Math.min(smallest, Math.abs(sample.value)) : smallest,
    Infinity,
  );
  // A power of two rescales the final coefficients exactly, including a
  // constant at Number.MAX_VALUE that a rounded decimal scale can overflow.
  const proposedResponseScale =
    largestWeightedResponse > 1e150
      ? 2 ** Math.min(1023, Math.floor(Math.log2(largestWeightedResponse)))
      : 1;
  // Do not normalize when it would round any finite active response to zero.
  // Orthogonal response components can legitimately span the full exponent
  // range even though no single returned coefficient overflows.
  const responseScale = smallestResponse / proposedResponseScale > 0 ? proposedResponseScale : 1;

  const catalog = constituentModels(definitions);
  const seen = new Set<string>();
  let fitted = names.map((name) => {
    const model = Object.hasOwn(catalog, name) ? catalog[name] : undefined;
    if (!model) throw new RangeError(`unknownConstituent: ${name}`);
    if (seen.has(model.name)) throw new RangeError(`duplicateConstituent: ${name}`);
    if (nodeCorrections === "foreman") checkForemanLine(name, model);
    seen.add(model.name);
    return { name, model };
  });
  const dropped: string[] = [];

  // Adapted from https://github.com/openwatersio/tide-database/tree/main/packages/harmonic-analysis.
  // Each year's arguments at January 1 and corrections at July 2, by constituent name.
  const years = new Map<
    number,
    {
      startMs: number;
      start: AstroData;
      middle: AstroData;
      terms: Map<string, { v: number; f: number; u: number }>;
    }
  >();
  const yearOf = (year: number) => {
    let entry = years.get(year);
    if (!entry) {
      entry = {
        ...yearlyEpoch(year),
        terms: new Map(),
      };
      years.set(year, entry);
    }
    return entry;
  };
  const yearly = ({ start, middle, terms }: ReturnType<typeof yearOf>, model: Constituent) => {
    let term = terms.get(model.name);
    if (!term) {
      // The p a formula takes off is the argument's, at January 1. Foreman's M1 takes none off.
      const { f, u } = model.correction(middle, fundamentals, start);
      terms.set(model.name, (term = { v: model.value(start), f, u }));
    }
    return term;
  };

  // The argument v and nodal terms f and u of each constituent at `time`. A sample's
  // constituents share members, so their corrections are computed once per sample.
  const termsAt = (time: Date) => {
    if (nodal === "exact") {
      const state = astro(time);
      const memo = new Map<Constituent, NodalCorrection>();
      return (model: Constituent) => ({
        ...model.correction(state, fundamentals, undefined, memo),
        v: model.value(state),
      });
    }
    const year = yearOf(time.getUTCFullYear());
    const hours = (time.getTime() - year.startMs) / 3600000;
    return (model: Constituent) => {
      const { v, f, u } = yearly(year, model);
      return { v: v + model.speed * hours, f, u };
    };
  };

  // Writes the design row at `time` into `row` from `offset`.
  const rowAt = (time: Date, row: Float64Array, offset: number) => {
    const terms = termsAt(time);
    row[offset] = 1;
    for (let j = 0; j < fitted.length; j++) {
      const { f, u, v } = terms(fitted[j].model);
      const angle = (v + u) * radians;
      row[offset + 1 + 2 * j] = f * Math.cos(angle);
      row[offset + 2 + 2 * j] = f * Math.sin(angle);
    }
  };

  // The normal equations solve a fit whose weighted samples times columns squared reach
  // `normalLeastWork`, with less than half the arithmetic of this QR. Below it the QR costs
  // little, and it fits exact data exactly.
  const normalWork = (width: number) => active.length * width * width >= fitLimits.normalLeastWork;
  // Every row is read again by each pass of a robust fit, by the residuals of one with
  // intervals, and by the residual a fit by the normal equations measures, so the first
  // samples' rows are kept, as many as `rowCacheBytes` holds. A fit that reads its rows once
  // keeps none. The buffer is the fit's own, and holds the same bytes whatever the width, so
  // a dropped constituent never needs another.
  const all = robust || confidence;
  const keep = all || normalWork(1 + 2 * fitted.length) ? rowCacheBytes : 0;
  let held: Float64Array = new Float64Array(0);
  let design: {
    columns: typeof fitted;
    width: number;
    rows: Float64Array;
    kept: Uint8Array;
    scratch: Float64Array;
  } | null = null;
  // Where `rowOf`'s row starts in the array it returns.
  let rowOffset = 0;
  const rowOf = (i: number): Float64Array => {
    if (design?.columns !== fitted) {
      const width = 1 + 2 * fitted.length;
      const length = Math.min(count * width, Math.floor(keep / 8));
      if (held.length < length) {
        release(held);
        held = new Float64Array(0);
        held = rowBuffer(length);
      }
      const cached = Math.min(count, Math.floor(held.length / width));
      design = {
        columns: fitted,
        width,
        rows: held.subarray(0, cached * width),
        kept: new Uint8Array(cached),
        scratch: new Float64Array(width),
      };
    }
    if (i < design.kept.length) {
      rowOffset = i * design.width;
      if (!design.kept[i]) {
        rowAt(samples[i].time, design.rows, rowOffset);
        design.kept[i] = 1;
      }
      return design.rows;
    }
    rowOffset = 0;
    rowAt(samples[i].time, design.scratch, 0);
    return design.scratch;
  };

  // The constituents whose normal equations failed, so later passes go straight to the QR.
  let refused: typeof fitted | null = null;
  const solve = (w: Float64Array): { solver: Solver; solution: number[] } => {
    // A set the normal equations refused for its inflated variance stays with the QR as it
    // drops columns, since dropping exact dependents seldom cures that. One refused for
    // another reason, such as a pivot near the QR's threshold for a dependent column or
    // values out of range, tries them again after each drop.
    let tried = false;
    for (;;) {
      const width = 1 + 2 * fitted.length;
      // The normal equations hand back nothing where they can't promise the QR's answer,
      // which is then taken instead, for this set of constituents from then on.
      if (normalWork(width) && refused !== fitted && !tried) {
        const normal = new NormalEquations(width);
        for (let i = 0; i < count; i++) {
          const scale = w[i];
          if (scale > 0)
            normal.add(rowOf(i), rowOffset, scale, (samples[i].value / responseScale) * scale);
        }
        const fast = normal.solve();
        if (fast) {
          fitLimits.solved?.("normal");
          return { solver: normal, solution: fast };
        }
        refused = fitted;
        tried = normal.inflated;
      }
      const solver = new LeastSquares(width);
      for (let i = 0; i < count; i++) {
        const scale = w[i];
        if (scale > 0) {
          const row = rowOf(i);
          solver.add(
            Array.from(row.subarray(rowOffset, rowOffset + width), (x) => x * scale),
            (samples[i].value / responseScale) * scale,
          );
        }
      }
      const dependent = solver.dependentColumns();
      if (dependent.length === 0) {
        fitLimits.solved?.("qr");
        return { solver, solution: solver.solve() };
      }
      // The offset can't be dropped: a record it can't fit is invalid input.
      if (!dropDependent || dependent[0] === 0) throw new RangeError("rankDeficient");
      const out = new Set(dependent.map((column) => (column - 1) >> 1));
      fitted = fitted.filter(({ name }, j) => !out.has(j) || !dropped.push(name));
    }
  };

  // The residual of each sample, where `all` asks for them. A solver that doesn't carry
  // the norm of the weighted residuals from its factorization takes it from them, over the
  // samples weighted above zero, scaled as hypot scales, so squares neither overflow nor
  // underflow.
  const residualsOf = (solution: readonly number[], solver: Solver, w: Float64Array) => {
    let scale = 0;
    let squares = 1;
    const residuals = all ? new Float64Array(count) : undefined;
    for (let i = 0; i < count; i++) {
      if (!residuals && !(w[i] > 0)) continue;
      const row = rowOf(i);
      let fitted = 0;
      for (let j = 0; j < solution.length; j++) fitted += row[rowOffset + j] * solution[j];
      const residual = samples[i].value / responseScale - fitted;
      if (residuals) residuals[i] = residual;
      const x = Math.abs(w[i] * residual);
      if (x > scale) {
        squares = 1 + squares * (scale / x) ** 2;
        scale = x;
      } else if (x > 0) squares += (x / scale) ** 2;
    }
    if (solver instanceof NormalEquations) solver.residualNorm = scale * Math.sqrt(squares);
    return residuals;
  };

  // Solve and measure. Where the normal equations leave almost no residual, the data are
  // near exact, their rounding is most of what's left, and the QR solves them instead.
  const settle = (w: Float64Array) => {
    let { solver, solution } = solve(w);
    let residuals =
      all || solver instanceof NormalEquations ? residualsOf(solution, solver, w) : undefined;
    if (solver instanceof NormalEquations && solver.nearlyExact()) {
      refused = fitted;
      ({ solver, solution } = solve(w));
      residuals =
        all || solver instanceof NormalEquations ? residualsOf(solution, solver, w) : undefined;
    }
    return { solver, solution, residuals };
  };

  try {
    let w = prior;
    let { solver, solution, residuals } = settle(w);
    if (robust && residuals) {
      let weightedRms = solver.residualNorm / Math.sqrt(sumSquares(w));
      for (let i = 0; i < ROBUST_ITERATIONS; i++) {
        // A robust fit asks for every residual, so `settle` gives them.
        const next = robustWeights(residuals!, prior);
        if (!next) break;
        w = next;
        ({ solver, solution, residuals } = settle(w));
        const nextWeightedRms = solver.residualNorm / Math.sqrt(sumSquares(w));
        // Stop once the weighted mean square improves by less than the tolerance, as UTide does.
        const ratio = nextWeightedRms / weightedRms;
        if (!(1 - ratio * ratio >= ROBUST_TOLERANCE)) break;
        weightedRms = nextWeightedRms;
      }
    }

    const spanHours =
      (active[active.length - 1].time.getTime() - active[0].time.getTime()) / 3600000;
    const scaledSolution = solution.map((value) => {
      const scaled = value * responseScale;
      if (Number.isFinite(scaled)) return scaled;
      // A representable boundary solution can round one ulp outward while it
      // is normalized. Clamp only that rounding margin; larger overflows are
      // still invalid fits.
      const limit = Number.MAX_VALUE / responseScale;
      if (Number.isFinite(value) && Math.abs(value) <= limit * (1 + 16 * Number.EPSILON))
        return Math.sign(value) * Number.MAX_VALUE;
      /* v8 ignore next -- a full-rank finite solve cannot exceed this margin; keep the guard at the unit boundary */
      throw new RangeError("rankDeficient");
    });
    const intervals =
      confidence && residuals
        ? colouredIntervals(samples, residuals, w, solver, solution, fitted, spanHours)
        : undefined;

    let maxCoefficientCorrelation: HarmonicFit["maxCoefficientCorrelation"];
    fitted.forEach(({ name }, i) => {
      for (let j = i + 1; j < fitted.length; j++) {
        let value = 0;
        for (const p of [1 + 2 * i, 2 + 2 * i])
          for (const q of [1 + 2 * j, 2 + 2 * j])
            value = Math.max(value, solver.coefficientCorrelation(p, q));
        /* v8 ignore next -- both solvers supply a finite inverse for every accepted full-rank design */
        if (!Number.isFinite(value)) throw new RangeError("rankDeficient");
        if (!maxCoefficientCorrelation || value > maxCoefficientCorrelation.correlation)
          maxCoefficientCorrelation = { correlation: value, constituents: [name, fitted[j].name] };
      }
    });

    const unseparable: HarmonicFit["unseparable"] = [];
    fitted.forEach(({ name, model: a }, i) => {
      for (let j = i + 1; j < fitted.length; j++) {
        const hours = 360 / Math.abs(a.speed - fitted[j].model.speed);
        if (hours > spanHours)
          unseparable.push({
            constituents: [name, fitted[j].name],
            requiredDays: Math.ceil(hours / 24),
          });
      }
    });
    unseparable.sort((a, b) => b.requiredDays - a.requiredDays);
    const answer = {
      constituents: fitted.map(({ name }, j) => ({
        name,
        amplitude: Math.hypot(scaledSolution[1 + 2 * j], scaledSolution[2 + 2 * j]),
        phase:
          (Math.atan2(scaledSolution[2 + 2 * j], scaledSolution[1 + 2 * j]) / radians + 360) % 360,
        ...(intervals && {
          amplitudeInterval: intervals[j].amplitudeInterval * responseScale,
          phaseInterval: intervals[j].phaseInterval,
          snr: intervals[j].snr,
        }),
      })),
      offset: scaledSolution[0],
      rms: (solver.residualNorm / Math.sqrt(sumSquares(w))) * responseScale,
      unseparable,
      dropped,
      ...(maxCoefficientCorrelation && { maxCoefficientCorrelation }),
    };
    return withConditionNumber(answer, solver.conditionFactor());
  } finally {
    release(held);
  }
}

// Keep the lazy diagnostic's closure out of fit(), so retaining a result keeps
// only its final factor rather than the fit's samples and released row cache.
function withConditionNumber<T extends object>(
  answer: T,
  held: { width: number; factor: Float64Array },
): T & HarmonicFit {
  let conditionNumber: number | undefined;
  Object.defineProperty(answer, "conditionNumber", {
    enumerable: true,
    get: () => {
      if (conditionNumber === undefined) {
        const { width, factor } = held;
        conditionNumber = upperConditionNumber(
          width,
          (row, column) => factor[row * width + column],
        );
        held = undefined!;
      }
      return conditionNumber;
    },
  });
  return answer as T & HarmonicFit;
}

export function checkWeights(weights: readonly number[] | undefined, count: number) {
  if (
    weights &&
    (weights.length !== count ||
      // Array.from turns holes in a sparse array into undefined, which fails the check.
      Array.from(weights).some((w) => !(w >= 0 && w < Infinity)) ||
      !weights.some((w) => w > 0))
  )
    throw new RangeError("invalidWeights");
}

const sumSquares = (values: Float64Array) => values.reduce((total, x) => total + x * x, 0);

export const median = (values: Float64Array) => {
  const sorted = values.slice().sort();
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Square roots of Cauchy weights for the residuals, times the caller's
 * square-root weights. The scale is
 * UTide's median absolute deviation over 0.6745. UTide also divides each
 * residual by √(1 − leverage), which is within p/n of 1 for a tidal record.
 */
function robustWeights(residuals: Float64Array, prior: Float64Array) {
  // Samples the caller left out don't count toward the scale.
  const scaled = residuals.map((r, i) => prior[i] * r).filter((_, i) => prior[i] > 0);
  const centre = median(scaled);
  const scale = median(scaled.map((r) => Math.abs(r - centre))) / 0.6745;
  // An exact fit to most samples leaves nothing to weigh the rest against.
  if (!(scale > 0)) return undefined;
  return residuals.map((r, i) =>
    prior[i] > 0 ? prior[i] / Math.sqrt(1 + ((prior[i] * r) / (ROBUST_TUNE * scale)) ** 2) : 0,
  );
}

/**
 * Linearized 95% intervals and SNR for each constituent. The least-squares
 * covariance of its cosine and sine coefficients is scaled by the residual's
 * spectral level in the constituent's band over the level of white noise with
 * the same variance, so white residuals give the ordinary least-squares interval.
 */
function colouredIntervals(
  samples: readonly HarmonicSample[],
  residuals: Float64Array,
  w: Float64Array,
  solver: Solver,
  solution: readonly number[],
  fitted: readonly { model: Constituent }[],
  spanHours: number,
) {
  const used = samples.flatMap((_, i) => (w[i] > 0 ? [i] : []));
  // Without residual degrees of freedom there is no noise to estimate.
  if (used.length <= solution.length) throw new RangeError("invalidSamples");
  const start = samples[used[0]].time.getTime();
  const hours = Float64Array.from(used, (i) => (samples[i].time.getTime() - start) / 3600000);
  const weighted = Float64Array.from(used, (i) => w[i] * residuals[i]);
  const frequencies = fitted.map(({ model }) => model.speed / 360);
  const levels = BANDS.map((band) => bandLevel(hours, weighted, spanHours, band, frequencies));
  const variance = solver.residualNorm ** 2 / (used.length - solution.length);
  const covariance = solver.unscaledCovariance();
  return frequencies.map((frequency, j) => {
    const band = nearestBand(frequency);
    const scale = variance * levels[band];
    const [c, s] = [1 + 2 * j, 2 + 2 * j];
    const [vcc, vcs, vss] = [covariance(c, c), covariance(c, s), covariance(s, s)].map(
      (v) => v * scale,
    );
    const [x, y] = [solution[c], solution[s]];
    const a2 = x * x + y * y;
    const amplitudeVariance = (x * x * vcc + 2 * x * y * vcs + y * y * vss) / a2;
    const phaseVariance = (y * y * vcc - 2 * x * y * vcs + x * x * vss) / (a2 * a2);
    return {
      amplitudeInterval: 1.96 * Math.sqrt(amplitudeVariance),
      phaseInterval: (1.96 * Math.sqrt(phaseVariance)) / radians,
      snr: a2 / amplitudeVariance,
    };
  });
}

function nearestBand(frequency: number) {
  const distance = ([lo, hi]: readonly [number, number]) =>
    Math.max(lo - frequency, frequency - hi, 0);
  return BANDS.reduce((best, band, i) => (distance(band) < distance(BANDS[best]) ? i : best), 0);
}

/**
 * The residual's mean Hann-windowed periodogram over a band, relative to white
 * noise of the same variance. It skips frequencies within one Rayleigh step of
 * a fitted constituent, where the fit has removed the residual, as UTide does.
 */
function bandLevel(
  hours: Float64Array,
  values: Float64Array,
  spanHours: number,
  [lo, hi]: readonly [number, number],
  fitted: readonly number[],
) {
  const first = Math.ceil(lo * spanHours);
  const last = Math.floor(hi * spanHours);
  const stride = Math.max(1, Math.ceil((last - first + 1) / BAND_FREQUENCIES));
  const steps = last >= first ? Math.floor((last - first) / stride) + 1 : 0;
  const re = new Float64Array(steps);
  const im = new Float64Array(steps);
  let windowSquares = 0;
  let total = 0;
  hours.forEach((t, i) => {
    const h = Math.sin((Math.PI * t) / spanHours) ** 2;
    const v = h * values[i];
    windowSquares += h * h;
    total += values[i] * values[i];
    // e^(−2πi f t) for each frequency on the grid, by stepping one rotation at a time.
    const start = (-2 * Math.PI * first * t) / spanHours;
    const step = (-2 * Math.PI * stride * t) / spanHours;
    let [zr, zi] = [Math.cos(start), Math.sin(start)];
    const [sr, si] = [Math.cos(step), Math.sin(step)];
    for (let m = 0; m < steps; m++) {
      re[m] += v * zr;
      im[m] += v * zi;
      [zr, zi] = [zr * sr - zi * si, zr * si + zi * sr];
    }
  });
  let power = 0;
  let used = 0;
  for (let m = 0; m < steps; m++) {
    const frequency = (first + m * stride) / spanHours;
    if (fitted.some((f) => Math.abs(f - frequency) * spanHours < 1)) continue;
    power += re[m] * re[m] + im[m] * im[m];
    used++;
  }
  // A band with no frequencies to average, or no residual at all, counts as white.
  if (used === 0 || total === 0) return 1;
  return power / used / ((windowSquares * total) / hours.length);
}

/** What the confidence intervals read from a solve. */
interface Solver {
  residualNorm: number;
  unscaledCovariance(): (p: number, q: number) => number;
  /** Scale-free correlation between two coefficients' covariance columns. */
  coefficientCorrelation(p: number, q: number): number;
  /** A compact copy of the upper factor that represents the weighted design. */
  conditionFactor(): { width: number; factor: Float64Array };
}

/** Correlation of two columns of an inverse triangular factor, without
 *  forming covariance products that can overflow or underflow when every
 *  observation weight is rescaled. */
function inverseColumnCorrelation(
  inverse: readonly Float64Array[],
  width: number,
  p: number,
  q: number,
) {
  let scaleP = 0;
  let scaleQ = 0;
  for (let k = p; k < width; k++) scaleP = Math.max(scaleP, Math.abs(inverse[k][p]));
  for (let k = q; k < width; k++) scaleQ = Math.max(scaleQ, Math.abs(inverse[k][q]));
  /* v8 ignore next -- accepted triangular factors have nonzero inverse diagonals */
  if (!(scaleP > 0) || !(scaleQ > 0)) return 0;
  let pp = 0;
  let pq = 0;
  let qq = 0;
  for (let k = p; k < width; k++) pp += (inverse[k][p] / scaleP) ** 2;
  for (let k = q; k < width; k++) qq += (inverse[k][q] / scaleQ) ** 2;
  for (let k = Math.max(p, q); k < width; k++)
    pq += (inverse[k][p] / scaleP) * (inverse[k][q] / scaleQ);
  return Math.min(1, Math.abs(pq) / Math.sqrt(pp * qq));
}

/** Singular-value condition number of an upper-triangular factor R, where XᵀX = RᵀR. */
function upperConditionNumber(width: number, at: (row: number, column: number) => number) {
  const matrix = Array.from({ length: width }, () => new Float64Array(width));
  let scale = 0;
  for (let column = 0; column < width; column++)
    for (let row = 0; row <= column; row++) scale = Math.max(scale, Math.abs(at(row, column)));
  for (let column = 0; column < width; column++)
    for (let row = 0; row <= column; row++) matrix[column][row] = at(row, column) / scale;

  // One-sided Jacobi rotations preserve R's singular values while making its columns orthogonal.
  for (let sweep = 0; sweep < 100; sweep++) {
    let changed = false;
    for (let p = 0; p < width - 1; p++)
      for (let q = p + 1; q < width; q++) {
        let pp = 0;
        let qq = 0;
        let pq = 0;
        for (let row = 0; row < width; row++) {
          pp += matrix[p][row] ** 2;
          qq += matrix[q][row] ** 2;
          pq += matrix[p][row] * matrix[q][row];
        }
        if (Math.abs(pq) <= Number.EPSILON * width * Math.sqrt(pp * qq)) continue;
        changed = true;
        const tau = (qq - pp) / (2 * pq);
        const t = (tau < 0 ? -1 : 1) / (Math.abs(tau) + Math.hypot(1, tau));
        const cosine = 1 / Math.hypot(1, t);
        const sine = cosine * t;
        for (let row = 0; row < width; row++) {
          const a = matrix[p][row];
          const b = matrix[q][row];
          matrix[p][row] = cosine * a - sine * b;
          matrix[q][row] = sine * a + cosine * b;
        }
      }
    if (!changed) break;
  }
  const singular = matrix.map((column) => Math.hypot(...column));
  return Math.max(...singular) / Math.min(...singular);
}

/** `rowCacheBytes`'s default. */
const ROW_CACHE_BYTES = 256 * 2 ** 20;
/**
 * Not exported from the package; tests change them to reach each path.
 * `normalLeastWork` is the work, rows times columns squared, from which a fit
 * tries the normal equations before the QR. `allocate` makes a row cache.
 * `solved`, where set, hears which solver answered each solve.
 */
export const fitLimits = {
  normalLeastWork: 2 ** 24,
  allocate: (length: number) => new Float64Array(length),
  /** Told which solver answered each solve. */
  solved: undefined as ((solver: "normal" | "qr") => void) | undefined,
};

// Free a row buffer now rather than when the collector next runs, so the fits a selection
// makes one after another don't hold theirs at once. A runtime without `transfer` waits.
function release(rows: Float64Array) {
  (rows.buffer as ArrayBuffer & { transfer?: (length: number) => ArrayBuffer }).transfer?.(0);
}

// Where the runtime won't give that much memory, as a browser may not, the fit keeps no rows.
function rowBuffer(length: number): Float64Array {
  try {
    return fitLimits.allocate(length);
  } catch (error) {
    if (error instanceof RangeError) return new Float64Array(0);
    throw error;
  }
}

// Rows the normal equations take at a time: enough to amortize the loops, few enough to stay in cache.
const NORMAL_BLOCK = 32;
// The most a column's variance may be inflated by the others, (XᵀWX)ᵢᵢ · ((XᵀWX)⁻¹)ᵢᵢ, for
// the normal equations to answer. Past it the columns are near enough to dependent that the
// normal equations, which square the condition number, would lose digits the QR keeps, and
// the QR answers. Measured on records near the limit, their constants differed from the
// QR's by about 1e-15 of the values' scale times the largest inflation; that is not a bound.
const NORMAL_INFLATION = 1e4;
// Squares of values past these could overflow or underflow, which the QR avoids.
const NORMAL_LARGEST = 1e100;
const NORMAL_SMALLEST = 1e-100;
// A residual norm under this share of the largest value's, over as many samples, leaves the
// normal equations' rounding as large as what the fit left, so the QR answers instead.
const NORMAL_EXACT = 1e-10;
// How far above the QR's own threshold for a dependent column (machine epsilon times the
// samples times the largest diagonal entry of R) each of the factor's pivots must stay.
const NORMAL_MARGIN = 1e4;

/**
 * Least squares by the normal equations XᵀWX β = XᵀWy and their Cholesky
 * factor. A tidal record's columns are close to orthogonal, so squaring the
 * condition number costs few digits. Where a column's variance is inflated or
 * its pivot is near the QR's threshold for a dependent column, it would cost
 * more: `solve` returns nothing there, and the caller takes the QR.
 */
class NormalEquations implements Solver {
  // XᵀWX, row-major; its upper triangle holds the sums and then the Cholesky factor U, XᵀWX = UᵀU.
  private readonly g: Float64Array;
  // XᵀWy, then U⁻ᵀXᵀWy.
  private readonly b: Float64Array;
  // The block of rows not yet added, column-major, and its values.
  private readonly block: Float64Array;
  private readonly values: Float64Array;
  private rows = 0;
  private count = 0;
  private largest = 0;
  private inverse: Float64Array[] = [];
  /** Whether `solve` refused for a column's inflated variance. */
  inflated = false;
  /** Measured from the residuals after the solve, which the subtraction yᵀy − zᵀz would lose digits of. */
  residualNorm = Number.NaN;

  constructor(private readonly width: number) {
    this.g = new Float64Array(width * width);
    this.b = new Float64Array(width);
    this.block = new Float64Array(width * NORMAL_BLOCK);
    this.values = new Float64Array(NORMAL_BLOCK);
  }

  /** Add the row that starts at `offset` in `row`, scaled by `scale`, and its value, already scaled. */
  add(row: Float64Array, offset: number, scale: number, value: number) {
    const { block, width, rows } = this;
    for (let j = 0; j < width; j++) block[j * NORMAL_BLOCK + rows] = row[offset + j] * scale;
    this.values[rows] = value;
    this.largest = Math.max(this.largest, Math.abs(value));
    this.count++;
    if (++this.rows === NORMAL_BLOCK) this.flush();
  }

  private flush() {
    const { block, values, g, b, width, rows } = this;
    const B = NORMAL_BLOCK;
    for (let i = 0; i < width; i++) {
      let sum = 0;
      for (let k = 0; k < rows; k++) sum += block[i * B + k] * values[k];
      b[i] += sum;
    }
    // XᵀX of the block, two rows by four columns at a time, so each load serves two or
    // four products. The pairs' second rows also fill entries just below the diagonal,
    // which nothing reads.
    let i = 0;
    for (; i + 1 < width; i += 2) {
      const a0 = i * B;
      const a1 = a0 + B;
      let j = i;
      for (; j + 3 < width; j += 4) {
        const c = j * B;
        let s00 = 0,
          s01 = 0,
          s02 = 0,
          s03 = 0,
          s10 = 0,
          s11 = 0,
          s12 = 0,
          s13 = 0;
        for (let k = 0; k < rows; k++) {
          const x0 = block[a0 + k];
          const x1 = block[a1 + k];
          const y0 = block[c + k];
          const y1 = block[c + B + k];
          const y2 = block[c + 2 * B + k];
          const y3 = block[c + 3 * B + k];
          s00 += x0 * y0;
          s01 += x0 * y1;
          s02 += x0 * y2;
          s03 += x0 * y3;
          s10 += x1 * y0;
          s11 += x1 * y1;
          s12 += x1 * y2;
          s13 += x1 * y3;
        }
        const o = i * width + j;
        const q = o + width;
        g[o] += s00;
        g[o + 1] += s01;
        g[o + 2] += s02;
        g[o + 3] += s03;
        g[q] += s10;
        g[q + 1] += s11;
        g[q + 2] += s12;
        g[q + 3] += s13;
      }
      for (; j < width; j++) {
        const c = j * B;
        let s0 = 0;
        let s1 = 0;
        for (let k = 0; k < rows; k++) {
          s0 += block[a0 + k] * block[c + k];
          s1 += block[a1 + k] * block[c + k];
        }
        g[i * width + j] += s0;
        g[(i + 1) * width + j] += s1;
      }
    }
    for (; i < width; i++)
      for (let j = i; j < width; j++) {
        let sum = 0;
        for (let k = 0; k < rows; k++) sum += block[i * B + k] * block[j * B + k];
        g[i * width + j] += sum;
      }
    this.rows = 0;
  }

  /** The solution, or nothing where the QR is needed to answer as it would. */
  solve(): number[] | undefined {
    if (this.rows) this.flush();
    const { g, b, width } = this;
    if (!(this.largest <= NORMAL_LARGEST && this.largest >= NORMAL_SMALLEST)) return undefined;
    const diagonal = Float64Array.from({ length: width }, (_, i) => g[i * width + i]);
    // Right-looking Cholesky on the upper triangle, row by row.
    for (let i = 0; i < width; i++) {
      const ii = i * width + i;
      const pivot = g[ii];
      if (!(pivot > 0)) return undefined;
      const d = Math.sqrt(pivot);
      g[ii] = d;
      for (let j = i + 1; j < width; j++) g[i * width + j] /= d;
      for (let j = i + 1; j < width; j++) {
        const x = g[i * width + j];
        const row = j * width;
        for (let l = j; l < width; l++) g[row + l] -= x * g[i * width + l];
      }
    }
    // A column the QR would find dependent, as one of rounding noise is, by its own
    // threshold with room to spare: its inflation can be small, since it's scale-free.
    let largest = 0;
    for (let i = 0; i < width; i++) largest = Math.max(largest, g[i * width + i]);
    const least = NORMAL_MARGIN * Number.EPSILON * this.count * largest;
    for (let i = 0; i < width; i++) if (!(g[i * width + i] > least)) return undefined;
    // Each column's variance inflation, (XᵀWX)ᵢᵢ · ((XᵀWX)⁻¹)ᵢᵢ: how far the other columns
    // explain it. It bounds how many digits the normal equations lose against the QR.
    const inverse = this.inverseOf();
    for (let i = 0; i < width; i++) {
      let sum = 0;
      for (let k = i; k < width; k++) sum += inverse[k][i] * inverse[k][i];
      if (!(diagonal[i] * sum <= NORMAL_INFLATION)) {
        this.inflated = true;
        return undefined;
      }
    }
    this.inverse = inverse;
    // Forward: z = U⁻ᵀb.
    for (let i = 0; i < width; i++) {
      let z = b[i];
      for (let k = 0; k < i; k++) z -= g[k * width + i] * b[k];
      b[i] = z / g[i * width + i];
    }
    // Back: Uβ = z.
    const x = new Array<number>(width);
    for (let i = width - 1; i >= 0; i--) {
      let sum = b[i];
      for (let j = i + 1; j < width; j++) sum -= g[i * width + j] * x[j];
      x[i] = sum / g[i * width + i];
    }
    return x;
  }

  conditionFactor() {
    return { width: this.width, factor: this.g.slice() };
  }

  /** Whether the measured residual is so small beside the values that rounding is most of it. */
  nearlyExact(): boolean {
    return this.residualNorm <= NORMAL_EXACT * this.largest * Math.sqrt(this.count);
  }

  // inverse[j][i] holds (U⁻¹)ᵢⱼ, upper triangular like U.
  private inverseOf(): Float64Array[] {
    const { g, width } = this;
    const inverse = Array.from({ length: width }, () => new Float64Array(width));
    for (let j = 0; j < width; j++) {
      inverse[j][j] = 1 / g[j * width + j];
      for (let i = j - 1; i >= 0; i--) {
        let sum = 0;
        for (let k = i + 1; k <= j; k++) sum += g[i * width + k] * inverse[j][k];
        inverse[j][i] = -sum / g[i * width + i];
      }
    }
    return inverse;
  }

  /** Entries of (UᵀU)⁻¹ = (XᵀWX)⁻¹, from U⁻¹. Call after `solve`. */
  unscaledCovariance() {
    const { inverse, width } = this;
    return (p: number, q: number) => {
      let sum = 0;
      for (let k = Math.max(p, q); k < width; k++) sum += inverse[k][p] * inverse[k][q];
      return sum;
    };
  }

  coefficientCorrelation(p: number, q: number) {
    return inverseColumnCorrelation(this.inverse, this.width, p, q);
  }
}

/**
 * Least squares by Householder QR of `[R; next batch]`, reduced every batch so a
 * multi-year record needs O(width²) memory. RMS comes from the leftover Qᵀb
 * entries, as SlackwaterKit reads them from DGELS. The QR is kept in step with
 * kotlin/src/main/kotlin/io/openwaters/slackwater/Fit.kt; the rank and
 * covariance helpers are TypeScript only.
 */
class LeastSquares implements Solver {
  private readonly capacity: number;
  // Column-major, so the reflections walk contiguous memory.
  private readonly a: Float64Array[];
  private readonly b: Float64Array;
  private readonly v: Float64Array;
  // Rows below `width` hold R and Qᵀb; they start as zero rows, which add nothing.
  private rows: number;
  private count = 0;
  private inverse?: Float64Array[];
  residualNorm = 0;

  constructor(private readonly width: number) {
    this.capacity = width + Math.max(512, width);
    this.a = Array.from({ length: width }, () => new Float64Array(this.capacity));
    this.b = new Float64Array(this.capacity);
    this.v = new Float64Array(this.capacity);
    this.rows = width;
  }

  add(row: readonly number[], value: number) {
    for (let j = 0; j < this.width; j++) this.a[j][this.rows] = row[j];
    this.b[this.rows++] = value;
    this.count++;
    if (this.rows === this.capacity) this.reduce();
  }

  private reduce() {
    const { a, b, v, width, rows } = this;
    for (let k = 0; k < width; k++) {
      const pivot = a[k];
      let norm = 0;
      for (let i = k; i < rows; i++) norm += pivot[i] * pivot[i];
      // A column already zero from row k down needs no reflection.
      if (norm === 0) continue;
      norm = Math.sqrt(norm);
      const alpha = pivot[k] > 0 ? -norm : norm;
      let vv = 0;
      for (let i = k; i < rows; i++) {
        v[i] = i === k ? pivot[i] - alpha : pivot[i];
        vv += v[i] * v[i];
      }
      for (let j = k + 1; j < width; j++) this.reflect(a[j], k, vv);
      this.reflect(b, k, vv);
      pivot[k] = alpha;
      pivot.fill(0, k + 1, rows);
    }
    // Rows past R are zero in every column, so their Qᵀb entries are residual no later batch can reduce.
    // hypot, because squaring a residual near the largest finite value overflows.
    for (let i = width; i < rows; i++) this.residualNorm = Math.hypot(this.residualNorm, b[i]);
    this.rows = width;
  }

  private reflect(column: Float64Array, k: number, vv: number) {
    const { v, rows } = this;
    let dot = 0;
    for (let i = k; i < rows; i++) dot += v[i] * column[i];
    // Divide first: 2 · dot can overflow when the reflected value is finite.
    const scale = 2 * (dot / vv);
    for (let i = k; i < rows; i++) column[i] -= scale * v[i];
  }

  /** Columns that numerically depend on the columns before them, as SlackwaterKit rejects after DGELS. */
  dependentColumns(): number[] {
    if (this.rows > this.width) this.reduce();
    const diagonal = this.a.map((column, i) => Math.abs(column[i]));
    const threshold = Number.EPSILON * this.count * Math.max(...diagonal);
    return diagonal.flatMap((value, i) => (value > threshold ? [] : [i]));
  }

  /** Call once `dependentColumns` finds none. */
  solve(): number[] {
    const { a, b, width } = this;
    const x = new Array<number>(width);
    for (let i = width - 1; i >= 0; i--) {
      let sum = b[i];
      for (let j = i + 1; j < width; j++) sum -= a[j][i] * x[j];
      x[i] = sum / a[i][i];
    }
    if (!x.every(Number.isFinite)) throw new RangeError("rankDeficient");
    return x;
  }

  // inverse[j][i] holds (R⁻¹)ᵢⱼ, upper triangular like R.
  private inverseOf() {
    if (this.inverse) return this.inverse;
    const { a, width } = this;
    const inverse = Array.from({ length: width }, () => new Float64Array(width));
    for (let j = 0; j < width; j++) {
      inverse[j][j] = 1 / a[j][j];
      for (let i = j - 1; i >= 0; i--) {
        let sum = 0;
        for (let k = i + 1; k <= j; k++) sum += a[k][i] * inverse[j][k];
        inverse[j][i] = -sum / a[i][i];
      }
    }
    return (this.inverse = inverse);
  }

  /** Entries of (RᵀR)⁻¹ = (AᵀA)⁻¹, from R⁻¹. Call after `solve`. */
  unscaledCovariance() {
    const { width } = this;
    const inverse = this.inverseOf();
    return (p: number, q: number) => {
      let sum = 0;
      for (let k = Math.max(p, q); k < width; k++) sum += inverse[k][p] * inverse[k][q];
      return sum;
    };
  }

  coefficientCorrelation(p: number, q: number) {
    return inverseColumnCorrelation(this.inverseOf(), this.width, p, q);
  }

  conditionFactor() {
    const factor = new Float64Array(this.width * this.width);
    for (let column = 0; column < this.width; column++)
      for (let row = 0; row <= column; row++)
        factor[row * this.width + column] = this.a[column][row];
    return { width: this.width, factor };
  }
}
