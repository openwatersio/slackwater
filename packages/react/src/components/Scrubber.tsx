import { label } from "../utils/labels.js";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type TouchEvent,
  type ReactNode,
} from "react";

import {
  EDGE_MS,
  NEAR_NOW_MS,
  PX_PER_HOUR,
  UNIT_MS,
  adjacentTarget,
  commentary,
  dayRowHit,
  magnetTarget,
  reachable,
  rides,
  scrubberStops,
  type Stop,
  type StopKind,
} from "../utils/scrubber.js";
import type { TideState } from "../utils/tide.js";
import {
  chartTime,
  dayAnchor,
  dayLabel,
  days,
  shortDate,
  spokenTime,
  sunBands,
  type Band,
  type Day,
} from "../utils/time.js";

export const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const HOUR = 3_600_000;
/** How far either side of its moment the server render draws: all a 720 px strip shows. */
const FIRST_REACH_MS = 20 * HOUR;
/** Half the widest day-row label, a sunrise pill or "Yesterday", which outgrow the event times' `EDGE_MS`. */
const DAY_LABEL_REACH_MS = 2 * EDGE_MS;
/** The strip's fixed rows, shared by every track. */
export const G = {
  topPad: 160,
  pillTop: 124,
  plotTop: 170,
  plotBottom: 320,
  eventTimeY: 338,
  dayY: 364,
  sunDotY: 378,
  dateY: 381,
  height: 396,
};
/** Taps below this line belong to the day, date, and sun row. */
const DAY_ROW_Y = (G.eventTimeY + G.dayY) / 2;
const PILL_HEIGHT = 30;
const REST_MS = 450;
const OPEN_FROM_MS = 2 * HOUR;
const OPEN_DURATION_MS = 650;
const FADE_MS = 0.75 * HOUR;
/** Clear space around dots and the now dot. */
export const HALO_GAP = 2.5;

export const C = {
  line: "var(--sw-graph-line, #38bdf8)",
  go: "var(--sw-go, #88b868)",
  foam: "var(--sw-foam, #e4f0e4)",
  canvas: "var(--sw-canvas, #05122a)",
  night: "var(--sw-night, #00101f)",
  day: "var(--sw-daylight, #a8cae0)",
  paper: "var(--sw-paper, #fcfcfc)",
  sunrise: "var(--sw-sunrise, #f0d890)",
  flood: "var(--sw-flood, #4a9fd8)",
  ebb: "var(--sw-ebb, #e8a33d)",
  sun: "var(--sw-sun, #f0c860)",
  high: "var(--sw-graph-high, #2dd4bf)",
  low: "var(--sw-graph-low, #fbbf24)",
};

/** The horizontal mapping: a constant 18 px per hour from the first sample. */
export interface Geometry {
  start: number;
  end: number;
  width: number;
  x: (t: number) => number;
}

/** A stretch of the strip, in ms. */
export interface Stretch {
  from: number;
  to: number;
}

/** The samples that draw `view`: those inside it, and the nearest one beyond each end. */
export function samplesIn<T extends { time: Date }>(samples: T[], view: Stretch): T[] {
  let a = 0;
  while (a + 1 < samples.length && samples[a + 1].time.getTime() <= view.from) a++;
  let b = samples.length - 1;
  while (b > a && samples[b - 1].time.getTime() >= view.to) b--;
  return a === 0 && b === samples.length - 1 ? samples : samples.slice(a, b + 1);
}

/** What a track draws with: the shared rows and masks, placed on its own layers. */
export interface StripKit {
  id: string;
  g: Geometry;
  bounded: boolean;
  /** Undefined until the client reads the clock, so nothing is drawn as past or as now. */
  now: number | undefined;
  /** The stretch drawn: the reader's first view on the server, the whole strip once mounted. */
  view: Stretch;
  /** Whether a mark at `t`, reaching `reach` ms either side of it, shows in `view`. */
  shows: (t: number, reach?: number) => boolean;
  /** Event marks and labels for a moment already passed fade to 45%. */
  past: (t: number) => number;
  /** The mask that dims everything left of now to 35%. */
  pastMask: string;
  /** Day and night shading, clipped beneath `curve` (an SVG path) and fading down the strip. */
  shade: (curve: string) => ReactNode;
  /** The event-time row. */
  eventTimes: (
    times: number[],
    style?: { fill: string; fontSize: number; fontWeight: number; opacity?: number; y?: number },
  ) => ReactNode;
  /** Day names, dates, sun times and sun dots. */
  dayChrome: ReactNode;
}

export interface Lead {
  content: ReactNode;
  /** The lead and its dated clock, read as one: the slider's value. */
  spoken: string;
}

export interface Comment {
  content: ReactNode;
  spoken: string;
  /** Where activating the pill goes. */
  to?: number;
  /** Ink for a warning about the selected instant rather than the next stop. */
  color?: string;
}

/** One kind of strip: its data span, curve, lead, and stops. */
export interface Track {
  hasMaxTimes?: boolean;
  label: string;
  start: number;
  end: number;
  /** The curve's y at `t`, which the riding dot follows. */
  y: (t: number) => number;
  /** The riding dot's diameter and glow radius. `color` inks it by the moment it reads; white where it gives none, and when left out. */
  dot: { size: number; glow: number; color?: (t: number) => string | undefined };
  /** The water stops the commentary walks. */
  stops: Stop[];
  /** The magnet's targets among the reachable stops, inside [first, last]. */
  targets: (stops: Stop[], first: number, last: number) => number[];
  lead: (t: number) => Lead | undefined;
  /** Replaces the plain next-stop commentary, as the fast-tide warning does. */
  comment?: (t: number, stops: Stop[]) => Comment | undefined;
  draw: (kit: StripKit) => ReactNode;
}

export interface ScrubberProps {
  track: Track;
  /** Pad a finite prediction window so its first and last samples can reach the center line. */
  bounded?: boolean;
  timezone: string;
  latitude: number;
  longitude: number;
  locale?: string;
  /** Without it, the server and first client render claim no now, and the clock is read on mount. */
  now?: number;
  /** The moment the strip opens on, in the server render too, with no glide from now; later changes are ignored. */
  selected?: number;
  className?: string;
  /** Called once with each new time under the center line, and with the current time when `onSelect` itself changes. */
  onSelect?: (time: number) => void;
  /** A new object moves the selection to `time`, once data covers it. */
  moveTo?: { time: number };
  /** Called when the Now pill is activated, with the fresh now. */
  onNow?: (now: number) => void;
  /** Called with the selection and the viewport's span in ms as either changes. */
  onView?: (time: number, span: number) => void;
  /** Called with the strip's now each time it reads one: the `now` prop, or its own clock once mounted. */
  onClock?: (now: number) => void;
}

const SYMBOL = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** SF Symbols `sunrise` and `sunset`: a sun on the horizon with an arrow up or down. */
export function SunPath({ rising }: { rising: boolean }) {
  return (
    <g {...SYMBOL}>
      <path d="M1 11h14M4.5 11a3.5 3.5 0 0 1 7 0M2.5 8l1 .6M13.5 8l-1 .6M8 5.6v1" />
      <path d={rising ? "M8 4.5V0.8M6.3 2.4 8 0.8 9.7 2.4" : "M8 0.8v3.7M6.3 2.9 8 4.5 9.7 2.9"} />
    </g>
  );
}

/** SF Symbols `arrow.forward` / `arrow.backward`. */
function NowChevron({ forward }: { forward: boolean }) {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
      <path {...SYMBOL} d={forward ? "M4 2l4 4-4 4" : "M8 2 4 6l4 4"} />
    </svg>
  );
}

function ArrowPath({ forward }: { forward: boolean }) {
  return <path {...SYMBOL} d={forward ? "M2 6h11M9 2l4 4-4 4" : "M14 6H3M7 2 3 6l4 4"} />;
}

export function Arrow({ forward }: { forward: boolean }) {
  return (
    <svg width={16} height={12} viewBox="0 0 16 12" aria-hidden="true">
      <ArrowPath forward={forward} />
    </svg>
  );
}

/** The water going both ways: SF Symbol arrow.right.and.line.vertical.and.arrow.left. */
export function SlackGlyph({ closing = false }: { closing?: boolean } = {}) {
  return (
    <svg
      width={16}
      height={12}
      viewBox="0 0 16 12"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={
          closing
            ? "M8 1v10M5.5 6H1M3 4 1 6l2 2M10.5 6H15M13 4l2 2-2 2"
            : "M8 1v10M1 6h4.5M3.5 4l2 2-2 2M15 6h-4.5M12.5 4l-2 2 2 2"
        }
      />
    </svg>
  );
}

export const GLYPH = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** SF Symbols `arrow.up.to.line` / `arrow.down.to.line` in a 12-unit box: arrives and stops. */
export function toBarPath(high: boolean) {
  return high
    ? "M2 1.5h8M6 11V4.5M2.8 7.7 6 4.5l3.2 3.2"
    : "M2 10.5h8M6 1v6.5M2.8 4.3 6 7.5l3.2-3.2";
}

/** SF Symbol `arrow.up`, centered on the origin: rotated to a set, the water goes this way. */
export const SET_ARROW_PATH = "M0 -5 L0 5 M-3.5 -1.5 L0 -5 L3.5 -1.5";

/** The tide's glyph: to-bar at a turn, `arrow.up.right` / `arrow.down.right` on the way to one. */
export function TideGlyph({ state, size = 13 }: { state: TideState; size?: number }) {
  const d =
    state === "High" || state === "Low"
      ? toBarPath(state === "High")
      : state === "Rising"
        ? "M2.5 9.5 9.5 2.5M4.5 2.5h5v5"
        : "M2.5 2.5l7 7M9.5 4.5v5h-5";
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path {...GLYPH} strokeWidth={1.7} d={d} />
    </svg>
  );
}

/** SF Symbols `arrow.up` / `arrow.down`. */
export function UpDownArrow({ up, size = 12 }: { up: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path {...SYMBOL} d={up ? "M6 10.5V1.5M2 5.5l4-4 4 4" : "M6 1.5v9M2 6.5l4 4 4-4"} />
    </svg>
  );
}

/** The symbol a commentary stop carries, after the app's `commentaryEventStop`. */
export function StopIcon({ kind }: { kind: StopKind }) {
  if (kind === "Slack" || kind === "Slack window") return <SlackGlyph />;
  if (kind === "Slack window closes") return <SlackGlyph closing />;
  if (kind === "Fastest rise" || kind === "Fastest fall")
    return <TideGlyph state={kind === "Fastest rise" ? "Rising" : "Falling"} />;
  if (kind === "High" || kind === "Low") return <UpDownArrow up={kind === "High"} />;
  if (
    kind === "Max flood" ||
    kind === "Max ebb" ||
    kind === "Minimum flood" ||
    kind === "Minimum ebb"
  )
    return null;
  if (kind !== "Sunrise" && kind !== "Sunset") return <Arrow forward={kind === "Flood"} />;
  return (
    <svg width={16} height={12} viewBox="0 0 16 12" aria-hidden="true">
      <SunPath rising={kind === "Sunrise"} />
    </svg>
  );
}

/** The plain commentary: the next water or sun stop with its countdown. */
export function nextStopComment(t: number, stops: Stop[], locale?: string): Comment | undefined {
  const c = commentary(t, stops, locale);
  return (
    c && {
      content: (
        <>
          {/* Spans, not bare text: two adjacent text nodes are one flex item, so the
              capsule's gap would vanish between a label and a countdown with no icon.
              The space between them draws nothing in a flex row but keeps the copied
              text "Max flood 2h 14m". */}
          <span>
            {c.stop.label === "Slack window closes" ? "Slack window" : label(c.stop.label, locale)}
          </span>
          <StopIcon kind={c.stop.label} /> <span>{c.duration}</span>
        </>
      ),
      spoken: c.spoken,
      to: c.stop.time,
      color: c.stop.color,
    }
  );
}

interface StripProps {
  track: Track;
  bounded: boolean;
  daysList: Day[];
  bands: Band[];
  now: number | undefined;
  view: Stretch;
  timezone: string;
  locale?: string;
}

const Strip = memo(function Strip({
  track,
  bounded,
  daysList,
  bands,
  now,
  view,
  timezone,
  locale,
}: StripProps) {
  const rowOffset = track.hasMaxTimes ? 20 : 0;
  const height = G.height + rowOffset;
  const id = useId().replace(/\W/g, "");
  const g = useMemo(() => geometry(track.start, track.end), [track.start, track.end]);
  const nowX = now === undefined ? 0 : Math.min(g.width, Math.max(0, g.x(now)));
  const past = (t: number) => (now !== undefined && t < now ? 0.45 : 1);
  const shows = (t: number, reach = 0) => t + reach >= view.from && t - reach <= view.to;
  const box = stretchBox(g, view, bounded);
  // A band's fades reach beyond its own span.
  const drawnBand = (b: Band) => b.to + FADE_MS >= view.from && b.from - FADE_MS <= view.to;

  const kit: StripKit = {
    id,
    g,
    bounded,
    now,
    view,
    shows,
    past,
    pastMask: `url(#${id}past)`,
    shade: (curve) => (
      <>
        <defs>
          <mask id={`${id}shade`} maskUnits="userSpaceOnUse">
            {/* Under the curve only, so the line is the shade's top edge. */}
            <path d={`${curve}L${g.width} ${height}L0 ${height}Z`} fill={`url(#${id}shadeFade)`} />
          </mask>
        </defs>
        <g mask={`url(#${id}shade)`}>
          {bands.map(
            (b, i) =>
              drawnBand(b) && (
                <rect
                  key={i}
                  x={g.x(b.from - FADE_MS)}
                  width={Math.max(0, g.x(b.to + FADE_MS) - g.x(b.from - FADE_MS))}
                  height={height}
                  fill={`url(#${id}band${i})`}
                  opacity={b.night ? 0.7 : 0.08}
                />
              ),
          )}
        </g>
      </>
    ),
    eventTimes: (times, style) =>
      times
        .filter((time) => shows(time, EDGE_MS))
        .map((time) => (
          <text
            key={time}
            x={g.x(time)}
            y={style?.y ?? G.eventTimeY}
            textAnchor="middle"
            fill={style?.fill ?? C.foam}
            opacity={(style?.opacity ?? 0.7) * past(time)}
            fontSize={style?.fontSize ?? 12}
            fontWeight={style?.fontWeight ?? 500}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {chartTime(time, timezone, locale)}
          </text>
        )),
    dayChrome: daysList.map((d) => {
      const mid = dayAnchor(d, bands, timezone);
      return (
        <g key={d.start}>
          {mid > g.start && mid < g.end && shows(mid, DAY_LABEL_REACH_MS) && (
            <>
              <text
                x={g.x(mid)}
                y={G.dayY + rowOffset}
                textAnchor="middle"
                fill={C.foam}
                fillOpacity={0.85}
                fontSize={13}
                fontWeight={600}
              >
                {dayLabel(d.start, now, timezone, locale)}
              </text>
              <text
                x={g.x(mid)}
                y={G.dateY + rowOffset}
                textAnchor="middle"
                fill={C.foam}
                fillOpacity={0.48}
                fontSize={10}
                fontWeight={500}
                fontFamily="ui-monospace, monospace"
              >
                {shortDate(d.start, timezone, locale)}
              </text>
            </>
          )}
          {(
            [
              [d.sunrise, "Sunrise"],
              [d.sunset, "Sunset"],
            ] as const
          ).map(([t, kind]) => {
            if (!t || t <= g.start || t >= g.end || !shows(t, DAY_LABEL_REACH_MS)) return null;
            const clock = chartTime(t, timezone, locale);
            // ponytail: monospace advance estimated at 0.6em; measure if a font breaks it.
            const width = 13 + 4 + clock.length * 6.6;
            const left = g.x(t) - width / 2;
            return (
              <g key={kind} color={C.sunrise}>
                <g transform={`translate(${left} ${G.dayY + rowOffset - 10}) scale(0.8125)`}>
                  <SunPath rising={kind === "Sunrise"} />
                </g>
                <text
                  x={left + 17}
                  y={G.dayY + rowOffset}
                  fill={C.sunrise}
                  fontSize={11}
                  fontWeight={500}
                  fontFamily="ui-monospace, monospace"
                >
                  {clock}
                </text>
                <circle cx={g.x(t)} cy={G.sunDotY + rowOffset} r={3.5} fill={C.sun} />
              </g>
            );
          })}
        </g>
      );
    }),
  };

  return (
    <svg
      width={box.width}
      height={height}
      // A stretch keeps the strip's coordinates and clips to them, so nothing beyond it shows.
      viewBox={box.partial ? `${box.left} 0 ${box.width} ${height}` : undefined}
      style={{
        display: "block",
        // Explicit, since a partial stretch's fills close to the whole strip's edges and a host stylesheet may show overflow.
        overflow: box.partial ? "hidden" : bounded ? "visible" : undefined,
      }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`${id}shadeFade`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={G.plotTop}
          y2={height}
        >
          <stop offset="0.35" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
        {bands.map((b, i) => {
          if (!drawnBand(b)) return null;
          const f = (2 * FADE_MS) / (b.to - b.from + 2 * FADE_MS);
          const color = b.night ? C.night : C.day;
          return (
            <linearGradient key={i} id={`${id}band${i}`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopOpacity={0} stopColor={color} />
              <stop offset={Math.min(0.5, f)} stopColor={color} />
              <stop offset={Math.max(0.5, 1 - f)} stopColor={color} />
              <stop offset="1" stopOpacity={0} stopColor={color} />
            </linearGradient>
          );
        })}
        <mask id={`${id}past`} maskUnits="userSpaceOnUse">
          <rect width={nowX} height={height} fill="#fff" fillOpacity={0.35} />
          <rect x={nowX} width={g.width - nowX} height={height} fill="#fff" />
        </mask>
      </defs>
      {track.draw(kit)}
    </svg>
  );
});

export function geometry(start: number, end: number): Geometry {
  return {
    start,
    end,
    width: ((end - start) / HOUR) * PX_PER_HOUR,
    x: (t) => ((t - start) / HOUR) * PX_PER_HOUR,
  };
}

/** The drawn box of `view` in strip coordinates; at a bounded strip's own ends it keeps room for the labels that overhang them. */
function stretchBox(g: Geometry, view: Stretch, bounded: boolean) {
  const partial = view.from > g.start || view.to < g.end;
  if (!partial) return { partial, left: 0, width: g.width };
  const overhang = bounded ? (EDGE_MS / HOUR) * PX_PER_HOUR : 0;
  const left = g.x(view.from) - (view.from === g.start ? overhang : 0);
  const right = g.x(view.to) + (view.to === g.end ? overhang : 0);
  return { partial, left, width: right - left };
}

/** The moment a host's `selected` opens on: inside the data, or none when it isn't a number. */
export function openingMoment(selected: number | undefined, start: number, end: number) {
  return Number.isFinite(selected) ? Math.min(end, Math.max(start, selected!)) : undefined;
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The empty strip, in place of one with too few samples to scale time. */
export function EmptyStrip({ message, className }: { message: string; className?: string }) {
  return (
    <div
      className={`flex items-center justify-center text-sm opacity-80 ${className ?? ""}`}
      style={{ height: G.height, background: C.canvas, color: "#fff" }}
    >
      {message}
    </div>
  );
}

/**
 * A continuously scrolling strip under a fixed reading line, after the app's
 * scrubber: the instant under the center line drives the lead reading, and
 * the pills name the next stop and the way back to now.
 */
export function Scrubber({
  track,
  bounded = false,
  timezone,
  latitude,
  longitude,
  locale,
  now: nowProp,
  selected: selectedProp,
  className,
  onSelect,
  moveTo,
  onNow,
  onView,
  onClock,
}: ScrubberProps) {
  const rowOffset = track.hasMaxTimes ? 20 : 0;
  // The server can't know the reader's clock, so neither it nor the hydrating render reads one.
  const [clock, setClock] = useState<number>();
  // Once: an Activity shown again keeps its clock, which only the Now pill and a page return resample.
  useIsomorphicLayoutEffect(() => setClock((c) => c ?? Date.now()), []);
  const mounted = clock !== undefined;
  const now = nowProp ?? clock;
  // A moment from a malformed link opens like none, rather than failing the render.
  const [initial] = useState(() => openingMoment(selectedProp, track.start, track.end));
  const g = useMemo(() => geometry(track.start, track.end), [track.start, track.end]);
  // A day either side, so the first night and the last have both their sun events.
  const daysList = useMemo(
    () => days(g.start - 24 * HOUR, g.end + 24 * HOUR, timezone, latitude, longitude),
    [g.start, g.end, timezone, latitude, longitude],
  );
  const bands = useMemo(() => sunBands(daysList), [daysList]);
  /** The strip's width in px, measured on open and on resize. */
  const [width, setWidth] = useState(0);
  const span = (width / PX_PER_HOUR) * HOUR;
  // Only stops the center line can reach are named or snapped to.
  const first = reachable(g.start, g.start, g.end, span, bounded);
  const last = reachable(g.end, g.start, g.end, span, bounded);
  const stops = useMemo(
    () => scrubberStops(track.stops, daysList, first, last),
    [track.stops, daysList, first, last],
  );
  const targets = useMemo(() => track.targets(stops, first, last), [track, stops, first, last]);

  const scroller = useRef<HTMLDivElement>(null);
  const [selection, setSelected] = useState<number>();
  // Until the opening places it: the host's moment, else now, else the middle of the data, which no reading claims.
  const moment = selection ?? initial ?? now ?? (g.start + g.end) / 2;
  // Before the opening the strip's width is unknown, so a moment holds to the data rather than what can center.
  const selected =
    bounded || selection === undefined ? Math.min(g.end, Math.max(g.start, moment)) : moment;
  /** Whether the strip knows its moment: a reading there is one the host or the clock chose. */
  const placed = initial !== undefined || now !== undefined;
  // The server draws only what a reader first sees around that moment; the client draws it all on mount.
  const center = mounted ? undefined : selected;
  const view = useMemo(
    () =>
      center === undefined
        ? { from: g.start, to: g.end }
        : {
            from: Math.max(g.start, center - FIRST_REACH_MS),
            to: Math.min(g.end, center + FIRST_REACH_MS),
          },
    [center, g.start, g.end],
  );
  // A selected moment opens at rest, its pills already showing.
  const [resting, setResting] = useState(initial !== undefined);
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A person scrolled since the last rest, so the magnet runs when it comes. */
  const userMoved = useRef(false);
  /** The exact instant a programmatic move is landing on. */
  const target = useRef<number | undefined>(undefined);
  /** A requested instant the loaded data doesn't reach yet. */
  const pending = useRef<number | undefined>(undefined);
  /** Where a selected moment's opening put the strip; that scroll is no move. */
  const placedAt = useRef<number | undefined>(undefined);
  const opening = useRef<number | undefined>(undefined);
  /** The opening glide hasn't come to rest, and nothing has stopped it. */
  const [arriving, setArrivingState] = useState(false);
  // Teardown reads this, and a hidden Activity can defer the render that would carry the state.
  const arrivingRef = useRef(false);
  const setArriving = (value: boolean) => {
    arrivingRef.current = value;
    setArrivingState(value);
  };
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const nowRef = useRef(now);
  nowRef.current = now;

  const viewport = () => (scroller.current!.clientWidth / PX_PER_HOUR) * HOUR;
  const centerTime = useCallback(() => {
    const el = scroller.current!;
    return g.start + ((el.scrollLeft + (bounded ? 0 : el.clientWidth / 2)) / PX_PER_HOUR) * HOUR;
  }, [g, bounded]);
  const leftFor = useCallback(
    (t: number) => g.x(t) - (bounded ? 0 : (scroller.current?.clientWidth ?? 0) / 2),
    [g, bounded],
  );

  const restSoon = useCallback((onRest: () => void) => {
    setResting(false);
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(onRest, REST_MS);
  }, []);

  const stopOpening = () => {
    if (opening.current !== undefined) cancelAnimationFrame(opening.current);
    opening.current = undefined;
    placedAt.current = undefined;
    setArriving(false);
  };

  // Every rest reads this so the timer never calls a stale closure.
  const onRestRef = useRef<() => void>(null!);

  /** Bring `t` under the centerline: the newest request wins, clamped to a reachable offset. Returns whether the strip moves. */
  const goTo = useCallback(
    (t: number, animate: boolean): boolean => {
      const el = scroller.current!;
      stopOpening();
      userMoved.current = false;
      const dest = reachable(t, g.start, g.end, viewport(), bounded);
      target.current = dest;
      const left = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, leftFor(dest)));
      if (Math.abs(left - el.scrollLeft) < 0.5) {
        target.current = undefined;
        setSelected(dest);
        return false;
      }
      const smooth = animate && rides(centerTime(), dest, prefersReducedMotion());
      el.scrollTo({ left, behavior: smooth ? "smooth" : "instant" });
      if (!smooth) setSelected(dest);
      restSoon(() => onRestRef.current());
      return true;
    },
    [g, leftFor, centerTime, restSoon, bounded],
  );

  /** A host's request: goes now, and again once data reaches it. */
  const request = (t: number) => {
    pending.current = t < g.start || t > g.end ? t : undefined;
    goTo(t, true);
  };

  /** Stop any opening, glide, or momentum where the strip is now. */
  const stopMotion = () => {
    const el = scroller.current!;
    stopOpening();
    target.current = undefined;
    el.scrollTo({ left: el.scrollLeft, behavior: "instant" });
  };

  onRestRef.current = () => {
    // A busy page delays the opening's frames past the rest delay; it rests once it lands.
    if (opening.current !== undefined) return restSoon(() => onRestRef.current());
    setArriving(false);
    const landing = target.current;
    target.current = undefined;
    if (landing !== undefined && Math.abs(centerTime() - landing) < UNIT_MS) {
      // A programmatic move lands on a whole pixel; read its exact instant.
      setSelected(landing);
    } else if (landing !== undefined || userMoved.current) {
      // A ride that stopped short of its target rests like a person's scroll.
      userMoved.current = false;
      const snap = magnetTarget(targets, centerTime());
      if (snap !== undefined && goTo(snap, true)) return;
    }
    setResting(true);
  };

  const onScroll = () => {
    const placement = placedAt.current;
    placedAt.current = undefined;
    if (placement !== undefined && Math.abs(scroller.current!.scrollLeft - placement) < 1) {
      target.current = undefined;
      return;
    }
    const t = centerTime();
    const landing = target.current;
    setSelected(
      landing !== undefined && Math.abs(t - landing) < UNIT_MS
        ? landing
        : Math.min(g.end, Math.max(g.start, t)),
    );
    restSoon(() => onRestRef.current());
  };

  // The Now pill unmounts and the commentary pill hides once moving, so keyboard focus moves to the strip.
  const focusSlider = () => scroller.current!.focus({ preventScroll: true });

  const markUserMove = () => {
    stopOpening();
    target.current = undefined;
    pending.current = undefined;
    userMoved.current = true;
  };

  useIsomorphicLayoutEffect(() => setWidth(scroller.current!.clientWidth), []);

  // Open two hours before now and move linearly to it, unless motion is reduced;
  // a selected moment opens in place. Either waits for the whole strip, drawn once the clock is read.
  const opened = useRef(false);
  useIsomorphicLayoutEffect(() => {
    const el = scroller.current;
    if (!el || opened.current || clock === undefined) return;
    opened.current = true;
    const at = initial ?? nowProp ?? clock;
    const to = reachable(at, g.start, g.end, viewport(), bounded);
    target.current = to;
    if (initial !== undefined) {
      el.scrollLeft = leftFor(to);
      placedAt.current = el.scrollLeft;
      setSelected(to);
      return;
    }
    if (prefersReducedMotion()) {
      el.scrollLeft = leftFor(to);
      setSelected(to);
      restSoon(() => onRestRef.current());
      return;
    }
    const from = reachable(at - OPEN_FROM_MS, g.start, g.end, viewport(), bounded);
    setArriving(true);
    el.scrollLeft = leftFor(from);
    setSelected(from);
    const began = performance.now();
    const frame = (time: number) => {
      const f = Math.min(1, Math.max(0, (time - began) / OPEN_DURATION_MS));
      el.scrollLeft = leftFor(from + (to - from) * f);
      opening.current = f < 1 ? requestAnimationFrame(frame) : undefined;
    };
    opening.current = requestAnimationFrame(frame);
    restSoon(() => onRestRef.current());
  }, [clock, nowProp, initial, g, leftFor, restSoon, bounded]);

  // A width change keeps the selected time under the new center.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      setWidth(width);
      // The opening's frames already recompute against the new width.
      if (opening.current !== undefined) return;
      userMoved.current = false;
      target.current = selectedRef.current;
      el.scrollTo({ left: leftFor(selectedRef.current), behavior: "instant" });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [leftFor]);

  // New data with a different span keeps the selection, clamped into it, or takes a request it now reaches.
  const range = useRef({ start: g.start, end: g.end, bounded });
  useIsomorphicLayoutEffect(() => {
    const prev = range.current;
    range.current = { start: g.start, end: g.end, bounded };
    if (prev.start === g.start && prev.end === g.end && prev.bounded === bounded) return;
    const wanted = pending.current;
    if (wanted !== undefined && wanted >= g.start && wanted <= g.end) {
      pending.current = undefined;
      goTo(wanted, false);
    } else goTo(selectedRef.current, false);
  }, [g, goTo, bounded]);

  // Now is sampled on open, on the Now pill, and on returning to the page;
  // never on a timer. A selection that was home follows it.
  useEffect(() => {
    if (nowProp !== undefined) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const fresh = Date.now();
      const home =
        Math.abs(
          selectedRef.current - reachable(nowRef.current!, g.start, g.end, viewport(), bounded),
        ) <= NEAR_NOW_MS;
      setClock(fresh);
      if (home) goTo(fresh, true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [nowProp, goTo, g, bounded]);

  // A host that keeps the clock moves it by passing a later `now`; a reader at home follows it, as with the strip's own clock.
  const nowPropWas = useRef(nowProp);
  useEffect(() => {
    const was = nowPropWas.current;
    nowPropWas.current = nowProp;
    if (nowProp === undefined || was === undefined || was === nowProp || !mounted) return;
    const home =
      Math.abs(selectedRef.current - reachable(was, g.start, g.end, viewport(), bounded)) <=
      NEAR_NOW_MS;
    if (home) goTo(nowProp, true);
  }, [nowProp, mounted, goTo, g, bounded]);

  useEffect(
    () => () => {
      clearTimeout(restTimer.current);
      if (opening.current !== undefined) cancelAnimationFrame(opening.current);
      // Effects torn down before the opening rests (StrictMode, a hidden Activity) play it again when they rerun.
      if (opening.current !== undefined || arrivingRef.current) {
        opening.current = undefined;
        opened.current = false;
      }
    },
    [],
  );

  const reported = useRef<{ time: number; to: typeof onSelect }>(undefined);
  // Hosts hear nothing until the strip opens, so a render that doesn't know its moment reports none.
  useEffect(() => {
    if (!mounted) return;
    // The opening only shows the strip arriving, so readers get where it lands, never the earlier hours it passes.
    // The first report runs before the opening's state lands, so it reads the landing the opening just set.
    const landing = arriving || opening.current !== undefined || reported.current === undefined;
    const time = landing ? (target.current ?? selected) : selected;
    // Every scroll event of the opening lands on the same instant; a reader hears it once.
    if (reported.current?.time === time && reported.current.to === onSelect) return;
    reported.current = { time, to: onSelect };
    onSelect?.(time);
  }, [onSelect, selected, arriving, mounted]);
  useEffect(() => {
    if (mounted) onView?.(selected, span);
  }, [onView, selected, span, mounted]);
  useEffect(() => {
    if (now !== undefined) onClock?.(now);
  }, [onClock, now]);
  // A request is an object so tapping the same row twice still moves there; one made before mount waits for the whole strip.
  const requestRef = useRef(request);
  requestRef.current = request;
  useEffect(() => {
    if (moveTo && mounted) requestRef.current(moveTo.time);
  }, [moveTo, mounted]);

  // A vertical swipe scrolls the page, not the strip, so only a mostly sideways one is a person's move.
  const touchFrom = useRef<{ x: number; y: number }>(undefined);
  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchFrom.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const from = touchFrom.current!;
    const { clientX, clientY } = e.touches[0];
    if (Math.abs(clientX - from.x) > Math.abs(clientY - from.y)) markUserMove();
  };

  // Mouse drag; touch and trackpads scroll natively. A touch-down alone moves nothing.
  const drag = useRef<{ x: number; left: number; moved: boolean } | undefined>(undefined);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, left: scroller.current!.scrollLeft, moved: false };
    if (e.pointerType === "mouse") e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    let d = drag.current;
    if (!d || e.pointerType !== "mouse") return;
    if (!d.moved && Math.abs(e.clientX - d.x) > 4) {
      // The drag continues from wherever the strip is when panning starts.
      markUserMove();
      d = drag.current = { x: d.x, left: scroller.current!.scrollLeft, moved: true };
    }
    if (d.moved) scroller.current!.scrollLeft = d.left - (e.clientX - d.x);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = undefined;
    if (!d || d.moved) return;
    const el = scroller.current!;
    const rect = el.getBoundingClientRect();
    const offset = bounded ? el.clientWidth / 2 : 0;
    const t = g.start + ((el.scrollLeft + e.clientX - rect.left - offset) / PX_PER_HOUR) * HOUR;
    stopMotion();
    pending.current = undefined;
    if (e.clientY - rect.top < DAY_ROW_Y + rowOffset) {
      goTo(magnetTarget(targets, t) ?? t, true);
      return;
    }
    // The day row: a sun event centers; a date has no picker here, so it only stops motion.
    const sun = stops
      .filter((s) => s.label === "Sunrise" || s.label === "Sunset")
      .map((s) => s.time);
    const hit = dayRowHit(
      sun,
      daysList.map((d) => dayAnchor(d, bands, timezone)),
      t,
    );
    if (hit?.sun) goTo(hit.time, true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    pending.current = undefined;
    const forward = e.key === "ArrowRight";
    if (e.shiftKey) {
      const next = adjacentTarget(targets, selected, forward);
      if (next !== undefined) goTo(next, false);
    } else {
      goTo(selected + (forward ? 5 : -5) * 60_000, false);
    }
  };

  const lead = placed ? track.lead(selected) : undefined;
  const comment = !placed
    ? undefined
    : track.comment
      ? track.comment(selected, stops)
      : nextStopComment(selected, stops, locale);
  // Where the Now pill goes: now, or as near as a strip this wide can center.
  const home = now === undefined ? undefined : reachable(now, g.start, g.end, span, bounded);
  const awayFromNow = home !== undefined && Math.abs(selected - home) > NEAR_NOW_MS;

  // A translated Now pill can cover the centered next event on phone widths.
  const nowText = label("Now", locale);
  const compactNow = width > 0 && width < 500 && nowText !== "Now" && !!comment;

  const strip = (
    <Strip
      track={track}
      bounded={bounded}
      daysList={daysList}
      bands={bands}
      now={now}
      view={view}
      timezone={timezone}
      locale={locale}
    />
  );

  const fade = "transition-opacity duration-200 motion-reduce:transition-none";
  const pillButton = `absolute flex min-h-[44px] min-w-[44px] items-center justify-center cursor-pointer ${fade}`;
  const capsule =
    "flex items-center gap-1 rounded-full px-3 text-xs font-semibold tabular-nums text-white bg-white/12 backdrop-blur-md border border-white/15";
  const pillStyle = {
    top: G.pillTop + PILL_HEIGHT / 2 - 22,
    opacity: resting ? 1 : 0,
    pointerEvents: resting ? "auto" : "none",
  } as const;

  return (
    <div
      className={`relative select-none overflow-hidden ${className ?? ""}`}
      style={{
        height: G.height + rowOffset,
        background: "var(--sw-strip-ground, var(--sw-canvas, #05122a))",
        color: "#fff",
      }}
    >
      <div
        ref={scroller}
        role="slider"
        tabIndex={0}
        aria-label={track.label}
        aria-valuemin={g.start}
        aria-valuemax={g.end}
        aria-valuenow={Math.round(selected)}
        // Unplaced, the strip names only its moment's date and time, never a raw timestamp.
        aria-valuetext={placed ? lead?.spoken : spokenTime(selected, timezone, locale)}
        className="scrollbar-hide h-full overflow-x-auto overflow-y-hidden outline-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/50"
        style={{ touchAction: "pan-x pan-y", overscrollBehaviorX: "none" }}
        onScroll={onScroll}
        onWheel={(e) => {
          // A vertical wheel scrolls the page, not the strip.
          if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) markUserMove();
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = undefined)}
        onKeyDown={onKeyDown}
      >
        {center !== undefined ? (
          // Unscrolled, the stretch puts its moment under the center line, however wide the strip.
          <div style={{ width: "max-content", paddingLeft: "50%" }}>
            <div style={{ marginLeft: stretchBox(g, view, bounded).left - g.x(center) }}>
              {strip}
            </div>
          </div>
        ) : bounded ? (
          <div style={{ width: "max-content", paddingInline: "50%" }}>{strip}</div>
        ) : (
          strip
        )}
      </div>

      <div className="pointer-events-none absolute inset-0">
        {lead && (
          <div className="absolute inset-x-0 top-3 flex flex-col items-center gap-1 text-center">
            <span className="sr-only">{lead.spoken}</span>
            {lead.content}
          </div>
        )}

        <div
          className={`absolute w-px bg-white ${fade}`}
          style={{
            left: "50%",
            top: G.topPad,
            height: G.plotBottom - G.topPad,
            opacity: resting && comment ? 0.18 : 0,
          }}
        />
        {placed && (
          <div
            className="absolute rounded-full bg-white"
            style={{
              left: "50%",
              top: track.y(selected),
              width: track.dot.size,
              height: track.dot.size,
              transform: "translate(-50%, -50%)",
              backgroundColor: track.dot.color?.(selected),
              transition: track.dot.color && "background-color 200ms, box-shadow 200ms",
              boxShadow: `0 0 ${track.dot.glow}px ${track.dot.color?.(selected) ?? "rgb(255 255 255 / 0.9)"}`,
            }}
          />
        )}

        {comment && (
          <button
            type="button"
            tabIndex={resting ? 0 : -1}
            className={pillButton}
            style={{ ...pillStyle, left: "50%", transform: "translateX(-50%)" }}
            aria-label={comment.spoken}
            onClick={() => {
              if (comment.to !== undefined) goTo(comment.to, true);
              focusSlider();
            }}
          >
            <span className={capsule} style={{ height: PILL_HEIGHT, color: comment.color }}>
              {comment.content}
            </span>
          </button>
        )}
        {awayFromNow && (
          <button
            type="button"
            tabIndex={resting ? 0 : -1}
            className={pillButton}
            style={{ ...pillStyle, [selected > home! ? "left" : "right"]: compactNow ? 4 : 16 }}
            aria-label={label("Return to now", locale)}
            title={label("Return to now", locale)}
            onClick={() => {
              const fresh = nowProp ?? Date.now();
              setClock(fresh);
              onNow?.(fresh);
              request(fresh);
              focusSlider();
            }}
          >
            <span className={capsule} style={{ height: PILL_HEIGHT }}>
              {selected > home! ? (
                <>
                  <NowChevron forward={false} />
                  {!compactNow && nowText}
                </>
              ) : (
                <>
                  {!compactNow && nowText}
                  <NowChevron forward />
                </>
              )}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
