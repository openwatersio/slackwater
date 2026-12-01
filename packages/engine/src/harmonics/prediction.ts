import type { Constituent } from "../constituents/types.js";
import { iho, type Fundamentals } from "../node-corrections/index.js";
import { findExtremes, evalH, type Extreme } from "./extremes.js";
import { createParamsFactory } from "./params.js";

export type { ConstituentParam, Extreme } from "./extremes.js";

export interface Timeline {
  items: Date[];
  hours: number[];
}

export interface HarmonicConstituent {
  name: string;
  amplitude: number;
  phase: number;
  speed?: number;
  description?: string;
}

export interface TimelinePoint {
  time: Date;
  hour: number;
  level: number;
}

export interface ExtremeOffsets {
  height?: {
    high?: number;
    low?: number;
    type?: "fixed" | "ratio";
  };
  time?: {
    high?: number;
    low?: number;
  };
}

export interface ExtremeLabels {
  high?: string;
  low?: string;
}

export interface ExtremesOptions {
  labels?: ExtremeLabels;
  offsets?: ExtremeOffsets;
}

export interface TimelinePredictionOptions {
  offsets?: ExtremeOffsets;
}

export interface SubordinateTideCurve {
  /** Height in metres at a time inside the prepared window, including its endpoints. */
  height(time: Date): number;
}

export interface Prediction {
  getExtremesPrediction: (options?: ExtremesOptions) => Extreme[];
  getTimelinePrediction: (options?: TimelinePredictionOptions) => TimelinePoint[];
}

type PreparedPrediction = Prediction & {
  subordinateCurve: (end: Date, offsets: ExtremeOffsets) => SubordinateTideCurve;
};

/** Get the height adjustment value for a high or low extreme, with identity default. */
function getHeightOffset(isHigh: boolean, offsets?: ExtremeOffsets): number {
  const value = isHigh ? offsets?.height?.high : offsets?.height?.low;
  return value ?? (offsets?.height?.type === "fixed" ? 0 : 1);
}

function addExtremesOffsets(extreme: Extreme, offsets?: ExtremeOffsets): Extreme {
  if (typeof offsets === "undefined" || !offsets) {
    return extreme;
  }

  const heightAdj = getHeightOffset(extreme.high, offsets);
  if (offsets.height?.type === "fixed") {
    extreme.level += heightAdj;
  } else {
    extreme.level *= heightAdj;
  }
  if (extreme.high && offsets.time?.high) {
    extreme.time = new Date(extreme.time.getTime() + offsets.time.high * 60 * 1000);
  }
  if (extreme.low && offsets.time?.low) {
    extreme.time = new Date(extreme.time.getTime() + offsets.time.low * 60 * 1000);
  }
  return extreme;
}

function getExtremeLabel(label: "high" | "low", highLowLabels?: ExtremeLabels): string {
  if (typeof highLowLabels !== "undefined" && typeof highLowLabels[label] !== "undefined") {
    return highLowLabels[label]!;
  }
  const labels = {
    high: "High",
    low: "Low",
  };
  return labels[label];
}

interface PredictionFactoryParams {
  timeline: () => Timeline;
  constituents: HarmonicConstituent[];
  constituentModels: Record<string, Constituent>;
  fundamentals?: Fundamentals;
  start: Date;
  /** Last timeline step; extremes are searched over [start, end]. */
  end: Date;
  prominenceThreshold?: number;
}

/** Linear interpolation between two keyframe values */
function interpolate(fraction: number, a: number, b: number): number {
  return a + fraction * (b - a);
}

function firstTurnAfter(turns: Extreme[], precedes: (time: number) => boolean): number {
  let lower = 0;
  let upper = turns.length;
  while (lower < upper) {
    const middle = lower + Math.floor((upper - lower) / 2);
    if (precedes(turns[middle].time.getTime())) lower = middle + 1;
    else upper = middle;
  }
  return lower;
}

function predictionFactory({
  timeline: getTimeline,
  constituents,
  constituentModels,
  start,
  end,
  fundamentals = iho,
  // hatyan calc_HWLW's minimum prominence; NOAA's published hi/lo keeps turns smaller still.
  prominenceThreshold = 0.01,
}: PredictionFactoryParams): PreparedPrediction {
  const startMs = start.getTime();
  const endHour = (end.getTime() - startMs) / 3600000;

  const paramsInputs = { constituents, constituentModels, fundamentals };
  const correctedParams = createParamsFactory({
    ...paramsInputs,
    start,
    endHour,
  });

  /** Options shared by both extremes call sites; each UTC day is searched from its own midnight. */
  const extremesOptions = {
    startMs,
    prominenceThreshold,
    paramsFrom: (dayStart: Date) =>
      createParamsFactory({
        constituents,
        constituentModels,
        fundamentals,
        start: dayStart,
        endHour: 24,
      })(),
  };

  function getExtremesPrediction({ labels, offsets }: ExtremesOptions = {}) {
    return findExtremes(0, endHour, extremesOptions).map((extreme) => {
      if (labels) {
        extreme.label = getExtremeLabel(extreme.high ? "high" : "low", labels);
      }
      return addExtremesOffsets(extreme, offsets);
    });
  }

  /** 36-hour buffer in hours — ensures diurnal stations are fully bracketed by extremes. */
  const BUFFER_HOURS = 36;
  const BUFFER_MS = BUFFER_HOURS * 3600000;
  const findRefExtremes = (threshold: number, spanHours: number) =>
    findExtremes(-BUFFER_HOURS, spanHours + BUFFER_HOURS, {
      ...extremesOptions,
      prominenceThreshold: threshold,
    });

  function subordinateCurve(to: Date, offsets: ExtremeOffsets): SubordinateTideCurve {
    const lastMs = to.getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(lastMs) || lastMs < startMs)
      throw new RangeError("Invalid tide curve window");
    // Round the search outward to whole hours so its upper bound includes every point's buffer.
    const spanHours = Math.ceil((lastMs - startMs) / 3600000);
    const filtered = findRefExtremes(prominenceThreshold, spanHours);
    const raw = prominenceThreshold === 0 ? filtered : findRefExtremes(0, spanHours);
    const { height, time } = offsets;
    const savedOffsets = {
      height: { type: height?.type, high: height?.high, low: height?.low },
      time: { high: time?.high, low: time?.low },
    };
    return {
      height(time: Date) {
        const tMs = time.getTime();
        if (!(tMs >= startMs && tMs <= lastMs))
          throw new RangeError("Time is outside the prepared tide curve");
        const turns = selectSubordinateTurns(tMs, tMs, savedOffsets, (unfiltered) => {
          const source = unfiltered ? raw : filtered;
          const first = firstTurnAfter(source, (t) => t < tMs - BUFFER_MS);
          const last = firstTurnAfter(source, (t) => t <= tMs + BUFFER_MS);
          return source.slice(first, last);
        });
        const pointParams = createParamsFactory({ ...paramsInputs, start: time, endHour: 0 });
        return subordinateTimeline(
          { items: [time], hours: [0] },
          tMs,
          savedOffsets,
          turns,
          pointParams,
        )[0].level;
      },
    };
  }

  function getTimelinePrediction({ offsets }: TimelinePredictionOptions = {}): TimelinePoint[] {
    const timeline = getTimeline();
    if (!offsets) {
      const getParams = correctedParams();
      const results: TimelinePoint[] = [];

      for (let i = 0; i < timeline.items.length; i++) {
        const hour = timeline.hours[i];
        results.push({
          time: timeline.items[i],
          hour,
          level: evalH(hour, getParams(hour)),
        });
      }

      return results;
    }

    const turns = selectSubordinateTurns(startMs, startMs + endHour * 3600000, offsets, (raw) =>
      findRefExtremes(raw ? 0 : prominenceThreshold, endHour),
    );
    return subordinateTimeline(timeline, startMs, offsets, turns, correctedParams);
  }

  function subordinateTimeline(
    timeline: Timeline,
    startMs: number,
    offsets: ExtremeOffsets,
    refExtremes: Extreme[],
    correctedParams: ReturnType<typeof createParamsFactory>,
  ): TimelinePoint[] {
    // This should never happen since the input timeline should be fully bracketed by extremes,
    // but we need at least two extremes to interpolate between.
    // v8 ignore if -- @preserve
    if (refExtremes.length < 2)
      throw new Error("At least two extremes are required for interpolation with offsets");

    // Build keyframes mapping subordinate time → reference time + corrected levels.
    // The reference curve below is evaluated from this window's start, while
    // extremes are found from each day's own midnight; taking each keyframe's
    // reference level from the same curve keeps the mapping exactly 0 and 1 at
    // its knots. The params closure only moves forward, so keyframes get their own.
    const keyframeParams = correctedParams();
    const isFixed = offsets.height?.type === "fixed";
    const keyframes = refExtremes.map((extreme) => {
      const timeOffset = (extreme.high ? offsets.time?.high : offsets.time?.low) ?? 0;
      const heightAdj = getHeightOffset(extreme.high, offsets);
      const refHour = (extreme.time.getTime() - startMs) / 3600000;
      const refLevel = evalH(refHour, keyframeParams(refHour));

      return {
        subTime: extreme.time.getTime() + timeOffset * 60 * 1000,
        refTime: extreme.time.getTime(),
        refLevel,
        subLevel: isFixed ? refLevel + heightAdj : refLevel * heightAdj,
      };
    });
    // Unequal high and low offsets can reorder neighbouring turns.
    keyframes.sort((a, b) => a.subTime - b.subTime);

    const getParams = correctedParams();

    // Iterate over the pre-built output timeline
    const results: TimelinePoint[] = [];
    let kfIdx = 0;

    for (let i = 0; i < timeline.items.length; i++) {
      const tMs = timeline.items[i].getTime();

      // Advance to the correct bracketing keyframe pair
      while (kfIdx < keyframes.length - 2 && keyframes[kfIdx + 1].subTime < tMs) {
        kfIdx++;
      }

      const kf0 = keyframes[kfIdx];
      const kf1 = keyframes[kfIdx + 1];

      const interval = kf1.subTime - kf0.subTime;
      const fraction = interval > 0 ? Math.max(0, Math.min(1, (tMs - kf0.subTime) / interval)) : 0;

      // Map subordinate time → reference time (linear), then evaluate reference curve
      const mappedRefTimeMs = interpolate(fraction, kf0.refTime, kf1.refTime);
      const mappedHour = (mappedRefTimeMs - startMs) / 3600000;
      const refLevel = evalH(mappedHour, getParams(mappedHour));

      // Proportional domain mapping: ease the time-linear fraction through the
      // reference curve's shape, then interpolate between subordinate levels.
      // Fallback: when the reference bracket has zero vertical span (two extremes
      // at the same level), fall back to linear interpolation in subordinate time.
      const refRange = kf1.refLevel - kf0.refLevel;
      const normalizedRef = refRange !== 0 ? (refLevel - kf0.refLevel) / refRange : fraction;
      const level = interpolate(normalizedRef, kf0.subLevel, kf1.subLevel);

      results.push({
        time: timeline.items[i],
        hour: timeline.hours[i],
        level,
      });
    }

    return results;
  }

  return Object.freeze({ getExtremesPrediction, getTimelinePrediction, subordinateCurve });
}

function selectSubordinateTurns(
  startMs: number,
  endMs: number,
  offsets: ExtremeOffsets,
  query: (raw: boolean) => Extreme[],
): Extreme[] {
  // Small tides can need their raw turns to bracket the prediction in subordinate time.
  const subTime = (e: Extreme) =>
    e.time.getTime() + ((e.high ? offsets.time?.high : offsets.time?.low) ?? 0) * 60 * 1000;
  const filtered = query(false);
  return filtered.length >= 2 &&
    filtered.some((e) => subTime(e) <= startMs) &&
    filtered.some((e) => subTime(e) >= endMs)
    ? filtered
    : query(true);
}

export default predictionFactory;
