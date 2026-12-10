import { constituentModels } from "./constituents/index.js";
import { foremanLines } from "./node-corrections/foreman.js";
import {
  checkWeights,
  fit,
  median,
  type FitOptions,
  type HarmonicFit,
  type HarmonicSample,
} from "./fit.js";
import { checkForemanLine } from "./node-corrections/resolve.js";

export interface Candidate {
  name: string;
  /**
   * The constituent the Rayleigh criterion compares this one with. Without
   * one, it is compared with every candidate kept before it.
   */
  comparison?: string;
}

/**
 * Foreman's standard 45 astronomical and 24 shallow-water constituents, each
 * with its Rayleigh comparison constituent (Foreman 1977, Appendix 1), under
 * the catalog's names. Z0 is the fit's offset, so only stands as a comparison
 * here. Foreman's OQ2 is left out, since the catalog's OQ2 is the O1 + Q1
 * compound on another line. The catalog holds H1 and H2 only as alpha2 and
 * M(KS)2, so selection reports them as unknown unless `definitions` adds them.
 * With Foreman's nodal corrections and no `candidates`, selection takes his
 * lines instead (`foremanLines`), OQ2 among them as the catalog's OQ2_KV.
 */
export const foremanCandidates: readonly Candidate[] = [
  ["Sa", "Ssa"],
  ["Ssa", "Z0"],
  ["MSm", "Mm"],
  ["Mm", "MSf"],
  ["MSf", "Z0"],
  ["Mf", "MSf"],
  ["ALP1", "2Q1"],
  ["2Q1", "Q1"],
  ["sigma1", "2Q1"],
  ["Q1", "O1"],
  ["rho1", "Q1"],
  ["O1", "K1"],
  ["tau1", "O1"],
  ["BET1", "NO1"],
  ["NO1", "K1"],
  ["chi1", "NO1"],
  ["pi1", "P1"],
  ["P1", "K1"],
  ["S1", "K1"],
  ["K1", "Z0"],
  ["psi1", "K1"],
  ["phi1", "K1"],
  ["theta1", "J1"],
  ["J1", "K1"],
  ["SO1", "OO1"],
  ["OO1", "J1"],
  ["ups1", "OO1"],
  ["eps2", "2N2"],
  ["2N2", "mu2"],
  ["mu2", "N2"],
  ["N2", "M2"],
  ["nu2", "N2"],
  ["gamma2", "H1"],
  ["H1", "M2"],
  ["M2", "Z0"],
  ["H2", "M2"],
  ["MKS2", "M2"],
  ["lambda2", "L2"],
  ["L2", "S2"],
  ["T2", "S2"],
  ["S2", "M2"],
  ["R2", "S2"],
  ["K2", "S2"],
  ["MSN2", "eta2"],
  ["eta2", "K2"],
  ["MO3", "M3"],
  ["M3", "M2"],
  ["SO3", "MK3"],
  ["MK3", "M3"],
  ["SK3", "MK3"],
  ["MN4", "M4"],
  ["M4", "M3"],
  ["SN4", "M4"],
  ["MS4", "M4"],
  ["MK4", "MS4"],
  ["S4", "MS4"],
  ["SK4", "S4"],
  ["2MK5", "M4"],
  ["2SK5", "2MK5"],
  ["2MN6", "M6"],
  ["M6", "2MK5"],
  ["2MS6", "M6"],
  ["2MK6", "2MS6"],
  ["2SM6", "2MS6"],
  ["MSK6", "2SM6"],
  ["3MK7", "M6"],
  ["M8", "3MK7"],
].map(([name, comparison]) => ({ name, comparison }));

export interface SelectionOptions extends FitOptions {
  /**
   * Candidates in priority order. Defaults to `foremanCandidates`, on
   * t_tide's lines (`foremanLines`) with Foreman's nodal corrections.
   */
  candidates?: readonly Candidate[];
  /** Cycles a pair must separate by over the record. Defaults to 1. */
  rayleigh?: number;
  /** Least SNR a constituent keeps. Defaults to 2, UTide's default. */
  minSnr?: number;
  /**
   * Largest allowed absolute correlation between coefficients of two
   * estimated constituents. No correlation cut is applied unless supplied.
   */
  maxCoefficientCorrelation?: number;
}

export interface ConstituentSelection {
  name: string;
  kept: boolean;
  /** Why a candidate wasn't kept. */
  reason?: "unknown" | "nyquist" | "rayleigh" | "correlation" | "rankDeficient" | "snr";
  /** The constituent a `rayleigh` or `correlation` candidate couldn't be separated from. */
  conflict?: string;
  /** SNR in the returned fit for a kept candidate, and in the fit that cut it for an `snr` one. */
  snr?: number;
}

export interface SelectionResult {
  /** The fit of the kept constituents, with confidence intervals. */
  fit: HarmonicFit;
  /** Every candidate, in candidate order. */
  selection: ConstituentSelection[];
}

/**
 * Choose constituents for a record and fit them. A candidate stays if the
 * catalog knows it, it is below the Nyquist frequency of the median sampling
 * interval, the record separates it from its comparison constituent
 * by the Rayleigh criterion (Foreman 1977, §2.1.2), the fit can tell it from
 * stronger candidates, and its SNR reaches `minSnr`. Correlation and SNR
 * removal alternate until the returned refit satisfies both requested bounds. Throws
 * `invalidSamples` when the record has too few samples to fit every
 * candidate the Rayleigh criterion keeps, with one degree of freedom to spare.
 */
export function selectConstituents(
  samples: readonly HarmonicSample[],
  {
    candidates: given,
    rayleigh = 1,
    minSnr = 2,
    maxCoefficientCorrelation,
    ...options
  }: SelectionOptions = {},
): SelectionResult {
  if (
    maxCoefficientCorrelation !== undefined &&
    (typeof maxCoefficientCorrelation !== "number" ||
      !Number.isFinite(maxCoefficientCorrelation) ||
      maxCoefficientCorrelation < 0 ||
      maxCoefficientCorrelation > 1)
  )
    throw new RangeError("invalidMaxCoefficientCorrelation");
  checkWeights(options.weights, samples.length);
  // Samples weighted zero are out of the record, so they don't stretch its span.
  const active = samples.filter((_, i) => !options.weights || options.weights[i] > 0);
  if (active.length < 2) throw new RangeError("invalidSamples");
  const catalog = constituentModels(options.definitions);
  const base = constituentModels();
  const lookup = (name: string) => (Object.hasOwn(catalog, name) ? catalog[name] : undefined);
  // A caller's own definition keeps its name, whether it holds the name or an alias of the entry.
  const onForemanLine = (name: string) =>
    lookup(name) !== (Object.hasOwn(base, name) ? base[name] : undefined)
      ? name
      : (foremanLines[name] ?? name);
  const candidates =
    given ??
    (options.nodeCorrections === "foreman"
      ? foremanCandidates.flatMap(({ name, comparison }) => [
          // Foreman's OQ2, which the shared list leaves out, is the catalog's OQ2_KV.
          ...(name === "eps2" ? [{ name: onForemanLine("OQ2"), comparison: "eps2" }] : []),
          { name: onForemanLine(name), comparison: comparison && onForemanLine(comparison) },
        ])
      : foremanCandidates);
  // Check before selection drops anything, so the answer doesn't depend on the record.
  if (options.nodeCorrections === "foreman")
    for (const { name } of candidates) {
      const model = lookup(name);
      if (model) checkForemanLine(name, model);
    }
  const spanHours = (active[active.length - 1].time.getTime() - active[0].time.getTime()) / 3600000;
  const separated = (a: number, b: number) => (Math.abs(a - b) * spanHours) / 360 >= rayleigh;
  const steps = Float64Array.from(
    active.slice(1),
    (s, i) => s.time.getTime() - active[i].time.getTime(),
  )
    // Repeated timestamps, as from merged sensors, don't shorten the sampling interval.
    .filter((step) => step > 0);
  // Degrees per hour at the Nyquist frequency of the typical sampling interval.
  const nyquist = (180 * 3600000) / median(steps);

  const comparisons = new Map(candidates.map((c) => [c.name, c.comparison]));
  const selection: ConstituentSelection[] = [];
  const admitted = new Map<string, ConstituentSelection>();
  const kept: string[] = [];
  for (const { name, comparison } of candidates) {
    const model = lookup(name);
    if (!model) {
      selection.push({ name, kept: false, reason: "unknown" });
      continue;
    }
    // A constituent at or above the Nyquist frequency aliases onto a slower one.
    if (model.speed >= nyquist) {
      selection.push({ name, kept: false, reason: "nyquist" });
      continue;
    }
    // A comparison the catalog lacks passes to its own comparison, as gamma2's H1 passes to M2.
    let other = comparison;
    const visited = new Set<string>();
    while (other && !lookup(other) && !visited.has(other)) {
      visited.add(other);
      other = comparisons.get(other);
    }
    const against = other && lookup(other) ? [other] : kept;
    const conflict = against.find((other) => !separated(model.speed, lookup(other)!.speed));
    if (conflict) selection.push({ name, kept: false, reason: "rayleigh", conflict });
    else {
      const selected: ConstituentSelection = { name, kept: true };
      selection.push(selected);
      admitted.set(name, selected);
      kept.push(name);
    }
  }

  const entry = (name: string) => admitted.get(name)!;
  const activeNames = () =>
    selection.flatMap((selected) =>
      selected.kept && admitted.get(selected.name) === selected ? [selected.name] : [],
    );
  const restoreOrphanedCorrelations = () => {
    let restored = false;
    for (const selected of admitted.values())
      if (
        !selected.kept &&
        selected.reason === "correlation" &&
        selected.conflict &&
        !entry(selected.conflict).kept &&
        ["snr", "rankDeficient"].includes(entry(selected.conflict).reason!)
      ) {
        Object.assign(selected, {
          kept: true,
          reason: undefined,
          conflict: undefined,
          snr: undefined,
        });
        restored = true;
      }
    return restored;
  };
  const dropped: string[] = [];
  let result = fit(samples, kept, { ...options, dropDependent: true, confidence: true });
  const markDependent = () => {
    for (const name of result.dropped) {
      if (!dropped.includes(name)) dropped.push(name);
      Object.assign(entry(name), { kept: false, reason: "rankDeficient" });
    }
    return restoreOrphanedCorrelations();
  };
  markDependent();
  const refit = () => {
    for (;;) {
      result = fit(samples, activeNames(), { ...options, dropDependent: true, confidence: true });
      if (!markDependent()) return;
    }
  };

  const priorities = new Map(
    [...admitted].map(([name, selected]) => [name, selection.indexOf(selected)]),
  );
  const retryCorrelationCuts = () => {
    if (maxCoefficientCorrelation === undefined) return false;
    for (const selected of admitted.values()) {
      if (
        selected.kept ||
        selected.reason !== "correlation" ||
        !selected.conflict ||
        entry(selected.conflict).reason !== "correlation"
      )
        continue;
      const names = selection.flatMap((candidate) =>
        (candidate === selected || candidate.kept) && admitted.get(candidate.name) === candidate
          ? [candidate.name]
          : [],
      );
      const trial = fit(samples, names, { ...options, dropDependent: true, confidence: true });
      const fitted = trial.constituents.find((c) => c.name === selected.name);
      if (
        fitted &&
        fitted.snr! >= minSnr &&
        (!trial.maxCoefficientCorrelation ||
          trial.maxCoefficientCorrelation.correlation <= maxCoefficientCorrelation)
      ) {
        selected.kept = true;
        delete selected.reason;
        delete selected.conflict;
        selected.snr = fitted.snr;
        result = trial;
        /* v8 ignore next -- only reached when a correlation retry changes the numerical rank */
        if (markDependent()) refit();
        return true;
      }
    }
    return false;
  };

  // SNR is not trustworthy enough to remove every weak-looking line from an
  // ill-conditioned basis: inflated confidence intervals can make both sides
  // of a correlated pair look insignificant. It can still choose between the
  // pair when exactly one side clears the bound; otherwise caller priority
  // decides. Condition the basis that way, then apply SNR to the result. A
  // correlation-cut candidate re-enters if its conflict is later removed by
  // SNR or rank.
  for (;;) {
    // Rayleigh only judges the calendar span. This optional pass tests the
    // actual, nodally corrected design at the sample times.
    const worst = result.maxCoefficientCorrelation;
    if (
      maxCoefficientCorrelation !== undefined &&
      worst &&
      worst.correlation > maxCoefficientCorrelation
    ) {
      const [a, b] = worst.constituents;
      const aFailsSnr = !(result.constituents.find((c) => c.name === a)!.snr! >= minSnr);
      const bFailsSnr = !(result.constituents.find((c) => c.name === b)!.snr! >= minSnr);
      const remove =
        aFailsSnr !== bFailsSnr
          ? aFailsSnr
            ? a
            : b
          : priorities.get(a)! > priorities.get(b)!
            ? a
            : b;
      const conflict = remove === a ? b : a;
      Object.assign(entry(remove), {
        kept: false,
        reason: "correlation",
        conflict,
        snr: undefined,
      });
      refit();
      continue;
    }

    let removed = false;
    for (const c of result.constituents) {
      const selected = entry(c.name);
      selected.snr = c.snr;
      if (!(c.snr! >= minSnr)) {
        Object.assign(selected, { kept: false, reason: "snr" });
        removed = true;
      }
    }
    if (removed) {
      restoreOrphanedCorrelations();
      refit();
      continue;
    }

    if (retryCorrelationCuts()) continue;
    break;
  }
  // Preserve fit's lazy condition-number getter rather than evaluating it for
  // every selection and turning it into an eager data property.
  const selectedFit = Object.defineProperties(
    {},
    Object.getOwnPropertyDescriptors(result),
  ) as HarmonicFit;
  selectedFit.dropped = dropped;
  return { fit: selectedFit, selection };
}
