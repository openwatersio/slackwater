import { flowPeaks, levelAt, levelRange, readTide, tideRates } from "@slackwater/engine";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import type { Extreme, TimelineEntry, Units } from "../types.js";
import { EDGE_MS, awayFromEdges, targetsWithin, thinLabels } from "../utils/scrubber.js";
import { liveLevels, type LiveLevels } from "../utils/live.js";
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
  timezone: string;
  latitude: number;
  longitude: number;
  /** The units the timeline and extremes are in. */
  units: Units;
  /** False when the heights aren't above a chart datum (a response without `datum`), so 0 is unmarked. */
  chartDatum?: boolean;
  /** BCP 47 locale for clocks and dates; defaults to the reader's. */
  locale?: string;
  /** The current instant; defaults to the clock, read on mount. Pass it to render deterministically (prerendering). */
  now?: number;
  className?: string;
}

/** The fit that opens the strip: the two days either side of its moment, as the app first builds them. */
function openingScale(timeline: TimelineEntry[], at: number): TideScale {
  const r =
    levelRange(timeline, new Date(at - 48 * HOUR), new Date(at + 48 * HOUR)) ??
    levelRange(timeline, timeline[0].time, timeline[timeline.length - 1].time)!;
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
  const nowLevel =
    now !== undefined && now >= g.start && now <= g.end
      ? (live?.level(now) ?? levelAt(timeline, new Date(now)))
      : undefined;
  const front = live?.front ?? false;
  const fades = { transition: `opacity ${FRONT_MS}ms, stroke-width ${FRONT_MS}ms` };
  const stretches = (live?.levels.stretches ?? [])
    .filter((s) => s.to >= g.start && s.from <= g.end)
    .map((s) => {
      // Sampled where the prediction is, so the live line draws as smoothly as the curve under it.
      const times = [
        s.from,
        ...timeline.map((p) => p.time.getTime()).filter((t) => t > s.from && t < s.to),
        s.to,
      ];
      const points = times.flatMap((t) => {
        const level = live!.level(t);
        return level === undefined ? [] : [{ x: g.x(t), y: y(level) }];
      });
      const line = points
        .map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join("");
      const predictedEnd = levelAt(timeline, new Date(s.to));
      return {
        ...s,
        line,
        first: points[0],
        last: points[points.length - 1],
        dropTo: predictedEnd === undefined ? undefined : y(predictedEnd),
        // A gauge still reporting runs to now; one gone quiet, or ended by a hole, stops short of it.
        reachesNow: now !== undefined && s.to >= now,
      };
    })
    .filter((s) => s.first && s.last.x > s.first.x);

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
        {/* While the reader is on live readings the prediction steps back behind them. */}
        <g
          mask={pastMask}
          style={live ? { ...fades, opacity: front ? BEHIND_OPACITY : 1 } : undefined}
        >
          <path
            d={curve}
            fill="none"
            stroke={`url(#${id}line)`}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>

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

      {stretches.map((s) => {
        const span = s.last.x - s.first.x;
        return (
          <g key={s.from} data-live="" data-live-front={front} mask={`url(#${id}livein${s.from})`}>
            <defs>
              {/* Each stretch fades in from its oldest end, so it grows out of the prediction. */}
              <linearGradient
                id={`${id}livefade${s.from}`}
                gradientUnits="userSpaceOnUse"
                x1={s.first.x}
                x2={s.first.x + span * 0.3}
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
              <clipPath id={`${id}livespan${s.from}`}>
                <rect x={s.first.x} y={G.plotTop} width={span} height={PLOT_DEPTH} />
              </clipPath>
            </defs>
            <g data-live-ground="" style={{ ...fades, opacity: front ? 1 : 0 }}>
              {/* The live water covers the prediction it replaces, which stays as a ghost. */}
              <rect x={s.first.x} y={G.plotTop} width={span} height={PLOT_DEPTH} fill={C.canvas} />
              <path
                data-live-ghost=""
                d={curve}
                fill="none"
                stroke={C.foam}
                strokeOpacity={0.3}
                strokeWidth={1.25}
                strokeDasharray="2 5"
                strokeLinecap="round"
                clipPath={`url(#${id}livespan${s.from})`}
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
            {s.reachesNow ? (
              s.dropTo !== undefined && (
                // The break: the live water stops at now, and the prediction carries on from its own height.
                <line
                  data-live-drop=""
                  x1={s.last.x}
                  x2={s.last.x}
                  y1={s.last.y}
                  y2={s.dropTo}
                  stroke={C.paper}
                  strokeOpacity={0.7}
                  strokeWidth={1.5}
                  strokeDasharray="1 4"
                  strokeLinecap="round"
                />
              )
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
            )}
          </g>
        );
      })}

      {nowLevel !== undefined && <circle cx={g.x(now!)} cy={y(nowLevel)} r={3.5} fill={C.paper} />}

      {dayChrome}
    </>
  );
}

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

/** How finely a stretch of live levels is sampled when fitting the scale. */
const LIVE_SCAN_MS = 10 * 60_000;
/** How long readings take to rise out of the prediction when they arrive on a drawn strip. */
const RISE_MS = 900;

/**
 * How far the strip has risen from the prediction to its live levels, 0 to 1.
 * Readings present when the strip mounts are drawn in place; readings that
 * arrive later rise once, and more of them don't replay it.
 */
function useRise(has: boolean): number {
  const [rise, setRise] = useState(has ? 1 : 0);
  const was = useRef(has);
  useEffect(() => {
    if (has === was.current) return;
    was.current = has;
    if (!has) return setRise(0);
    if (prefersReducedMotion()) return setRise(1);
    let frame = 0;
    const began = performance.now();
    const step = (time: number) => {
      const f = Math.min((time - began) / RISE_MS, 1);
      setRise(eased(f));
      if (f < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [has]);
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
    return <EmptyStrip message={EMPTY_TIDE_MESSAGE} className={props.className} />;
  }
  return <TideStrip {...props} />;
}

function TideStrip({
  timeline,
  extremes,
  live,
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
  const levels = useMemo(() => liveLevels(live, timeline, now), [live, timeline, now]);
  const rise = useRise(levels !== undefined);
  /** The live level where there is one, part-way up from the prediction while it rises; else the prediction. */
  const readLevel = useCallback(
    (t: number) => {
      const predicted = levelAt(timeline, new Date(t));
      const gap = levels?.gapAt(t);
      return predicted === undefined || gap === undefined ? predicted : predicted + gap * rise;
    },
    [timeline, levels, rise],
  );
  // Live readings draw in front only while the reader is on them. A flag, not the moment, so a drag redraws the strip only on crossing into or out of them.
  const [front, setFront] = useState(false);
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
  /** The water's range over a span of the strip, live levels included. */
  const rangeIn = useCallback(
    (from: number, to: number) => {
      const r = levelRange(timeline, new Date(from), new Date(to));
      if (!r || !levels) return r;
      let { min, max } = r;
      for (const s of levels.stretches) {
        for (let t = Math.max(s.from, from); t <= Math.min(s.to, to); t += LIVE_SCAN_MS) {
          const level = levels.levelAt(t);
          if (level === undefined) continue;
          min = Math.min(min, level);
          max = Math.max(max, level);
        }
      }
      return { min, max };
    },
    [timeline, levels],
  );
  const peaks = useMemo(() => flowPeaks(rates, FAST_RATE), [rates]);

  // The drawn scale, and the governor's target it glides toward. Without a moment the
  // server fits the strip's middle, where it draws, and the client refits around the clock on mount.
  const start = timeline[0].time.getTime();
  const end = timeline[timeline.length - 1].time.getTime();
  const [moment] = useState(() => openingMoment(selected, start, end));
  const [scale, setScale] = useState(() =>
    openingScale(timeline, moment ?? now ?? (start + end) / 2),
  );
  const shown = useRef(scale);
  shown.current = scale;
  const held = useRef(scale);
  /** The opening fit waits for the clock; an Activity shown again keeps the governed scale. */
  const opensOnClock = useRef(moment === undefined && now === undefined);
  useIsomorphicLayoutEffect(() => {
    if (!opensOnClock.current) return;
    opensOnClock.current = false;
    held.current = openingScale(timeline, Date.now());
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
  // Readings that arrive on a resting strip refit it; nothing else would until the reader moves.
  const viewed = useRef<{ t: number; span: number } | undefined>(undefined);
  const refit = useCallback(
    (t: number, span: number) => {
      viewed.current = { t, span };
      onView(t, span);
    },
    [onView],
  );
  useEffect(() => {
    if (levels && viewed.current) onView(viewed.current.t, viewed.current.span);
  }, [levels, onView]);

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
      label: "Tide timeline",
      start,
      end,
      y: (t) => y(readLevel(t) ?? scale.mid),
      dot: {
        size: 13,
        glow: 4,
        // The dot takes the ink of the line it rides.
        color: levels && ((t) => (levels.gapAt(t) === undefined ? C.line : C.paper)),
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
        const reading = isLive
          ? { ...predicted, level: readLevel(t) ?? predicted.level }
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
                  {fast ?? reading.state}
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
      onView={refit}
    />
  );
}
