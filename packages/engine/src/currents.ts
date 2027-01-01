import { d2r } from "./tidal-astronomy.js";
import { constituentModels } from "./constituents/index.js";
import type { Constituent, ConstituentDefinition } from "./constituents/types.js";
import { predictionCorrections, type NodeCorrections } from "./node-corrections/resolve.js";
import { findExtremes, daySlacks, evalH, type ConstituentParam } from "./harmonics/extremes.js";
import { createParamsFactory } from "./harmonics/params.js";
import { getTimeline } from "./harmonics/index.js";
import { bandCrossing } from "./readings/series.js";
import { slackRuns } from "./readings/current.js";
import type { HarmonicConstituent } from "./harmonics/index.js";
import type { TimeSpan } from "./index.js";

export type CurrentEventKind = "slack" | "maxFlood" | "maxEbb" | "minFlood" | "minEbb";

/**
 * One sample of signed major-axis velocity in knots: positive is flood,
 * negative is ebb. Magnitude and direction describe the full current vector.
 */
export interface CurrentPoint {
  time: Date;
  /** Hours since the first timeline sample. */
  hour: number;
  speed: number;
  /** Knots; supplied by predictors, optional for caller-synthesized series. */
  magnitude?: number;
  /** Marks an independently known magnitude; rotary predictors set it when the bearing is unavailable. */
  magnitudeIsKnown?: boolean;
  /** Degrees true in [0, 360); absent at zero magnitude or when unknown. */
  direction?: number;
}

export interface CurrentEvent {
  time: Date;
  /** Signed knots. Slack events carry the residual near-zero root value. */
  speed: number;
  kind: CurrentEventKind;
  /** True when the full harmonic vector was checked at a zero-current event. */
  verifiedZero?: boolean;
  /**
   * Flood or ebb direction in degrees true. Absent for slack, and absent
   * when the station publishes no direction for that phase.
   */
  direction?: number;
}

export interface CurrentPredictionOptions {
  /** Major-axis flood direction, degrees true (NOAA `meanFloodDir`/azimuth). Omit when unknown. */
  floodDirection?: number;
  /** Ebb direction, degrees true. Omit when unknown. */
  ebbDirection?: number;
  /** Mean flow in knots, added as a Z0 term (NOAA major mean speed). */
  meanFlow?: number;
  /** Minor-axis amplitudes in knots and Greenwich phases in degrees. */
  minorConstituents?: HarmonicConstituent[];
  /** Minor-axis mean flow in knots, positive 90 degrees clockwise from azimuth. */
  minorMeanFlow?: number;
  /** Major-axis azimuth in degrees true. Defaults to floodDirection. */
  azimuth?: number;
  /**
   * Nodal correction formulas, IHO's by default. Foreman's, as t_tide and UTide
   * apply them, take the site's `latitude` and refuse the catalog's Sa, S1 and OQ2.
   */
  nodeCorrections?: NodeCorrections;
  /** Degrees north, for Foreman's corrections. */
  latitude?: number;
  /** Constituents to add to the catalog, or to replace catalog entries of the same name. */
  definitions?: readonly ConstituentDefinition[];
}

export interface CurrentTimelineInput extends TimeSpan {
  /** Sampling step in seconds. Defaults to 600. */
  timeFidelity?: number;
}

export interface CurrentPredictor {
  floodDirection?: number;
  ebbDirection?: number;
  /** Signed major-axis velocity in knots at regular intervals. */
  getTimelinePrediction: (input: CurrentTimelineInput) => CurrentPoint[];
  /** Slack and flood/ebb maxima and minima in time order. */
  getEventsPrediction: (input: TimeSpan) => CurrentEvent[];
  /** Major-axis events for subordinate reduction; axis crossings are not necessarily true slack. */
  getAxisEventsForReduction?: (input: TimeSpan) => CurrentEvent[];
}

/** Maxima below this prominence (knots) are relaxation noise, as for tides. */
const PROMINENCE_THRESHOLD = 0.01;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const byTime = (a: CurrentEvent, b: CurrentEvent) => a.time.getTime() - b.time.getTime();

/** A `direction` field to spread into an event, or nothing when it's unknown. */
const withDirection = (direction: number | undefined) =>
  direction === undefined ? {} : { direction };

const wrapDirection = (value: number) => ((value % 360) + 360) % 360;

function axialVector(speed: number, floodDirection?: number, ebbDirection?: number) {
  const direction = speed > 0 ? floodDirection : speed < 0 ? ebbDirection : undefined;
  return {
    magnitude: Math.abs(speed),
    ...withDirection(direction === undefined ? undefined : wrapDirection(direction)),
  };
}

function prepareConstituents(
  inputs: HarmonicConstituent[],
  mean: number,
  models: Record<string, Constituent>,
) {
  const constituents = inputs
    .filter((c) => models[c.name] !== undefined)
    .map((c) => ({ ...c, phase: d2r * c.phase }));
  if (mean !== 0) constituents.push({ name: "Z0", amplitude: mean, phase: 0 });
  return constituents;
}

function checkTimeSpan({ start, end }: TimeSpan): void {
  if (start.getTime() >= end.getTime()) {
    throw new Error("Start time must be before end time");
  }
}

/**
 * Create a predictor for a harmonic current station: the same sum-of-cosines
 * as a tide station, read as signed velocity along the flood axis in knots.
 * Constituent amplitudes are NOAA major-axis amplitudes in knots and phases
 * are `majorPhaseGMT` in degrees.
 */
export function createCurrentPredictor(
  inputs: HarmonicConstituent[],
  {
    floodDirection,
    ebbDirection,
    meanFlow = 0,
    nodeCorrections,
    latitude,
    minorConstituents,
    minorMeanFlow = 0,
    azimuth = floodDirection,
    definitions,
  }: CurrentPredictionOptions,
): CurrentPredictor {
  const models = constituentModels(definitions);
  const fundamentals = predictionCorrections(
    nodeCorrections,
    latitude,
    [...inputs, ...(minorConstituents ?? [])],
    models,
  );
  const constituents = prepareConstituents(inputs, meanFlow, models);
  const minor = prepareConstituents(minorConstituents ?? [], minorMeanFlow, models);
  const hasMinor = minor.some((c) => c.amplitude !== 0);

  /** Constituent params for one UTC day, anchored at its midnight. */
  function dayParams(dayStart: number, axis = constituents): ConstituentParam[] {
    return createParamsFactory({
      constituents: axis,
      constituentModels: models,
      fundamentals,
      start: new Date(dayStart),
      endHour: 24,
    })()(0);
  }

  /**
   * Velocity extrema in [from, to), classified by slope and sign: same-sign
   * lulls are minimum flood or ebb.
   */
  function extrema(from: number, to: number): CurrentEvent[] {
    // Opens an hour early so a turn the day before puts exactly on `from` is seen.
    return findExtremes(-1, (to - from) / HOUR_MS, {
      startMs: from,
      prominenceThreshold: PROMINENCE_THRESHOLD,
      paramsFrom: (dayStart) => {
        const params = dayParams(dayStart.getTime());
        return () => params;
      },
    })
      .filter(({ time }) => time.getTime() >= from && time.getTime() < to)
      .map(({ time, level, high }) =>
        level >= 0
          ? {
              time,
              speed: level,
              kind: high ? "maxFlood" : "minFlood",
              ...withDirection(floodDirection),
            }
          : {
              time,
              speed: level,
              kind: high ? "minEbb" : "maxEbb",
              ...withDirection(ebbDirection),
            },
      );
  }

  /** The slacks of the UTC day at `dayStart`, given its own and the day before's params. */
  function slacksOfDay(
    dayStart: number,
    params: ConstituentParam[],
    previous: ConstituentParam[],
    axisOnly: boolean,
  ): CurrentEvent[] {
    const crossings = daySlacks(params, previous);
    if (axisOnly || !hasMinor) {
      return crossings.map(({ hour, speed }) => ({
        time: new Date(dayStart + hour * HOUR_MS),
        speed,
        kind: "slack",
      }));
    }
    const minorParams = dayParams(dayStart, minor);
    return crossings.flatMap(({ hour }): CurrentEvent[] => {
      // The day's own root is within a second of the crossing, except for one
      // found at midnight by the opening bracket, which the day's params can
      // put a little earlier: widen backward until the root is bracketed.
      let lo = hour - 1 / 3600;
      let hi = hour + 1 / 3600;
      while (evalH(lo, params) > 0 === evalH(hi, params) > 0) {
        if (hi - lo >= 1 / 60) return [];
        lo -= hi - lo;
      }
      const initial = evalH(lo, params);
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (evalH(mid, params) > 0 === initial > 0) lo = mid;
        else hi = mid;
      }
      const root = (lo + hi) / 2;
      const speed = evalH(root, params);
      if (Math.hypot(speed, evalH(root, minorParams)) >= 1e-7) return [];
      // The crossing stays this day's even where its refined root falls just outside.
      const ms = Math.min(Math.max(root * HOUR_MS, 0), DAY_MS - 1);
      return [{ time: new Date(dayStart + ms), speed, kind: "slack", verifiedZero: true }];
    });
  }

  function eventsByDay({ start, end }: TimeSpan, axisOnly: boolean): CurrentEvent[] {
    checkTimeSpan({ start, end });
    const from = Math.floor(start.getTime() / DAY_MS) * DAY_MS;
    const to = (Math.floor(end.getTime() / DAY_MS) + 1) * DAY_MS;
    const slacks: CurrentEvent[] = [];
    let previous = dayParams(from - DAY_MS);
    for (let day = from; day < to; day += DAY_MS) {
      const params = dayParams(day);
      slacks.push(...slacksOfDay(day, params, previous, axisOnly));
      previous = params;
    }
    return [...slacks, ...extrema(from, to)].sort(byTime);
  }

  return {
    floodDirection,
    ebbDirection,
    getAxisEventsForReduction: (span: TimeSpan) => eventsByDay(span, true),

    getTimelinePrediction({ start, end, timeFidelity }: CurrentTimelineInput): CurrentPoint[] {
      checkTimeSpan({ start, end });
      const timeline = getTimeline(start, end, timeFidelity);
      const getParams = createParamsFactory({
        constituents,
        constituentModels: models,
        fundamentals,
        start: timeline.items[0],
        endHour: timeline.hours[timeline.hours.length - 1],
      })();
      const getMinorParams = hasMinor
        ? createParamsFactory({
            constituents: minor,
            constituentModels: models,
            fundamentals,
            start: timeline.items[0],
            endHour: timeline.hours[timeline.hours.length - 1],
          })()
        : undefined;

      return timeline.items.map((time, i) => {
        const hour = timeline.hours[i];
        const speed = evalH(hour, getParams(hour));
        if (!getMinorParams)
          return { time, hour, speed, ...axialVector(speed, floodDirection, ebbDirection) };
        const v = evalH(hour, getMinorParams(hour));
        const magnitude = Math.hypot(speed, v);
        // NOAA's positive minor axis is clockwise from the major axis (https://tidesandcurrents.noaa.gov/publications/techrpt21.pdf, p. 37).
        const direction =
          magnitude === 0 || azimuth === undefined
            ? undefined
            : wrapDirection(azimuth + Math.atan2(v, speed) / d2r);
        return {
          time,
          hour,
          speed,
          magnitude,
          ...(direction === undefined && magnitude > 0 && { magnitudeIsKnown: true }),
          ...withDirection(direction),
        };
      });
    },

    /**
     * Events over whole UTC days covering [start, end]. Each day's slacks are
     * searched from its own midnight, the first bracket opening on the day
     * before's params (`daySlacks`), and maxima come from the per-day search in
     * `findExtremes`. The list for any range is therefore a concatenation of
     * per-day lists that never depends on the range asked for, and a slack at
     * midnight belongs to one day.
     */
    getEventsPrediction(span: TimeSpan): CurrentEvent[] {
      return eventsByDay(span, false);
    },
  };
}

export interface SubordinateCurrentOptions {
  /** Time adjustment in seconds for slack before flood (NOAA publishes minutes; multiply by 60). */
  slackBeforeFloodOffset: number;
  /** Time adjustment in seconds for slack before ebb. */
  slackBeforeEbbOffset: number;
  /** Time adjustment in seconds for max flood. */
  floodTimeOffset: number;
  /** Time adjustment in seconds for max ebb. */
  ebbTimeOffset: number;
  /** Speed scale at max flood. */
  floodSpeedRatio: number;
  /** Speed scale at max ebb. */
  ebbSpeedRatio: number;
  /** Mean flood direction at the subordinate, degrees true. Omit when unknown. */
  floodDirection?: number;
  /** Mean ebb direction at the subordinate, degrees true. Omit when unknown. */
  ebbDirection?: number;
}

/**
 * NOAA's subordinate current reduction over reference events a caller already
 * holds: maxima and minima are time-shifted and speed-scaled per signed phase; a
 * slack takes the offset of the phase it PRECEDES (its next true maximum)
 * and its speed becomes exactly zero. Sorted, since unequal offsets can
 * reorder neighbours.
 */
export function reduceCurrentEvents(
  refEvents: CurrentEvent[],
  offsets: SubordinateCurrentOptions,
): CurrentEvent[] {
  const shift = (time: Date, seconds: number) => new Date(time.getTime() + seconds * 1000);

  return refEvents
    .map((event, i): CurrentEvent => {
      switch (event.kind) {
        case "maxFlood":
        case "minFlood":
          return {
            time: shift(event.time, offsets.floodTimeOffset),
            speed: event.speed * offsets.floodSpeedRatio,
            kind: event.kind,
            ...withDirection(offsets.floodDirection),
          };
        case "maxEbb":
        case "minEbb":
          return {
            time: shift(event.time, offsets.ebbTimeOffset),
            speed: event.speed * offsets.ebbSpeedRatio,
            kind: event.kind,
            ...withDirection(offsets.ebbDirection),
          };
        case "slack": {
          const next = refEvents
            .slice(i + 1)
            .find((e) => e.kind === "maxFlood" || e.kind === "maxEbb");
          const offset =
            next?.kind === "maxEbb" ? offsets.slackBeforeEbbOffset : offsets.slackBeforeFloodOffset;
          return { time: shift(event.time, offset), speed: 0, kind: "slack" };
        }
      }
    })
    .sort(byTime);
}

/**
 * Half-cosine between each pair of neighbouring knots:
 * v(t) = mid + half·cos(π·u), u = (t − t₁)/(t₂ − t₁). It is how NOAA draws a
 * subordinate's curve too. Outside the bracketed span (a caller's events don't
 * reach, or the reference has none that do) the nearest knot's value holds flat.
 */
function halfCosineCurve(knots: { time: Date; value: number }[], items: Date[]): number[] {
  if (knots.length < 2) return items.map(() => knots[0]?.value ?? 0);
  let i = 0;
  return items.map((item) => {
    const t = item.getTime();
    while (i + 2 < knots.length && knots[i + 1].time.getTime() <= t) i++;
    const t1 = knots[i].time.getTime();
    const t2 = knots[i + 1].time.getTime();
    const v1 = knots[i].value;
    const v2 = knots[i + 1].value;
    const u = Math.min(1, Math.max(0, (t - t1) / (t2 - t1)));
    return (v1 + v2) / 2 + ((v1 - v2) / 2) * Math.cos(Math.PI * u);
  });
}

/**
 * Signed speed at one instant along events that bracket it — the same
 * half-cosine the subordinate timeline draws, for a caller already holding
 * the events (a map full of pins hanging off one reference searches that
 * reference once and reduces per pin).
 */
export function currentSpeedAt(events: CurrentEvent[], time: Date): number {
  return halfCosineCurve(
    events.map((e) => ({ time: e.time, value: e.speed })),
    [time],
  )[0];
}

/** How far past the window to look for an event: a year, the slowest cycle (SA) in the catalog. */
const MAX_EVENT_SEARCH_DAYS = 366;

/**
 * A subordinate current station: no constituents of its own. Its events are
 * the reference predictor's events reduced through NOAA's Current-Tables
 * offsets, and its timeline is a half-cosine drawn through those event knots
 * — a drawing of the table, not a prediction of the water between its rows.
 */
export function createSubordinateCurrentPredictor(
  reference: CurrentPredictor,
  offsets: SubordinateCurrentOptions,
): CurrentPredictor {
  // Enough pad that every event whose reduced time lands inside the requested
  // window has its reference pre-image inside the searched window.
  const eventPadMs =
    (Math.max(
      Math.abs(offsets.slackBeforeFloodOffset),
      Math.abs(offsets.slackBeforeEbbOffset),
      Math.abs(offsets.floodTimeOffset),
      Math.abs(offsets.ebbTimeOffset),
    ) +
      3600) *
    1000;

  function getEventsPrediction({ start, end }: TimeSpan): CurrentEvent[] {
    checkTimeSpan({ start, end });
    const search = reference.getAxisEventsForReduction ?? reference.getEventsPrediction;
    const from = new Date(start.getTime() - eventPadMs);
    const to = end.getTime() + eventPadMs;
    const slackOffsets = [offsets.slackBeforeFloodOffset, offsets.slackBeforeEbbOffset];
    const canLand = (time: Date) =>
      slackOffsets.some((seconds) => {
        const shifted = time.getTime() + seconds * 1000;
        return shifted >= start.getTime() && shifted <= end.getTime();
      });
    // A slack takes the offset of the maximum after it, which can be past `to`:
    // look further until every slack that could land in the window has one.
    for (let days = 0; ; days = Math.min(days * 2 || 1, MAX_EVENT_SEARCH_DAYS)) {
      const refEvents = search.call(reference, {
        start: from,
        end: new Date(to + days * 86_400_000),
      });
      const lastMax = refEvents.findLastIndex((e) => e.kind === "maxFlood" || e.kind === "maxEbb");
      const unresolved =
        slackOffsets[0] !== slackOffsets[1] &&
        refEvents.slice(lastMax + 1).some((e) => e.kind === "slack" && canLand(e.time));
      if (!unresolved || days === MAX_EVENT_SEARCH_DAYS) {
        return reduceCurrentEvents(refEvents, offsets).filter(
          (e) => e.time >= start && e.time <= end,
        );
      }
    }
  }

  /**
   * Events from at or before `first` to at or after `last`. Neighbours are
   * usually 3 to 6 h apart, but can be over 14 h where a diurnal current
   * weakens, so widen until both sides have one. A reference with no events
   * within a year either side has none to find.
   */
  function bracketingEvents(first: Date, last: Date): CurrentEvent[] {
    const limitMs = MAX_EVENT_SEARCH_DAYS * DAY_MS;
    for (let padMs = 8 * HOUR_MS; ; padMs = Math.min(padMs * 2, limitMs)) {
      const events = getEventsPrediction({
        start: new Date(first.getTime() - padMs),
        end: new Date(last.getTime() + padMs),
      });
      const bracketed =
        events.length > 0 && events[0].time <= first && events[events.length - 1].time >= last;
      if (bracketed || padMs === limitMs) return events;
    }
  }

  return {
    floodDirection: offsets.floodDirection,
    ebbDirection: offsets.ebbDirection,
    getEventsPrediction,

    getTimelinePrediction({ start, end, timeFidelity }: CurrentTimelineInput): CurrentPoint[] {
      checkTimeSpan({ start, end });
      const timeline = getTimeline(start, end, timeFidelity);
      if (timeline.items.length === 0) return [];
      const events = bracketingEvents(timeline.items[0], timeline.items[timeline.items.length - 1]);
      const values = halfCosineCurve(
        events.map((e) => ({ time: e.time, value: e.speed })),
        timeline.items,
      );
      return timeline.items.map((time, i) => ({
        time,
        hour: timeline.hours[i],
        speed: values[i],
        ...axialVector(values[i], offsets.floodDirection, offsets.ebbDirection),
      }));
    },
  };
}

export interface SlackWindow {
  start: Date;
  end: Date;
}

/**
 * The runs of time when full current speed stays below `threshold` knots.
 * Endpoints are interpolated threshold crossings. A window still open at the frame edge ends at the edge.
 */
export function slackWindows(
  timeline: Pick<CurrentPoint, "time" | "speed" | "magnitude" | "magnitudeIsKnown" | "direction">[],
  threshold: number,
): SlackWindow[] {
  if (
    timeline.some(
      (p) =>
        p.magnitude !== undefined &&
        ((p.magnitudeIsKnown === true && p.magnitude > 0) ||
          p.magnitude > Math.abs(p.speed) + 1e-9),
    )
  ) {
    return slackRuns(timeline, [], threshold);
  }
  if (timeline.length === 0) return [];

  // Signed distance out of the band — negative inside, zero at the edge.
  const out = (s: Pick<CurrentPoint, "time" | "speed">) => Math.abs(s.speed) - threshold;

  const windows: SlackWindow[] = [];
  let from: Date | undefined = out(timeline[0]) <= 0 ? timeline[0].time : undefined;
  for (let i = 1; i < timeline.length; i++) {
    const a = timeline[i - 1];
    const b = timeline[i];
    const inA = out(a) <= 0;
    const inB = out(b) <= 0;
    if (!inA && inB) {
      from = bandCrossing(a, b, threshold);
    }
    if (inA && !inB) {
      if (from) windows.push({ start: from, end: bandCrossing(a, b, threshold) });
      from = undefined;
    }
  }
  // A window open at the frame edge is real water; it just has no visible end.
  if (from) windows.push({ start: from, end: timeline[timeline.length - 1].time });
  return windows;
}
