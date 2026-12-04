import type { CurrentEvent, CurrentEventKind, CurrentPoint, SlackWindow } from "../currents.js";
import { bandCrossing, interpolate } from "./series.js";

/** The fields of a timeline sample that a reading needs. */
export type CurrentSample = Pick<
  CurrentPoint,
  "time" | "speed" | "magnitude" | "magnitudeIsKnown" | "direction"
>;

const isUnknownVector = (point: CurrentSample): boolean =>
  point.magnitudeIsKnown === true && point.direction === undefined && (point.magnitude ?? 0) > 0;

const hasIndependentSpeed = (point: CurrentSample): boolean =>
  (point.magnitudeIsKnown === true && (point.magnitude ?? 0) > 0) ||
  (point.magnitude !== undefined && point.magnitude > Math.abs(point.speed) + 1e-9);

function rotaryAt(timeline: CurrentSample[], time: Date): boolean {
  const at = time.getTime();
  let hi = timeline.findIndex((point) => point.time.getTime() >= at);
  if (hi < 0) hi = timeline.length - 1;
  const lo = hi > 0 && at < timeline[hi].time.getTime() ? hi - 1 : hi;
  return [timeline[lo], timeline[hi]].some(
    (point) => point !== undefined && hasIndependentSpeed(point),
  );
}

/** Flood and ebb set in degrees true, as a station publishes them. */
export interface Directions {
  flood?: number;
  ebb?: number;
}

/** The phase of the tide a current reading falls in. */
export type CurrentState =
  "Slack" | "Max flood" | "Max ebb" | "Minimum flood" | "Minimum ebb" | "Flooding" | "Ebbing";

/** The full current vector at an instant. */
export interface CurrentVector {
  magnitude: number;
  /** Predicted set in degrees true; absent at zero speed or when unknown. */
  direction?: number;
}

/** The lead reading at an instant: phase, signed major-axis speed, and the full vector. */
export interface CurrentReading extends CurrentVector {
  state: CurrentState;
  speed: number;
}

/** The 16 compass points as abbreviations, clockwise from north. */
export const COMPASS_POINTS: readonly string[] =
  "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");

/** The 16 compass points as spoken words, in the order of {@link COMPASS_POINTS}. */
export const SPOKEN_COMPASS_POINTS: readonly string[] = [
  "north",
  "north-northeast",
  "northeast",
  "east-northeast",
  "east",
  "east-southeast",
  "southeast",
  "south-southeast",
  "south",
  "south-southwest",
  "southwest",
  "west-southwest",
  "west",
  "west-northwest",
  "northwest",
  "north-northwest",
];

/** The index into the compass point lists nearest a bearing in degrees. */
export function compassIndex(degrees: number): number {
  return ((Math.round(degrees / 22.5) % 16) + 16) % 16;
}

/** A bearing in degrees true as a 16-point compass abbreviation. */
export function compass16(degrees: number): string {
  return COMPASS_POINTS[compassIndex(degrees)];
}

/** Signed speed at `time`, linearly interpolated; undefined outside the timeline. */
export function speedAt(timeline: CurrentSample[], time: Date): number | undefined {
  return interpolate(timeline, time, (p) => p.speed);
}

/** The current vector at `time`, interpolated through bearings; undefined outside the timeline. */
export function vectorAt(
  timeline: CurrentSample[],
  time: Date,
  directions: Directions,
): CurrentVector | undefined {
  const speed = speedAt(timeline, time);
  if (speed === undefined) return undefined;
  const at = time.getTime();
  let lo = 0;
  let hi = timeline.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (timeline[mid].time.getTime() <= at) lo = mid;
    else hi = mid;
  }
  const a = timeline[lo];
  const b = timeline[hi];
  const span = b.time.getTime() - a.time.getTime();
  const mix = span === 0 ? 0 : (at - a.time.getTime()) / span;
  if (mix === 0 || mix === 1) {
    const p = mix === 0 ? a : b;
    const magnitude = p.magnitude ?? Math.abs(speed);
    const direction =
      p.magnitude === undefined ? (speed >= 0 ? directions.flood : directions.ebb) : p.direction;
    return { magnitude, ...(magnitude > 1e-9 && direction !== undefined && { direction }) };
  }
  if (isUnknownVector(a) || isUnknownVector(b)) {
    const am = a.magnitude ?? Math.abs(a.speed);
    const bm = b.magnitude ?? Math.abs(b.speed);
    return { magnitude: am + (bm - am) * mix };
  }
  // Scalar phase bearings need not be reciprocal; their reversal must not synthesize crossflow.
  const axialReversal =
    !a.magnitudeIsKnown &&
    !b.magnitudeIsKnown &&
    a.magnitude === Math.abs(a.speed) &&
    b.magnitude === Math.abs(b.speed) &&
    a.speed * b.speed < 0;
  if (a.magnitude === undefined || b.magnitude === undefined || axialReversal) {
    const magnitude = Math.abs(speed);
    const direction = axialReversal
      ? (speed >= 0 === a.speed >= 0 ? a : b).direction
      : speed >= 0
        ? directions.flood
        : directions.ebb;
    return { magnitude, ...(magnitude > 1e-9 && direction !== undefined && { direction }) };
  }
  if (
    (a.magnitude !== 0 && a.direction === undefined) ||
    (b.magnitude !== 0 && b.direction === undefined)
  ) {
    return { magnitude: a.magnitude + (b.magnitude - a.magnitude) * mix };
  }
  // Interpolate vectors so north crossings and opposing flows retain their physical meaning.
  const radians = Math.PI / 180;
  const x =
    a.magnitude * Math.sin((a.direction ?? 0) * radians) * (1 - mix) +
    b.magnitude * Math.sin((b.direction ?? 0) * radians) * mix;
  const y =
    a.magnitude * Math.cos((a.direction ?? 0) * radians) * (1 - mix) +
    b.magnitude * Math.cos((b.direction ?? 0) * radians) * mix;
  const magnitude = Math.hypot(x, y);
  const direction = (((Math.atan2(x, y) / radians) % 360) + 360) % 360;
  return { magnitude, ...(magnitude > 1e-9 && { direction }) };
}

/** The lead reading at `time`: Slack, maximum, or minimum within a second of an event, otherwise the flooding or ebbing phase. */
export function readCurrent(
  time: Date,
  timeline: CurrentSample[],
  events: CurrentEvent[],
  directions: Directions,
): CurrentReading | undefined {
  const speed = speedAt(timeline, time);
  const vector = vectorAt(timeline, time, directions);
  if (speed === undefined || vector === undefined) return undefined;
  const near = (e: CurrentEvent) => Math.abs(e.time.getTime() - time.getTime()) <= 1000;
  if (
    events.some(
      (e) =>
        e.kind === "slack" &&
        near(e) &&
        (e.verifiedZero ||
          !rotaryAt(timeline, e.time) ||
          (vectorAt(timeline, e.time, directions)?.magnitude ?? Infinity) < 1e-9),
    )
  ) {
    return { state: "Slack", speed, ...vector };
  }
  const max = events.find((e) => e.kind !== "slack" && near(e));
  const state: CurrentState = max
    ? max.kind === "maxFlood"
      ? "Max flood"
      : max.kind === "maxEbb"
        ? "Max ebb"
        : max.kind === "minFlood"
          ? "Minimum flood"
          : "Minimum ebb"
    : speed >= 0
      ? "Flooding"
      : "Ebbing";
  return { state, speed, ...vector };
}

/** One direction's maxima as unsigned speeds, so floods rank against floods and ebbs against ebbs. */
export function maxSpeeds(
  events: CurrentEvent[],
  kind: Extract<CurrentEventKind, "maxFlood" | "maxEbb">,
): number[] {
  return events.filter((e) => e.kind === kind).map((e) => Math.abs(e.speed));
}

/** The default full-speed threshold for slack windows, in knots. */
export const DEFAULT_SLACK_THRESHOLD = 0.5;

/** The workable window around one slack: where full current speed stays within `threshold`, clamped to the series and holding the slack itself; undefined when the instant is outside the series or the samples do not reach the threshold. */
export function slackWindowAround(
  timeline: CurrentSample[],
  slack: Date,
  threshold: number,
): SlackWindow | undefined {
  if (
    timeline.some(
      (p) =>
        (p.magnitudeIsKnown === true && (p.magnitude ?? 0) > 0) ||
        (p.magnitude !== undefined && p.magnitude > Math.abs(p.speed) + 1e-9),
    )
  ) {
    return rotaryWindows(timeline, threshold).find((w) => w.start <= slack && slack <= w.end);
  }
  const n = timeline.length;
  const at = slack.getTime();
  if (
    threshold <= 0 ||
    n === 0 ||
    at < timeline[0].time.getTime() ||
    at > timeline[n - 1].time.getTime()
  ) {
    return undefined;
  }
  const ms = (i: number) => timeline[i].time.getTime();
  const inBand = (i: number) => Math.abs(timeline[i].speed) <= threshold;
  let i = n - 1;
  while (ms(i) > at) i--;
  let k: number;
  if (inBand(i)) k = i;
  else if (i + 1 < n && inBand(i + 1)) k = i + 1;
  else if (i + 1 < n && timeline[i].speed > 0 !== timeline[i + 1].speed > 0) {
    // A reversal between two out-of-band samples crosses the band along the straight segment of signed speed.
    const a = Math.abs(timeline[i].speed);
    const span = a + Math.abs(timeline[i + 1].speed);
    const dt = ms(i + 1) - ms(i);
    return {
      start: new Date(Math.min(at, ms(i) + (dt * (a - threshold)) / span)),
      end: new Date(Math.max(at, ms(i) + (dt * (a + threshold)) / span)),
    };
  } else return undefined;
  let lo = k;
  while (lo > 0 && inBand(lo - 1)) lo--;
  let hi = k;
  while (hi < n - 1 && inBand(hi + 1)) hi++;
  const start = lo > 0 ? bandCrossing(timeline[lo - 1], timeline[lo], threshold) : timeline[0].time;
  const end =
    hi < n - 1 ? bandCrossing(timeline[hi], timeline[hi + 1], threshold) : timeline[n - 1].time;
  return {
    start: new Date(Math.min(at, start.getTime())),
    end: new Date(Math.max(at, end.getTime())),
  };
}

function rotaryWindows(timeline: CurrentSample[], threshold: number): SlackWindow[] {
  if (threshold <= 0 || timeline.length === 0) return [];
  const windows: SlackWindow[] = [];
  if (timeline.length === 1)
    return (timeline[0].magnitude ?? Math.abs(timeline[0].speed)) <= threshold
      ? [{ start: timeline[0].time, end: timeline[0].time }]
      : [];
  for (let i = 0; i < timeline.length - 1; i++) {
    const pair = timeline.slice(i, i + 2);
    const start = pair[0].time.getTime(),
      duration = pair[1].time.getTime() - start;
    if (duration <= 0) continue;
    const speed = (f: number) => vectorAt(pair, new Date(start + duration * f), {})!.magnitude;
    const q0 = speed(0) ** 2,
      qm = speed(0.5) ** 2,
      q1 = speed(1) ** 2;
    const a = 2 * (q0 + q1 - 2 * qm),
      b = q1 - q0 - a;
    const mid = a > 1e-15 ? Math.max(0, Math.min(1, -b / (2 * a))) : q0 <= q1 ? 0 : 1;
    if (speed(mid) > threshold) continue;
    const edge = (lo: number, hi: number, insideAtHi: boolean) => {
      for (let n = 0; n < 32; n++) {
        const f = (lo + hi) / 2;
        if (speed(f) <= threshold === insideAtHi) hi = f;
        else lo = f;
      }
      return (lo + hi) / 2;
    };
    const left = speed(0) <= threshold ? 0 : edge(0, mid, true);
    const right = speed(1) <= threshold ? 1 : edge(mid, 1, false);
    const next = {
      start: new Date(start + duration * left),
      end: new Date(start + duration * right),
    };
    const previous = windows.at(-1);
    if (previous && next.start <= previous.end) previous.end = next.end;
    else windows.push(next);
  }
  return windows;
}

/** A comfort-current window and the zero-current events it contains. */
export interface CurrentWindow extends SlackWindow {
  slackTimes: Date[];
}

/** Measured windows with the actual slack moments falling inside each one. */
export function currentWindows(
  timeline: CurrentSample[],
  events: CurrentEvent[],
  threshold: number,
): CurrentWindow[] {
  return slackRuns(timeline, events, threshold).map((window) => ({
    ...window,
    slackTimes: events
      .filter(
        (event) =>
          event.kind === "slack" &&
          event.time >= window.start &&
          event.time <= window.end &&
          readCurrent(event.time, timeline, [event], {})?.state === "Slack",
      )
      .map((event) => event.time),
  }));
}

/** Windows around slack events and qualifying minima, merged into runs; a slack with no window stays an exact instant. */
export function slackRuns(
  timeline: CurrentSample[],
  events: CurrentEvent[],
  threshold: number,
): SlackWindow[] {
  if (timeline.some(hasIndependentSpeed)) {
    const sampledVectors = new Map<number, CurrentSample>();
    if (events.length > 0) {
      for (const point of timeline) {
        if (point.direction === undefined && point.speed !== 0) continue;
        const time = point.time.getTime();
        if (!sampledVectors.has(time)) sampledVectors.set(time, point);
      }
    }
    const extrema = events.flatMap<CurrentSample>((event) => {
      if (
        event.kind === "slack" ||
        event.time < timeline[0].time ||
        event.time > timeline[timeline.length - 1].time ||
        rotaryAt(timeline, event.time)
      )
        return [];
      const sample = sampledVectors.get(event.time.getTime());
      if (!sample) return [{ time: event.time, speed: event.speed }];
      if (sample.speed === event.speed || Math.sign(sample.speed) !== Math.sign(event.speed))
        return [];
      return [{ ...sample, speed: event.speed, magnitude: Math.abs(event.speed) }];
    });
    const times = new Set(extrema.map((event) => event.time.getTime()));
    const augmented = [
      ...timeline.filter((point) => !times.has(point.time.getTime())),
      ...extrema,
    ].sort((a, b) => a.time.getTime() - b.time.getTime());
    const windows = rotaryWindows(augmented, threshold);
    const first = timeline[0].time;
    const last = timeline[timeline.length - 1].time;
    for (const event of events) {
      if (
        event.kind === "slack" &&
        event.time >= first &&
        event.time <= last &&
        readCurrent(event.time, timeline, [event], {})?.state === "Slack" &&
        !windows.some((window) => event.time >= window.start && event.time <= window.end)
      ) {
        windows.push({ start: event.time, end: event.time });
      }
    }
    return windows.sort((a, b) => a.start.getTime() - b.start.getTime());
  }
  const first = timeline[0]?.time.getTime();
  const last = timeline[timeline.length - 1]?.time.getTime();
  const extrema = events.filter(
    (e) => e.kind !== "slack" && e.time.getTime() >= first && e.time.getTime() <= last,
  );
  const times = new Set(extrema.map((e) => e.time.getTime()));
  const augmented = [
    ...timeline.filter((p) => !times.has(p.time.getTime())),
    ...extrema.map((e) => ({ time: e.time, speed: e.speed })),
  ].sort((a, b) => a.time.getTime() - b.time.getTime());
  const windows = events
    .filter(
      (e) =>
        e.time.getTime() >= first &&
        e.time.getTime() <= last &&
        (e.kind === "slack" ||
          (threshold > 0 &&
            (e.kind === "minFlood" || e.kind === "minEbb") &&
            Math.abs(e.speed) <= threshold)),
    )
    .flatMap((e) => {
      const samples = e.kind === "slack" ? timeline : augmented;
      const window = slackWindowAround(samples, e.time, threshold);
      return window ? [window] : e.kind === "slack" ? [{ start: e.time, end: e.time }] : [];
    });
  if (threshold > 0) {
    augmented.forEach((point, index) => {
      if (
        Math.abs(point.speed) <= threshold &&
        (index === 0 || Math.abs(augmented[index - 1].speed) > threshold)
      ) {
        const window = slackWindowAround(augmented, point.time, threshold);
        if (window) windows.push(window);
      }
    });
  }
  windows.sort((a, b) => a.start.getTime() - b.start.getTime());
  const runs: SlackWindow[] = [];
  for (const window of windows) {
    const previous = runs.at(-1);
    if (previous && window.start <= previous.end) {
      previous.end = new Date(Math.max(previous.end.getTime(), window.end.getTime()));
    } else runs.push(window);
  }
  return runs;
}
