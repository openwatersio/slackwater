import { label } from "../utils/labels.js";
import { flowPeaks, levelAt, levelRange, readTide, tideRates } from "@slackwater/engine";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import type { Extreme, TimelineEntry, Units } from "../types.js";
import { EDGE_MS, awayFromEdges, targetsWithin, thinLabels } from "../utils/scrubber.js";
import { liveLevels, liveTimes, type LiveLevels } from "../utils/live.js";
import { leadTime } from "../utils/time.js";
import {
  EMPTY_TIDE_MESSAGE,
  FAST_RATE,
  eased,
  fastTideInk,
  fastTideText,
  fitScale,
  formatHeight,
  governScale,
  heightUnit,
  lerpScale,
  rateColor,
  spokenTide,
  tideStops,
  type RatePoint,
  type TideScale,
} from "../utils/tide.js";
import {
  C,
  EmptyStrip,
  G,
  GLYPH,
  HALO_GAP,
  Scrubber,
  TideGlyph,
  geometry,
  prefersReducedMotion,
  openingMoment,
  samplesIn,
  type ScrubberProps,
  type Stretch,
  type StripKit,
  type Track,
  toBarPath,
  useIsomorphicLayoutEffect,
} from "./Scrubber.js";

const HOUR = 3_600_000;
const PLOT_DEPTH = G.plotBottom - G.plotTop;
const GLIDE_MS = 300;

export interface TideScrubberProps extends Pick<
  ScrubberProps,
  "onSelect" | "moveTo" | "onNow" | "bounded" | "selected"
> {
  timeline: TimelineEntry[];
  extremes: Extreme[];
  /** Gauge readings behind now, in the timeline's units and datum. The strip reads them ahead of the prediction. */
  live?: TimelineEntry[];
  /** How long past its newest reading the gauge speaks for, in ms, for a source whose readings arrive late. Defaults to `LIVE_FRESH_MS`, as does anything but a positive, finite time. */
  liveReach?: number;
  timezone: string;
  latitude: number;
  longitude: number;
  /** The units the timeline and extremes are in. */
  units: Units;
  /** False when the heights aren't above a chart datum (a response without `datum`), so 0 is unmarked. */
  chartDatum?: boolean;
  /** BCP 47 locale for clocks, dates and labels (de, fr, es, otherwise English); defaults to the reader's. */
  locale?: string;
  /** The current instant; defaults to the clock, read on mount. Pass it to render deterministically (prerendering). */
  now?: number;
  className?: string;
}

/** The fit that opens the strip: the two days either side of its moment, as the app first builds them. */
function openingScale(
  at: number,
  rangeIn: (from: number, to: number) => { min: number; max: number } | undefined,
  start: number,
  end: number,
): TideScale {
  const r = rangeIn(at - 48 * HOUR, at + 48 * HOUR) ?? rangeIn(start, end)!;
  return fitScale(r.min, r.max);
}

function drawTide(
  { g, bounded, now, view, shows, past, pastMask, shade, eventTimes, dayChrome }: StripKit,
  id: string,
  lineGradient: ReactNode,
  timeline: TimelineEntry[],
  extremes: Extreme[],
  scale: TideScale,
  units: Units,
  chartDatum: boolean,
  locale?: string,
  live?: LiveDrawing,
) {
  const y = (h: number) =>
    G.plotTop + (1 - (h - (scale.mid - scale.span)) / (2 * scale.span)) * PLOT_DEPTH;
  const curve = samplesIn(timeline, view)
    .map((p, i) => `${i ? "L" : "M"}${g.x(p.time.getTime()).toFixed(1)} ${y(p.level).toFixed(1)}`)
    .join("");
  const datumY = y(0);
  const datumInSpan = chartDatum && 0 > scale.mid - scale.span && 0 < scale.mid + scale.span;
  const turns = awayFromEdges(
    extremes.map((e) => ({ ...e, time: e.time.getTime() })),
    g.start,
    g.end,
    bounded,
  );
  // Thinned across the whole strip, so a stretch keeps the labels the whole strip shows there.
  const times = thinLabels(turns);
  const marks = turns.filter((e) => shows(e.time, EDGE_MS));
  const nowInStrip = now !== undefined && now >= g.start && now <= g.end;
  const liveNow = nowInStrip ? live?.level(now) : undefined;
  const nowLevel = liveNow ?? (nowInStrip ? levelAt(timeline, new Date(now)) : undefined);
  const front = live?.front ?? false;
  const fades = { transition: `opacity ${FRONT_MS}ms, stroke-width ${FRONT_MS}ms` };
  const stretches = (live?.levels.stretches ?? [])
    // Only what the view draws: the server's first view carries no stretch the reader can't see yet.
    .filter((s) => s.to >= view.from && s.from <= view.to)
    .map((s) => {
      const points = liveTimes(s, timeline, view.from, view.to).flatMap((t) => {
        const level = live!.level(t);
        const predicted = levelAt(timeline, new Date(t));
        return level === undefined || predicted === undefined
          ? []
          : [{ x: g.x(t), y: y(level), predicted: y(predicted) }];
      });
      // A long stretch of close readings draws no finer than the screen shows: its ends, and between them points at least half a pixel apart.
      let kept = points[0];
      const drawn = points.filter((p, i) => {
        if (i > 0 && i < points.length - 1 && p.x - kept.x < 0.5) return false;
        kept = p;
        return true;
      });
      const path = (at: (p: (typeof drawn)[number]) => number) =>
        drawn.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${at(p).toFixed(1)}`).join("");
      const last = drawn[drawn.length - 1];
      return {
        ...s,
        line: path((p) => p.y),
        ghost: path((p) => p.predicted),
        first: drawn[0],
        last,
        // Where the whole stretch begins, so its fade-in doesn't restart at the view's edge.
        fadeFrom: g.x(s.from),
        fadeSpan: g.x(s.to) - g.x(s.from),
        // The view can end before the stretch does; its end mark belongs to its true end.
        ended: s.to <= view.to,
        // A gauge still reporting runs to now; one gone quiet, or ended by a hole, stops short of it.
        reachesNow: now !== undefined && s.to >= now,
      };
    })
    .filter((s) => s.first && s.last.x > s.first.x);

  const predictedLine = (
    <g mask={pastMask}>
      <path
        d={curve}
        fill="none"
        stroke={`url(#${id}line)`}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );

  return (
    <>
      <defs>
        {lineGradient}
        {/* Amber only where the water drops below chart datum, fading in away from the line. */}
        <linearGradient
          id={`${id}datum`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={datumY}
          y2={G.plotBottom}
        >
          <stop offset="0" stopColor={C.low} stopOpacity={0} />
          <stop offset="1" stopColor={C.low} stopOpacity={0.5} />
        </linearGradient>
        <clipPath id={`${id}plot`}>
          <rect y={G.plotTop} width={g.width} height={PLOT_DEPTH} />
        </clipPath>
        {/* Dots punch through everything drawn beneath them to the ground. */}
        <mask id={`${id}halo`} maskUnits="userSpaceOnUse">
          <rect width={g.width} height={G.height} fill="#fff" />
          {marks.map((e) => (
            <circle key={e.time} cx={g.x(e.time)} cy={y(e.level)} r={2.5 + HALO_GAP} fill="#000" />
          ))}
          {nowLevel !== undefined && (
            <circle cx={g.x(now!)} cy={y(nowLevel)} r={3.5 + HALO_GAP} fill="#000" />
          )}
        </mask>
      </defs>

      <g mask={`url(#${id}halo)`}>
        {/* The water: opaque from the curve to the plot floor, whatever the page behind. */}
        <path d={`${curve}L${g.width} ${G.plotBottom}L0 ${G.plotBottom}Z`} fill={C.canvas} />
        {chartDatum && datumY < G.plotBottom && (
          <path
            data-fill="below-datum"
            d={`${curve}L${g.width} ${datumY}L0 ${datumY}Z`}
            fill={`url(#${id}datum)`}
            clipPath={`url(#${id}plot)`}
          />
        )}
        {shade(curve)}
        {datumInSpan && (
          <line
            x1={0}
            x2={g.width}
            y1={datumY}
            y2={datumY}
            stroke={C.foam}
            strokeOpacity={0.35}
            strokeDasharray="1 3"
          />
        )}
        {live && (
          <defs>
            {/* The curve gives way inside each live stretch while it is in front, where its ghost stands in. */}
            {/* Each hole opens as its stretch fades in, so the curve hands over to the live line with no break. */}
            {stretches.map((s) => (
              <linearGradient
                key={s.from}
                id={`${id}livehole${s.from}`}
                gradientUnits="userSpaceOnUse"
                x1={s.fadeFrom}
                x2={s.fadeFrom + s.fadeSpan * LIVE_FADE_IN}
                y1="0"
                y2="0"
              >
                <stop offset="0" stopColor="#000" stopOpacity={0} />
                <stop offset="1" stopColor="#000" stopOpacity={1} />
              </linearGradient>
            ))}
            <mask id={`${id}liveholes`} maskUnits="userSpaceOnUse">
              <rect width={g.width} height={G.height} fill="#fff" />
              <g style={{ ...fades, opacity: front ? 1 : 0 }}>
                {stretches.map((s) => (
                  <rect
                    key={s.from}
                    x={s.first.x}
                    width={s.last.x - s.first.x}
                    height={G.height}
                    fill={`url(#${id}livehole${s.from})`}
                  />
                ))}
              </g>
            </mask>
          </defs>
        )}
        {/* While the reader is on live readings the prediction steps back behind them. Without readings the curve keeps the nesting it always had, so markup rendered before `live` existed still hydrates. */}
        {live ? (
          <g
            mask={`url(#${id}liveholes)`}
            style={{ ...fades, opacity: front ? BEHIND_OPACITY : 1 }}
          >
            {predictedLine}
          </g>
        ) : (
          predictedLine
        )}
      </g>

      {stretches.map((s) => (
        <g key={s.from} data-live="" data-live-front={front} mask={`url(#${id}livein${s.from})`}>
          <defs>
            {/* Each stretch fades in from its oldest end, so it grows out of the prediction. */}
            <linearGradient
              id={`${id}livefade${s.from}`}
              gradientUnits="userSpaceOnUse"
              x1={s.fadeFrom}
              x2={s.fadeFrom + s.fadeSpan * LIVE_FADE_IN}
              y1="0"
              y2="0"
            >
              <stop offset="0" stopColor="#fff" stopOpacity={0} />
              <stop offset="1" stopColor="#fff" stopOpacity={1} />
            </linearGradient>
            <mask id={`${id}livein${s.from}`} maskUnits="userSpaceOnUse">
              <rect width={g.width} height={G.height} fill={`url(#${id}livefade${s.from})`} />
            </mask>
            <linearGradient
              id={`${id}livefill${s.from}`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              x2="0"
              y1={G.plotTop}
              y2={G.plotBottom}
            >
              <stop offset="0" stopColor={C.paper} stopOpacity={0.22} />
              <stop offset="1" stopColor={C.paper} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <g data-live-ground="" style={{ ...fades, opacity: front ? 1 : 0 }}>
            {/* The prediction the live water stands in front of, kept as a ghost. */}
            <path
              data-live-ghost=""
              d={s.ghost}
              fill="none"
              stroke={C.line}
              strokeOpacity={0.3}
              strokeWidth={1.25}
              strokeDasharray="2 5"
              strokeLinecap="round"
            />
            <path
              data-live-fill=""
              d={`${s.line}L${s.last.x.toFixed(1)} ${G.plotBottom}L${s.first.x.toFixed(1)} ${G.plotBottom}Z`}
              fill={`url(#${id}livefill${s.from})`}
            />
          </g>
          <path
            data-live-line=""
            d={s.line}
            fill="none"
            stroke={C.paper}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ ...fades, strokeWidth: front ? 2.5 : 1.5, opacity: front ? 1 : 0.55 }}
          />
          {s.ended &&
            (s.reachesNow ? (
              // The break: the live water stops at now, and the prediction carries on from its own height.
              <line
                data-live-drop=""
                x1={s.last.x}
                x2={s.last.x}
                y1={s.last.y}
                y2={s.last.predicted}
                stroke={C.paper}
                strokeOpacity={0.7}
                strokeWidth={1.5}
                strokeDasharray="1 4"
                strokeLinecap="round"
              />
            ) : (
              <circle
                data-live-end=""
                cx={s.last.x}
                cy={s.last.y}
                r={4}
                fill={C.canvas}
                stroke={C.paper}
                strokeWidth={2}
                style={{ ...fades, opacity: front ? 1 : 0.55 }}
              />
            ))}
        </g>
      ))}

      {marks.map((e) => {
        // Hangs toward the plot middle: the to-bar glyph nearest the turn, the height beyond it.
        const toward = e.high ? 1 : -1;
        const tint = e.high ? C.high : C.low;
        return (
          <g key={e.time} opacity={past(e.time)}>
            <circle cx={g.x(e.time)} cy={y(e.level)} r={2.5} fill={tint} />
            <g transform={`translate(${g.x(e.time)} ${y(e.level) + toward * 23})`}>
              <path
                {...GLYPH}
                transform={`translate(-6 ${-toward * 8 - 6})`}
                d={toBarPath(e.high)}
                stroke={tint}
                strokeWidth={1.8}
              />
              <text
                y={toward * 7}
                textAnchor="middle"
                dominantBaseline="central"
                fill={C.foam}
                fontSize={18}
                fontWeight={600}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatHeight(e.level, units, locale)}
              </text>
            </g>
          </g>
        );
      })}

      {eventTimes(
        times.filter((e) => e.high).map((e) => e.time),
        {
          fill: C.high,
          fontSize: 14,
          fontWeight: 400,
          opacity: 1,
        },
      )}
      {eventTimes(
        times.filter((e) => !e.high).map((e) => e.time),
        {
          fill: C.low,
          fontSize: 14,
          fontWeight: 400,
          opacity: 1,
        },
      )}

      {nowLevel !== undefined && (
        <circle
          cx={g.x(now!)}
          cy={y(nowLevel)}
          r={3.5}
          fill={liveNow === undefined ? C.line : C.paper}
        />
      )}

      {dayChrome}
    </>
  );
}

/** The share of a live stretch, from its oldest end, over which it fades in and the curve under it fades out. */
const LIVE_FADE_IN = 0.3;
/** How strongly the prediction draws while the reader is on live readings. */
const BEHIND_OPACITY = 0.55;
/** The crossfade as live readings and the prediction trade places. */
const FRONT_MS = 200;

/** What `drawTide` needs to draw live readings. */
interface LiveDrawing {
  levels: LiveLevels;
  /** The live level at `t` as drawn, part-way up from the prediction while it rises. */
  level: (t: number) => number | undefined;
  /** Whether the reader is on live readings, which then draw in front of the prediction. */
  front: boolean;
}

/** How long readings take to rise out of the prediction when they arrive on a drawn strip. */
const RISE_MS = 900;

/**
 * How far the strip has risen from the prediction to its live levels, 0 to 1.
 * Readings the strip has when it first knows the time are drawn in place;
 * readings that arrive later rise, and more of them don't replay it.
 */
function useRise(has: boolean, timed: boolean): number {
  const [rise, setRise] = useState(has ? 1 : 0);
  const at = useRef(rise);
  at.current = rise;
  // Until the strip knows the time it can have no live levels, so that first pass is its opening, not an arrival.
  const opened = useRef(timed);
  useEffect(() => {
    if (!timed) return;
    if (!opened.current) {
      opened.current = true;
      return setRise(has ? 1 : 0);
    }
    if (!has) return setRise(0);
    // Also where a rise cut short picks up: an Activity hidden mid-rise runs this again when shown.
    const from = at.current;
    if (from >= 1) return;
    if (prefersReducedMotion()) return setRise(1);
    let frame = 0;
    const began = performance.now();
    const step = (time: number) => {
      const f = Math.min((time - began) / RISE_MS, 1);
      setRise(from + (1 - from) * eased(f));
      if (f < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [has, timed]);
  return rise;
}

/**
 * A continuously scrolling tide strip under a fixed reading line, after the
 * app's tide detail: heights above chart datum, the curve colored by how fast
 * the water moves, and each high and low marked with its height and time.
 */
export function TideScrubber(props: TideScrubberProps) {
  // The strip scales time across its first and last samples, so it needs two.
  if (props.timeline.length < 2) {
    return (
      <EmptyStrip message={label(EMPTY_TIDE_MESSAGE, props.locale)} className={props.className} />
    );
  }
  return <TideStrip {...props} />;
}

function TideStrip({
  timeline,
  extremes,
  live,
  liveReach,
  timezone,
  latitude,
  longitude,
  units,
  chartDatum = true,
  locale,
  now,
  selected,
  className,
  bounded,
  onSelect,
  moveTo,
  onNow,
}: TideScrubberProps) {
  const id = useId().replace(/\W/g, "");
  const rates = useMemo(() => tideRates(timeline, units), [timeline, units]);
  const start = timeline[0].time.getTime();
  const end = timeline[timeline.length - 1].time.getTime();
  // Read against the strip's own now, so nothing live is read past it; with no clock yet, a server render, nothing is live.
  const [clock, setClock] = useState<number>();
  const time = now ?? clock;
  const levels = useMemo(
    () => (time === undefined ? undefined : liveLevels(live, timeline, time, liveReach)),
    [live, timeline, time, liveReach],
  );
  const rise = useRise(levels !== undefined, time !== undefined);
  /** The live level where there is one, part-way up from the prediction while it rises; else the prediction. */
  const readLevel = useCallback(
    (t: number) => {
      const predicted = levelAt(timeline, new Date(t));
      const gap = levels?.gapAt(t);
      return predicted === undefined || gap === undefined ? predicted : predicted + gap * rise;
    },
    [timeline, levels, rise],
  );
  /** The water's range over a span of the strip, live levels included. */
  const rangeIn = useCallback(
    (from: number, to: number) => {
      const r = levelRange(timeline, new Date(from), new Date(to));
      if (!levels) return r;
      // Sparse predictions can leave a span with no sample of its own, so the curve crossing it is read at its ends.
      let { min, max } = r ?? { min: Infinity, max: -Infinity };
      for (const t of [from, to]) {
        const edge = levelAt(timeline, new Date(Math.min(Math.max(t, start), end)));
        if (edge === undefined) continue;
        min = Math.min(min, edge);
        max = Math.max(max, edge);
      }
      for (const stretch of levels.stretches) {
        for (const t of liveTimes(stretch, timeline, from, to)) {
          const level = levels.levelAt(t);
          if (level === undefined) continue;
          min = Math.min(min, level);
          max = Math.max(max, level);
        }
      }
      return min <= max ? { min, max } : undefined;
    },
    [timeline, levels, start, end],
  );
  const peaks = useMemo(() => flowPeaks(rates, FAST_RATE), [rates]);

  // The drawn scale, and the governor's target it glides toward. Without a moment the
  // server fits the strip's middle, where it draws, and the client refits around the clock on mount.
  const [moment] = useState(() => openingMoment(selected, start, end));
  const [scale, setScale] = useState(() =>
    openingScale(moment ?? now ?? (start + end) / 2, rangeIn, start, end),
  );
  // Live readings draw in front only while the reader is on them. A flag, not the moment, so a drag redraws the strip only on crossing into or out of them.
  const [front, setFront] = useState(() => levels?.gapAt(moment ?? now ?? NaN) !== undefined);
  const reads = useRef<number | undefined>(undefined);
  const levelsNow = useRef(levels);
  levelsNow.current = levels;
  const heard = useCallback(
    (t: number) => {
      reads.current = t;
      setFront(levelsNow.current?.gapAt(t) !== undefined);
      onSelect?.(t);
    },
    [onSelect],
  );
  useEffect(() => {
    if (reads.current !== undefined) setFront(levels?.gapAt(reads.current) !== undefined);
  }, [levels]);
  const liveDrawing = useMemo(
    (): LiveDrawing | undefined =>
      levels && {
        levels,
        level: (t) => (levels.gapAt(t) === undefined ? undefined : readLevel(t)),
        front,
      },
    [levels, readLevel, front],
  );
  const shown = useRef(scale);
  shown.current = scale;
  const held = useRef(scale);
  /** The opening fit waits for the clock; an Activity shown again keeps the governed scale. */
  const opensOnClock = useRef(moment === undefined && now === undefined);
  useIsomorphicLayoutEffect(() => {
    if (!opensOnClock.current) return;
    opensOnClock.current = false;
    held.current = openingScale(Date.now(), rangeIn, start, end);
    setScale(held.current);
  }, []);
  const glide = useRef<number | undefined>(undefined);
  useEffect(() => () => cancelAnimationFrame(glide.current!), []);

  const onView = useCallback(
    (t: number, span: number) => {
      const half = Math.max(span, 6 * HOUR) / 2 + HOUR;
      const r = rangeIn(t - half, t + half);
      if (!r) return;
      const next = governScale(held.current, r.min, r.max);
      if (next === held.current) return;
      held.current = next;
      cancelAnimationFrame(glide.current!);
      if (prefersReducedMotion()) {
        setScale(next);
        return;
      }
      const from = shown.current;
      const began = performance.now();
      const frame = (time: number) => {
        const f = (time - began) / GLIDE_MS;
        setScale(lerpScale(from, next, eased(f)));
        glide.current = f < 1 ? requestAnimationFrame(frame) : undefined;
      };
      glide.current = requestAnimationFrame(frame);
    },
    [rangeIn],
  );
  const lineGradient = useCallback(
    (view: Stretch) => {
      const g = geometry(start, end);
      return (
        <linearGradient
          id={`${id}line`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2={g.width}
          y1="0"
          y2="0"
        >
          {samplesIn(rates, view).map((p: RatePoint) => (
            <stop
              key={p.time.getTime()}
              offset={g.x(p.time.getTime()) / g.width}
              stopColor={rateColor(p.rate) ?? C.line}
            />
          ))}
        </linearGradient>
      );
    },
    [id, start, end, rates],
  );
  // The rate colors depend on time alone, so a rescale doesn't rebuild a stop per sample.
  const wholeGradient = useMemo(() => lineGradient({ from: start, to: end }), [lineGradient]);

  const track = useMemo((): Track => {
    const y = (h: number) =>
      G.plotTop + (1 - (h - (scale.mid - scale.span)) / (2 * scale.span)) * PLOT_DEPTH;
    const unit = heightUnit(units);
    return {
      label: label("Tide timeline", locale),
      start,
      end,
      y: (t) => y(readLevel(t) ?? scale.mid),
      dot: {
        size: 13,
        glow: 4,
        color: (t) => (levels?.gapAt(t) === undefined ? C.line : C.paper),
      },
      stops: tideStops(extremes, peaks),
      targets: (stops, first, last) =>
        targetsWithin(
          [...stops.map((s) => s.time), ...peaks.map((p) => p.time.getTime())],
          first,
          last,
        ),
      lead: (t) => {
        const predicted = readTide(new Date(t), timeline, rates, extremes);
        if (!predicted) return undefined;
        const isLive = levels?.gapAt(t) !== undefined;
        // The gauge's own level, even while the line is still rising to it: a height part-way there is nobody's.
        const reading = isLive
          ? { ...predicted, level: levels!.levelAt(t) ?? predicted.level }
          : predicted;
        const fast =
          reading.state === "Rising" || reading.state === "Falling"
            ? fastTideText(reading.rate, units, locale)
            : undefined;
        return {
          spoken: spokenTide(reading, t, timezone, units, locale, isLive),
          content: (
            <>
              <div
                className="flex items-center gap-1.5 text-[13px] font-semibold"
                aria-hidden="true"
              >
                <span
                  className="font-medium tabular-nums"
                  style={{
                    color: fast ? fastTideInk(reading.rate) : undefined,
                    opacity: fast ? 1 : 0.85,
                  }}
                >
                  {fast ?? label(reading.state, locale)}
                </span>
                <span
                  className="flex items-center"
                  style={{ color: fastTideInk(reading.rate) ?? (reading.up ? C.high : C.low) }}
                >
                  <TideGlyph state={reading.state} />
                </span>
              </div>
              <div
                className="flex items-baseline gap-1 tabular-nums"
                style={{ fontFamily: "var(--sw-font-rounded, ui-rounded, system-ui, sans-serif)" }}
                aria-hidden="true"
              >
                <span className="text-[44px] leading-none font-medium">
                  {formatHeight(reading.level, units, locale)}
                </span>
                <span className="text-[22px] font-light">{unit}</span>
              </div>
              <div className="text-xs tabular-nums whitespace-pre" aria-hidden="true">
                {leadTime(t, timezone, locale)}
              </div>
            </>
          ),
        };
      },
      draw: (kit) =>
        drawTide(
          kit,
          id,
          kit.view.from === start && kit.view.to === end ? wholeGradient : lineGradient(kit.view),
          timeline,
          extremes,
          scale,
          units,
          chartDatum,
          locale,
          liveDrawing,
        ),
    };
  }, [
    id,
    lineGradient,
    wholeGradient,
    start,
    end,
    timeline,
    extremes,
    rates,
    peaks,
    scale,
    units,
    chartDatum,
    timezone,
    locale,
    levels,
    readLevel,
    liveDrawing,
  ]);

  return (
    <Scrubber
      track={track}
      bounded={bounded}
      timezone={timezone}
      latitude={latitude}
      longitude={longitude}
      locale={locale}
      now={now}
      selected={selected}
      className={className}
      onSelect={heard}
      moveTo={moveTo}
      onNow={onNow}
      onView={onView}
      onClock={setClock}
    />
  );
}
