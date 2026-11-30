import astro from "../astronomy/index.js";
import { yearlyEpoch } from "../astronomy/yearly.js";
import { d2r } from "../astronomy/constants.js";
import type { Constituent } from "../constituents/types.js";
import { iho, type Fundamentals } from "../node-corrections/index.js";
import type { ConstituentParam } from "./extremes.js";
import type { HarmonicConstituent } from "./prediction.js";

/** Recompute node corrections daily for long spans */
export const CORRECTION_INTERVAL_HOURS = 24;

export interface ParamsFactoryInput {
  /** Constituents with phases already converted to radians. */
  constituents: HarmonicConstituent[];
  constituentModels: Record<string, Constituent>;
  fundamentals?: Fundamentals;
  nodal?: "yearly";
  /** Instant corresponding to hour 0. */
  start: Date;
  /** Length of the prediction span in hours. */
  endHour: number;
}

/**
 * Build a factory of `getParams(hour)` functions: flat constituent parameters
 * with node corrections evaluated near the requested hour. Node corrections
 * vary on the 18.6-year nodal cycle and change by <0.01% per day, so they are
 * recomputed at CORRECTION_INTERVAL_HOURS and held constant between. Each call
 * to the factory returns a fresh stateful closure; the closure returns a new
 * array reference when corrections are recomputed, so callers can detect
 * changes via `!==`.
 */
export function createParamsFactory({
  constituents,
  constituentModels,
  fundamentals = iho,
  nodal,
  start,
  endHour,
}: ParamsFactoryInput): () => (hour: number) => ConstituentParam[] {
  const baseAstro = astro(start);
  const startMs = start.getTime();

  function prepareParams(
    correctionAstro: ReturnType<typeof astro>,
    argumentAstro = baseAstro,
    elapsedHours = 0,
    argumentEpoch?: ReturnType<typeof astro>,
  ): ConstituentParam[] {
    const params: ConstituentParam[] = [];

    for (const constituent of constituents) {
      if (constituent.amplitude === 0) continue;

      const model = constituentModels[constituent.name];
      if (!model) continue;

      const argument = model.value(argumentAstro);
      const V0 = d2r * (argumentEpoch ? (argument + model.speed * elapsedHours) % 360 : argument);
      const speed = d2r * model.speed;
      const correction = model.correction(correctionAstro, fundamentals, argumentEpoch);

      params.push({
        A: constituent.amplitude * correction.f,
        w: speed,
        phi: V0 + d2r * correction.u - constituent.phase,
      });
    }

    return params;
  }

  if (nodal === "yearly") {
    return () => {
      let first = Infinity;
      let last = -Infinity;
      let params: ConstituentParam[] = [];
      return (hour) => {
        const time = startMs + hour * 3600000;
        if (time < first || time >= last) {
          const epoch = yearlyEpoch(new Date(Math.floor(time)).getUTCFullYear());
          first = epoch.startMs;
          last = epoch.endMs;
          params = prepareParams(
            epoch.middle,
            epoch.start,
            (startMs - first) / 3600000,
            epoch.start,
          );
        }
        return params;
      };
    };
  }

  return function correctedParams(): (hour: number) => ConstituentParam[] {
    const firstChunkEnd = Math.min(CORRECTION_INTERVAL_HOURS, endHour);
    let params = prepareParams(astro(new Date(startMs + (firstChunkEnd / 2) * 3600000)));
    let nextCorrectionAt = CORRECTION_INTERVAL_HOURS;

    return (hour: number): ConstituentParam[] => {
      if (hour >= nextCorrectionAt) {
        // Catch up to the chunk holding `hour`, however many chunks it skips.
        nextCorrectionAt +=
          Math.floor((hour - nextCorrectionAt) / CORRECTION_INTERVAL_HOURS) *
          CORRECTION_INTERVAL_HOURS;
        const chunkEnd = Math.min(nextCorrectionAt + CORRECTION_INTERVAL_HOURS, endHour);
        params = prepareParams(
          astro(new Date(startMs + ((nextCorrectionAt + chunkEnd) / 2) * 3600000)),
        );
        nextCorrectionAt += CORRECTION_INTERVAL_HOURS;
      }
      return params;
    };
  };
}
