import { createTestWrapper } from "../helpers.js";
import { G } from "../../src/components/Scrubber.js";
import { Activity, StrictMode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  CurrentScrubber,
  type CurrentScrubberProps,
} from "../../src/components/CurrentScrubber.js";
import { days } from "../../src/utils/time.js";
import type { CurrentEvent } from "../../src/types.js";

const H = 3_600_000;
const M = 60_000;
const PX_PER_HOUR = 18;
/** One pixel of the strip. */
const UNIT_PX_MS = H / PX_PER_HOUR;
const WIDTH = 360;
const t0 = Date.UTC(2026, 9, 10);
const NOW = t0 + 25 * H;

/**
 * Four days of a 12-hour sine: 3 kn for two days, so slack windows are
 * strokes, then 12 kn, so they narrow to dots. The last max ebb has no set.
 */
function fixture(start: number) {
  const timeline = Array.from({ length: 577 }, (_, i) => ({
    time: new Date(start + i * 10 * M),
    speed: (i < 288 ? 3 : 12) * Math.sin((2 * Math.PI * i) / 72),
  }));
  const events: CurrentEvent[] = [];
  for (let h = 3; h < 96; h += 3) {
    const time = new Date(start + h * H);
    const amp = h < 48 ? 3 : 12;
    if (h % 12 === 3) events.push({ time, speed: amp, kind: "maxFlood", direction: 45 });
    else if (h % 12 === 9)
      events.push({ time, speed: -amp, kind: "maxEbb", ...(h < 90 && { direction: 225 }) });
    else events.push({ time, speed: 0, kind: "slack" });
  }
  return { timeline, events };
}

function scrubber(props: Partial<CurrentScrubberProps> = {}, width = WIDTH) {
  return (
    <div data-testid="frame" style={{ width }}>
      <CurrentScrubber
        {...fixture(t0)}
        timezone="UTC"
        latitude={50}
        longitude={0}
        directions={{ flood: 45 }}
        locale="en-US"
        now={NOW}
        className="extra"
        {...props}
      />
    </div>
  );
}

function renderScrubber(props: Partial<CurrentScrubberProps> = {}, width = WIDTH) {
  const view = render(scrubber(props, width));
  return { ...view, slider: screen.getByRole("slider", { name: "Current timeline" }) };
}

const value = (slider: HTMLElement) => Number(slider.getAttribute("aria-valuenow"));
const text = (slider: HTMLElement) => slider.getAttribute("aria-valuetext") ?? "";
/** The pill naming the next stop. */
const commentaryPill = () =>
  screen.queryAllByRole("button").find((b) => !/now/i.test(b.ariaLabel!))!;
const nowPill = () => screen.queryByRole("button", { name: "Return to now" });

/** Waits for the strip to come to rest on `time`, when the pills become reachable. */
async function restsOn(slider: HTMLElement, time: number) {
  await waitFor(
    () => {
      expect(value(slider)).toBe(time);
      expect(commentaryPill().tabIndex).toBe(0);
    },
    { timeout: 4000 },
  );
}

/** Scrolls so `time` is under the center line, as a person would. */
function scrollTo(slider: HTMLElement, time: number) {
  fireEvent.wheel(slider, { deltaX: 40 });
  slider.scrollLeft = ((time - t0) / H) * PX_PER_HOUR - slider.clientWidth / 2;
}

/** A finger down on the strip, then moved by `dx`, `dy`. */
function swipe(slider: HTMLElement, dx: number, dy: number) {
  const at = (clientX: number, clientY: number) => [
    new Touch({ identifier: 1, target: slider, clientX, clientY }),
  ];
  fireEvent.touchStart(slider, { touches: at(100, 100) });
  fireEvent.touchMove(slider, { touches: at(100 + dx, 100 + dy) });
}

/** A tap at `time` on the strip, `y` px below its top. */
function tap(slider: HTMLElement, time: number, y = 100) {
  const rect = slider.getBoundingClientRect();
  const clientX = rect.left + ((time - t0) / H) * PX_PER_HOUR - slider.scrollLeft;
  const init = { clientX, clientY: rect.top + y, pointerType: "touch", pointerId: 1 };
  fireEvent.pointerDown(slider, init);
  fireEvent.pointerMove(slider, init);
  fireEvent.pointerUp(slider, init);
}

const key = (slider: HTMLElement, key: string, shiftKey = false) =>
  fireEvent.keyDown(slider, { key, shiftKey });

/** Moves land directly, so a busy page can't stall a smooth scroll past the rest delay. */
const reduceMotion = () =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));

/** Four hours of a steady 0.2 kn. */
const tinyTimeline = Array.from({ length: 25 }, (_, i) => ({
  time: new Date(t0 + i * 10 * M),
  speed: 0.2,
}));

function renderEmpty(timeline: CurrentScrubberProps["timeline"]) {
  return render(
    <CurrentScrubber timeline={timeline} events={[]} timezone="UTC" latitude={0} longitude={0} />,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CurrentScrubber", () => {
  test("shows full speed and direction at an axis zero while keeping the signed graph", async () => {
    const timeline = fixture(t0).timeline.map((point) => ({
      ...point,
      magnitude: 2,
      direction: 90,
    }));
    const { slider, container } = renderScrubber({ timeline, now: t0 + 24 * H });
    await restsOn(slider, t0 + 24 * H);
    expect(text(slider)).toMatch(/^2\.0 knots, direction east,/);
    expect(screen.getByText("Direction E")).toBeDefined();
    expect(screen.getByText("kn")).toBeDefined();
    expect(screen.queryByText("Slack")).toBeNull();
    const curve = container.querySelector('path[stroke^="url("]')!;
    const ys = [...curve.getAttribute("d")!.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(Math.min(...ys)).toBeLessThan((G.plotTop + G.plotBottom) / 2);
    expect(Math.max(...ys)).toBeGreaterThan((G.plotTop + G.plotBottom) / 2);
  });

  test("inherits the provider preference without a standalone override", async () => {
    render(scrubber(), { wrapper: createTestWrapper({ setFormat: "degrees" }) });
    const slider = screen.getByRole("slider", { name: "Current timeline" });
    await restsOn(slider, NOW);
    expect(screen.getByText("Direction 045°")).toBeDefined();
    expect(text(slider)).toMatch(/^1\.5 knots, direction 45 degrees,/);
  });

  test("uses the chosen degree format for visible and spoken direction", async () => {
    const { slider, rerender } = renderScrubber({ setFormat: "degrees" });
    await restsOn(slider, NOW);
    expect(screen.getByText("Direction 045°")).toBeDefined();
    expect(text(slider)).toMatch(/^1\.5 knots, direction 45 degrees,/);
    expect(text(slider)).not.toContain("true");
    rerender(scrubber({ setFormat: "compass" }));
    expect(screen.getByText("Direction NE")).toBeDefined();
    expect(text(slider)).toMatch(/^1\.5 knots, direction northeast,/);
  });

  test("glides open onto now and reads the current there", async () => {
    const { slider } = renderScrubber();

    expect(value(slider)).toBeLessThan(NOW);
    await restsOn(slider, NOW);
    expect(text(slider)).toBe("1.5 knots, direction northeast, Oct 11, 1:00 AM UTC");
    expect(commentaryPill().ariaLabel).toBe("Maximum flood current in 2 hours");
    expect(commentaryPill().textContent).toBe("Max flood 2h 0m");
    expect(nowPill()).toBeNull();
  });

  test("keeps a gap between a pill's label and its countdown when it has no symbol", async () => {
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);
    const label = within(commentaryPill()).getByText("Max flood");
    const countdown = within(commentaryPill()).getByText("2h 0m");
    const gap = countdown.getBoundingClientRect().left - label.getBoundingClientRect().right;
    expect(gap).toBeGreaterThanOrEqual(3);
  });

  test("frames later than the rest delay don't cut the opening short", async () => {
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
      setTimeout(() => frame(performance.now()), 600),
    );
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    // The opening starts on the slack at 24 h, inside the magnet's reach.
    const { slider } = renderScrubber({ now: t0 + 26 * H });

    await restsOn(slider, t0 + 26 * H);
  });

  test("opens directly on now under Reduce Motion, and moves directly", async () => {
    reduceMotion();
    const { slider } = renderScrubber();

    expect(value(slider)).toBe(NOW);
    await restsOn(slider, NOW);
    fireEvent.click(commentaryPill());
    expect(value(slider)).toBe(t0 + 27 * H);
    expect(document.activeElement).toBe(slider);
  });

  test("treats a browser without matchMedia as allowing motion", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const { slider } = renderScrubber();

    expect(value(slider)).toBeLessThan(NOW);
    await restsOn(slider, NOW);
  });

  test("steps five minutes with the arrow keys and between stops with Shift", async () => {
    reduceMotion();
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);

    key(slider, "ArrowRight");
    expect(value(slider)).toBe(NOW + 5 * M);
    key(slider, "ArrowLeft");
    expect(value(slider)).toBe(NOW);
    key(slider, "Enter");
    expect(value(slider)).toBe(NOW);

    key(slider, "ArrowRight", true);
    expect(value(slider)).toBe(t0 + 27 * H);
    expect(text(slider)).toMatch(/^3\.0 knots, direction northeast/);
    expect(nowPill()!.textContent).toBe("Now");

    key(slider, "ArrowLeft", true);
    key(slider, "ArrowLeft", true);
    expect(value(slider)).toBe(t0 + 24 * H);
    expect(text(slider)).toMatch(/^0\.0 knots, Oct 11/);

    fireEvent.click(nowPill()!);
    expect(document.activeElement).toBe(slider);
    await restsOn(slider, NOW);
    expect(nowPill()).toBeNull();
  });

  test("Shift+Right walks every kind of stop it can reach", () => {
    const { slider } = renderScrubber({ now: t0 });
    const spoken = new Set<string>();
    let last: number;
    do {
      last = value(slider);
      spoken.add(commentaryPill().ariaLabel!.replace(/ in .*/, ""));
      key(slider, "ArrowRight", true);
    } while (value(slider) !== last && commentaryPill());

    expect([...spoken].sort()).toEqual([
      "Maximum ebb current",
      "Maximum flood current",
      "Slack current",
      "Slack window",
      "Slack window closes",
      "Sunrise",
      "Sunset",
    ]);
  });

  test("names and steps to only the stops the center line can reach", async () => {
    // At 375 px the center reaches 10 h 25 m short of the end, at 85 h 35 m.
    const { slider, getByTestId } = renderScrubber({ now: t0 + 85 * H }, 375);
    await waitFor(() => expect(value(slider)).toBe(t0 + 85 * H), { timeout: 4000 });
    expect(commentaryPill()).toBeUndefined();
    key(slider, "ArrowRight", true);
    expect(value(slider)).toBe(t0 + 85 * H);

    // Narrower, the max flood at 87 h comes into reach.
    getByTestId("frame").style.width = "300px";
    // Resize observations wait for a frame, and frames run late while other files keep the browser busy.
    await waitFor(
      () => expect(commentaryPill()?.ariaLabel).toBe("Maximum flood current in 2 hours"),
      { timeout: 4000 },
    );
  });

  test("a Now pill appears only where it can move the strip", async () => {
    reduceMotion();
    // At 1500 px the earliest centerable time is 41 h 40 m, after now.
    const home = t0 + (1500 / 2 / PX_PER_HOUR) * H;
    const { slider } = renderScrubber({}, 1500);
    await restsOn(slider, home);
    expect(nowPill()).toBeNull();

    key(slider, "ArrowRight", true);
    key(slider, "ArrowRight", true);
    expect(value(slider)).toBe(t0 + 42 * H);
    fireEvent.click(nowPill()!);
    await restsOn(slider, home);
    expect(nowPill()).toBeNull();
  });

  test("Reduce Motion opens on the exact instant of now", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { slider } = renderScrubber({ now: NOW + 77_000 });

    await restsOn(slider, NOW + 77_000);
  });

  test("keeps the selection when new data spans a different range", async () => {
    const { slider, rerender } = renderScrubber();
    await restsOn(slider, NOW);

    rerender(scrubber(fixture(t0 + 12 * H)));
    expect(value(slider)).toBe(NOW);
    expect(slider.scrollLeft).toBe(13 * PX_PER_HOUR - WIDTH / 2);

    // Clamped into data that starts after it.
    rerender(scrubber(fixture(t0 + 30 * H)));
    expect(value(slider)).toBe(t0 + 30 * H + (WIDTH / 2 / PX_PER_HOUR) * H);
  });

  test.each([[[]], [[{ time: new Date(t0), speed: 1 }]]])(
    "shows a message for fewer than two samples",
    (timeline) => {
      renderEmpty(timeline);
      expect(screen.queryByRole("slider")).toBeNull();
      expect(screen.getByText("No current predictions for this period.")).toBeDefined();
    },
  );

  test("a tap on the plot centers the nearest stop, or the tapped time", async () => {
    reduceMotion();
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);

    tap(slider, t0 + 27 * H + 10 * M);
    await restsOn(slider, t0 + 27 * H);

    tap(slider, t0 + 26 * H);
    await restsOn(slider, t0 + 26 * H);

    // A lone move or release, and a canceled press, do nothing.
    fireEvent.pointerMove(slider, { pointerType: "mouse" });
    fireEvent.pointerUp(slider);
    fireEvent.pointerDown(slider, { pointerType: "touch" });
    fireEvent.pointerCancel(slider);
    fireEvent.pointerUp(slider);
    expect(value(slider)).toBe(t0 + 26 * H);
  });

  test("a tap on the day row centers a sun event but not a date", async () => {
    reduceMotion();
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);
    const sunrise = days(t0 + 24 * H, t0 + 25 * H, "UTC", 50, 0)[0].sunrise!;

    tap(slider, sunrise + 5 * M, G.sunDotY + 20);
    await restsOn(slider, sunrise);

    // The tap is handled in the event, so a date that moved the strip would have moved it already.
    tap(slider, t0 + 36 * H, G.dayY + 20);
    await restsOn(slider, sunrise);
  });

  test("a day-row tap that stops the opening reports where the strip stopped", async () => {
    const selected: number[] = [];
    const { slider } = renderScrubber({ onSelect: (time) => selected.push(time) });
    await waitFor(() => expect(value(slider)).toBeGreaterThan(NOW - 2 * H + 10 * M));

    tap(slider, t0 + 36 * H, G.dayY + 20);
    expect(selected.at(-1)).toBe(value(slider));
    await waitFor(() => expect(commentaryPill().tabIndex).toBe(0), { timeout: 4000 });
    expect(value(slider)).toBeLessThan(NOW);
    expect(selected.at(-1)).toBe(value(slider));
  });

  test("opens onto now when StrictMode reruns its effects mid-opening", async () => {
    const selected: number[] = [];
    render(<StrictMode>{scrubber({ onSelect: (time) => selected.push(time) })}</StrictMode>);
    const slider = screen.getByRole("slider", { name: "Current timeline" });

    await restsOn(slider, NOW);
    expect(selected).toEqual([NOW]);
  });

  test("an opening hidden after its last frame, before it rests, plays again when shown", async () => {
    const selected: number[] = [];
    const onSelect = (time: number) => selected.push(time);
    const view = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>{scrubber({ onSelect })}</Activity>
    );
    // The glide lands on its first frame, so the hide always falls between the last frame and the rest.
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
      setTimeout(() => frame(performance.now() + 60_000), 0),
    );
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    const { rerender } = render(view("visible"));
    const slider = screen.getByRole("slider", { name: "Current timeline" });
    // The glide has landed within a pixel of now, and the strip hasn't come to rest.
    await waitFor(() => expect(NOW - value(slider)).toBeLessThanOrEqual(UNIT_PX_MS));
    expect(commentaryPill().tabIndex).toBe(-1);

    rerender(view("hidden"));
    rerender(view("visible"));
    await restsOn(slider, NOW);
    expect(selected).toEqual([NOW]);
  });

  test("a strip hidden before it rests under Reduce Motion rests when shown", async () => {
    reduceMotion();
    const view = (mode: "visible" | "hidden") => <Activity mode={mode}>{scrubber()}</Activity>;
    const { rerender } = render(view("visible"));
    const slider = screen.getByRole("slider", { name: "Current timeline" });
    expect(commentaryPill().tabIndex).toBe(-1);

    rerender(view("hidden"));
    rerender(view("visible"));
    await restsOn(slider, NOW);
  });

  test("a strip that has rested stays put when hidden and shown", async () => {
    const view = (mode: "visible" | "hidden") => <Activity mode={mode}>{scrubber()}</Activity>;
    const { rerender } = render(view("visible"));
    const slider = screen.getByRole("slider", { name: "Current timeline" });
    await restsOn(slider, NOW);

    rerender(view("hidden"));
    rerender(view("visible"));
    expect(value(slider)).toBe(NOW);
    await restsOn(slider, NOW);
  });

  test("new data that stops the opening reports where the strip stopped", async () => {
    const selected: number[] = [];
    const onSelect = (time: number) => selected.push(time);
    const { slider, rerender } = renderScrubber({ onSelect });
    await waitFor(() => expect(value(slider)).toBeGreaterThan(NOW - 2 * H + 10 * M));

    // An earlier end changes the span without moving the start, so the strip stays put.
    rerender(scrubber({ onSelect, timeline: fixture(t0).timeline.slice(0, -6) }));
    expect(selected.at(-1)).toBe(value(slider));
    await waitFor(() => expect(commentaryPill().tabIndex).toBe(0), { timeout: 4000 });
    expect(value(slider)).toBeLessThan(NOW);
    expect(selected.at(-1)).toBe(value(slider));
  });

  test("a scroll comes to rest on a stop within the magnet's reach", async () => {
    reduceMotion();
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);

    scrollTo(slider, t0 + 27 * H + 10 * M);
    await restsOn(slider, t0 + 27 * H);

    // Out of reach of any stop, it rests where it was left.
    swipe(slider, -30, 0);
    scrollTo(slider, t0 + 26 * H);
    await restsOn(slider, t0 + 26 * H);

    // Already on a stop, it rests there.
    scrollTo(slider, t0 + 27 * H);
    await restsOn(slider, t0 + 27 * H);
  });

  test("a horizontal wheel stops the opening glide, and a vertical one doesn't", async () => {
    const first = renderScrubber();
    fireEvent.wheel(first.slider, { deltaX: 2, deltaY: 30 });
    await restsOn(first.slider, NOW);
    first.unmount();

    const { slider } = renderScrubber();
    fireEvent.wheel(slider, { deltaX: 30, deltaY: 2 });
    await waitFor(() => expect(commentaryPill().tabIndex).toBe(0), { timeout: 4000 });
    expect(value(slider)).toBeLessThan(NOW - H);
  });

  test("a sideways swipe stops the opening glide, and a vertical one doesn't", async () => {
    const first = renderScrubber();
    swipe(first.slider, 2, 30);
    await restsOn(first.slider, NOW);
    first.unmount();

    const { slider } = renderScrubber();
    swipe(slider, 30, 2);
    await waitFor(() => expect(commentaryPill().tabIndex).toBe(0), { timeout: 4000 });
    expect(value(slider)).toBeLessThan(NOW - H);
  });

  test("unmounting mid-opening cancels its next frame", () => {
    const cancel = vi.fn();
    vi.stubGlobal("requestAnimationFrame", () => 7);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const { unmount } = renderScrubber();

    unmount();

    expect(cancel).toHaveBeenCalledWith(7);
  });

  test("maximum times have their own gray row and move day chrome down only when present", () => {
    const { container, slider, rerender } = renderScrubber();
    const peakTimes = [...container.querySelectorAll(`text[y="${G.eventTimeY + 20}"]`)];
    expect(peakTimes).toHaveLength(16);
    expect(peakTimes.every((t) => t.getAttribute("fill")?.includes("sw-foam"))).toBe(true);
    expect(peakTimes.every((t) => t.getAttribute("font-size") === "12")).toBe(true);
    expect(slider.querySelector("svg")!.getAttribute("height")).toBe("416");
    for (const rect of container.querySelectorAll(
      'mask[id$="halo"] > rect, mask[id$="track"] > rect',
    )) {
      expect(rect.getAttribute("height")).toBe("416");
    }
    expect(
      [...container.querySelectorAll(`text[y="${G.dayY + 20}"]`)].some(
        (t) => t.textContent === "Today",
      ),
    ).toBe(true);
    rerender(scrubber({ events: fixture(t0).events.filter((e) => e.kind === "slack") }));
    expect(container.querySelectorAll(`text[y="${G.eventTimeY + 20}"]`)).toHaveLength(0);
    expect(slider.querySelector("svg")!.getAttribute("height")).toBe("396");
  });

  test("a maximum near a Slack time remains visible on its separate row", () => {
    const events: CurrentEvent[] = [
      { time: new Date(t0 + 24 * H), speed: 0, kind: "slack" },
      { time: new Date(t0 + 24 * H + 5 * M), speed: 3, kind: "maxFlood" },
    ];
    const { container } = renderScrubber({ events, threshold: 0 });
    const slack = container.querySelector(`text[y="${G.eventTimeY}"]`)!;
    const max = container.querySelector(`text[y="${G.eventTimeY + 20}"]`)!;
    expect(slack.textContent).toMatch(/^12:00\sAM$/);
    expect(max.textContent).toMatch(/^12:05\sAM$/);
  });

  test("weak water without a reversal stays yellow, including with windows Off", () => {
    const { container, rerender } = renderScrubber({
      ...fixture(t0),
      timeline: fixture(t0).timeline.map((p) => ({ ...p, speed: 0.2 })),
      events: [],
    });
    const base = () => container.querySelector('path[stroke-width="2.5"]')!;
    expect(base().getAttribute("stroke")).toBe("#f5c96b");
    rerender(
      scrubber({
        timeline: fixture(t0).timeline.map((p) => ({ ...p, speed: 0.2 })),
        events: [],
        threshold: 0,
      }),
    );
    expect(base().getAttribute("stroke")).toBe("#f5c96b");
  });

  test("a continuous window keeps exact Slack times visible in green", () => {
    const data = fixture(t0);
    const { container } = renderScrubber({
      ...data,
      timeline: data.timeline.map((p) => ({ ...p, speed: p.speed / 10 })),
      threshold: 2,
    });
    const times = [...container.querySelectorAll(`text[y="${G.eventTimeY}"]`)];
    expect(times).toHaveLength(15);
    expect(times.some((t) => /^6:00\sAM$/.test(t.textContent!))).toBe(true);
    expect(times.every((t) => t.getAttribute("fill")?.includes("sw-go"))).toBe(true);
    expect(times.at(-1)!.getAttribute("opacity")).toBe("1");
  });

  test("draws comfort windows blue and exact slacks as short green strokes, even with windows off", () => {
    const { container, rerender } = renderScrubber();
    const green = () =>
      [...container.querySelectorAll('path[stroke-width="3.5"]')].filter((p) =>
        p.getAttribute("stroke")?.includes("sw-go"),
      );
    const blue = () =>
      [...container.querySelectorAll('path[stroke-width="3.5"]')].filter((p) =>
        p.getAttribute("stroke")?.includes("sw-graph-line"),
      );
    expect(blue().length).toBeGreaterThan(0);
    expect(green()).toHaveLength(15);
    rerender(scrubber({ threshold: 0 }));
    expect(blue()).toHaveLength(0);
    expect(green()).toHaveLength(15);
  });

  test("a scroll no person made rests where it lands, without the magnet", async () => {
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);

    slider.scrollLeft = ((27 * H + 10 * M) / H) * PX_PER_HOUR - WIDTH / 2;
    await restsOn(slider, t0 + 27 * H + 10 * M);
  });

  test("a glide cut short rests like a scroll", async () => {
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);

    fireEvent.click(commentaryPill());
    // Only the glide being cut rides; the magnet's move after it lands directly.
    reduceMotion();
    slider.scrollLeft = ((30 * H + 5 * M) / H) * PX_PER_HOUR - WIDTH / 2;
    await restsOn(slider, t0 + 30 * H);
  });

  test("a mouse drag pans the strip once it moves past a jitter", async () => {
    reduceMotion();
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);
    const mouse = (x: number) => ({ clientX: x, clientY: 100, pointerType: "mouse", pointerId: 1 });

    fireEvent.pointerDown(slider, mouse(300));
    fireEvent.pointerMove(slider, mouse(303));
    expect(value(slider)).toBe(NOW);
    fireEvent.pointerMove(slider, mouse(120));
    fireEvent.pointerMove(slider, mouse(100));
    fireEvent.pointerUp(slider, mouse(100));
    // 200 px is 11 h 7 m, which rests on the slack at 36 h.
    await restsOn(slider, t0 + 36 * H);
  });

  test("rests after a move even when the browser doesn't scroll", async () => {
    const { slider } = renderScrubber();
    await restsOn(slider, NOW);
    slider.scrollTo = () => {};

    key(slider, "ArrowRight");
    expect(commentaryPill().tabIndex).toBe(-1);
    await restsOn(slider, NOW + 5 * M);
  });

  test("keeps the selected time centered when the width changes", async () => {
    const { slider, getByTestId } = renderScrubber();
    // A resize during the opening leaves the opening to finish the move.
    getByTestId("frame").style.width = `${WIDTH + 40}px`;
    await restsOn(slider, NOW);

    getByTestId("frame").style.width = `${WIDTH + 120}px`;
    // Resize observations wait for a frame, and frames run late while other files keep the browser busy.
    await waitFor(() => expect(slider.scrollLeft).toBe(25 * PX_PER_HOUR - (WIDTH + 120) / 2), {
      timeout: 4000,
    });
    await restsOn(slider, NOW);
  });

  test("follows the clock back to now on returning to the page", async () => {
    reduceMotion();
    const start = Math.floor(Date.now() / H) * H - 48 * H;
    const { slider } = renderScrubber({ ...fixture(start), now: undefined });
    await waitFor(() => expect(commentaryPill().tabIndex).toBe(0), { timeout: 4000 });
    const opened = value(slider);
    expect(Math.abs(opened - Date.now())).toBeLessThan(10_000);

    const realNow = Date.now.bind(Date);
    let skew = H;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + skew);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(value(slider)).toBe(opened);

    visibility.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(value(slider) - opened).toBeGreaterThanOrEqual(H), {
      timeout: 4000,
    });

    // Away from now, a return to the page leaves the selection where it is.
    key(slider, "ArrowLeft", true);
    const away = value(slider);
    skew = 2 * H;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(value(slider)).toBe(away);

    fireEvent.click(nowPill()!);
    await waitFor(() => expect(value(slider) - opened).toBeGreaterThanOrEqual(2 * H), {
      timeout: 4000,
    });
  });

  test("a strip wider than its data has no reading and no Now pill", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    render(
      <CurrentScrubber
        timeline={tinyTimeline}
        events={[]}
        timezone="UTC"
        latitude={85}
        longitude={0}
        now={t0 + 6 * H}
      />,
    );
    const slider = screen.getByRole("slider");
    const opened = value(slider);

    expect(slider.hasAttribute("aria-valuetext")).toBe(false);
    expect(screen.queryAllByRole("button")).toEqual([]);
    key(slider, "ArrowRight", true);
    expect(value(slider)).toBe(opened);
  });

  test.each([
    ["full motion", false],
    ["Reduce Motion", true],
  ])("comes to rest when the opening has nowhere to move, under %s", async (_, reduce) => {
    vi.stubGlobal("matchMedia", () => ({ matches: reduce }));
    render(
      <div style={{ width: 36 }}>
        <CurrentScrubber
          timeline={tinyTimeline}
          events={[{ time: new Date(t0 + 3 * H), speed: 0.2, kind: "maxFlood" }]}
          timezone="UTC"
          latitude={50}
          longitude={0}
          now={t0 - 6 * H}
        />
      </div>,
    );

    // Under full motion the opening runs its full length before the rest delay starts.
    await waitFor(() => expect(commentaryPill().tabIndex).toBe(0), { timeout: 4000 });
    expect(value(screen.getByRole("slider"))).toBe(t0 + H);
  });
});

describe("bounded current windows", () => {
  test.each([
    [360, 24],
    [736, 24],
    [1200, 24],
    [736, 23],
    [736, 25],
    [736, 4],
  ])("centers the actual reading throughout a %i px, %i-hour window", async (width, hours) => {
    reduceMotion();
    const data = fixture(t0);
    const timeline = data.timeline.filter((p) => +p.time <= t0 + hours * H);
    const events = data.events.filter((e) => +e.time <= t0 + hours * H);
    const now = t0 + 2 * H;
    const { slider } = renderScrubber({ timeline, events, now, bounded: true }, width);
    await waitFor(() => expect(value(slider)).toBe(now));
    expect(text(slider)).toMatch(/2:00 AM/);
    expect(slider.scrollLeft).toBeCloseTo(2 * PX_PER_HOUR, 1);
    const curveNow = [...slider.querySelectorAll("circle")].find((c) =>
      c.getAttribute("fill")?.includes("sw-paper"),
    )!;
    const dot = curveNow.getBoundingClientRect();
    expect(dot.left + dot.width / 2).toBeCloseTo(
      slider.getBoundingClientRect().left + slider.clientWidth / 2,
      1,
    );

    // Native scrolling reaches either real endpoint, with no readings beyond them.
    slider.scrollLeft = slider.scrollWidth;
    await waitFor(() => expect(value(slider)).toBe(t0 + hours * H));
    key(slider, "ArrowRight");
    expect(value(slider)).toBe(t0 + hours * H);
    slider.scrollLeft = 0;
    await waitFor(() => expect(value(slider)).toBe(t0));
    key(slider, "ArrowLeft");
    expect(value(slider)).toBe(t0);

    fireEvent.click(nowPill()!);
    await waitFor(() => expect(value(slider)).toBe(now));
    expect(slider.scrollLeft).toBeCloseTo(2 * PX_PER_HOUR, 1);
  });

  test("keeps an early single-day selection centered on resize", async () => {
    reduceMotion();
    const data = fixture(t0);
    const now = t0 + H;
    const { slider, getByTestId } = renderScrubber({
      timeline: data.timeline.slice(0, 145),
      events: data.events.filter((e) => +e.time <= t0 + 24 * H),
      now,
      bounded: true,
    });
    await waitFor(() => expect(value(slider)).toBe(now));
    getByTestId("frame").style.width = "1000px";
    await waitFor(() => expect(slider.clientWidth).toBe(1000));
    expect(value(slider)).toBe(now);
    expect(slider.scrollLeft).toBeCloseTo(PX_PER_HOUR, 1);
  });
});

test("bounded opening, taps, event pills, and host moves share the padded time scale", async () => {
  const data = fixture(t0);
  const day = {
    timeline: data.timeline.slice(0, 145),
    events: data.events.filter((e) => +e.time <= t0 + 24 * H),
  };
  const now = t0 + 2 * H;
  const { slider, rerender } = renderScrubber({ ...day, now, bounded: true }, 736);
  await restsOn(slider, now);
  reduceMotion();
  fireEvent.click(commentaryPill());
  expect(value(slider)).toBe(t0 + 3 * H);

  const rect = slider.getBoundingClientRect();
  const at = {
    clientX: rect.left + slider.clientWidth / 2 + PX_PER_HOUR,
    clientY: rect.top + 100,
    pointerType: "touch",
    pointerId: 1,
  };
  fireEvent.pointerDown(slider, at);
  fireEvent.pointerUp(slider, at);
  expect(value(slider)).toBe(t0 + 4 * H);

  const moveTo = { time: t0 + 26 * H };
  rerender(scrubber({ ...day, now, bounded: true, moveTo }, 736));
  expect(value(slider)).toBe(t0 + 24 * H);
  const next = fixture(t0 + 24 * H);
  rerender(
    scrubber(
      {
        timeline: next.timeline.slice(0, 145),
        events: next.events.filter((e) => +e.time <= t0 + 48 * H),
        now,
        bounded: true,
        moveTo,
      },
      736,
    ),
  );
  expect(value(slider)).toBe(moveTo.time);
  expect(slider.scrollLeft).toBeCloseTo(2 * PX_PER_HOUR, 1);
});

test("changing bounded mode keeps the selection reachable and centered", async () => {
  reduceMotion();
  const data = fixture(t0);
  const now = t0 + 2 * H;
  const { slider, rerender } = renderScrubber({ ...data, now, bounded: true });
  expect(value(slider)).toBe(now);
  rerender(scrubber({ ...data, now, bounded: false }));
  expect(value(slider)).toBe(t0 + 10 * H);
  rerender(scrubber({ ...data, now, bounded: true }));
  expect(value(slider)).toBe(t0 + 10 * H);
  expect(slider.scrollLeft).toBeCloseTo(10 * PX_PER_HOUR, 1);
});

test.each([t0 - H, t0 + 30 * H])(
  "bounded callbacks stay inside the supplied day when now is %i",
  (now) => {
    reduceMotion();
    const data = fixture(t0);
    const selected: number[] = [];
    const onSelect = (time: number) => selected.push(time);
    const { slider, rerender } = renderScrubber(
      { timeline: data.timeline.slice(0, 145), events: [], now, bounded: true, onSelect },
      736,
    );
    expect(value(slider)).toBe(Math.min(t0 + 24 * H, Math.max(t0, now)));
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.every((t) => t >= t0 && t <= t0 + 24 * H)).toBe(true);
    const next = fixture(t0 + 48 * H);
    selected.length = 0;
    rerender(
      scrubber(
        { timeline: next.timeline.slice(0, 145), events: [], now, bounded: true, onSelect },
        736,
      ),
    );
    expect(value(slider)).toBe(t0 + 48 * H);
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.every((t) => t >= t0 + 48 * H && t <= t0 + 72 * H)).toBe(true);
  },
);

test("bounded partial windows draw the maximum the commentary names near the endpoint", () => {
  reduceMotion();
  const data = fixture(t0);
  const { container } = renderScrubber(
    {
      timeline: data.timeline.slice(0, 25),
      events: data.events.filter((e) => +e.time <= t0 + 4 * H),
      now: t0 + 2 * H,
      bounded: true,
    },
    736,
  );
  expect(commentaryPill().ariaLabel).toBe("Maximum flood current in 1 hour");
  const times = [...container.querySelectorAll(`text[y="${G.eventTimeY + 20}"]`)];
  expect(times).toHaveLength(1);
  expect(times[0].textContent).toMatch(/^3:00\sAM$/);
  expect(container.querySelector('text[font-size="18"]')?.textContent).toBe("3.0");
});

test("native bounded scrolling reaches a quarter-hour endpoint at a fractional pixel", async () => {
  reduceMotion();
  const timeline = Array.from({ length: 96 }, (_, i) => ({
    time: new Date(t0 + i * 15 * M),
    speed: 3 * Math.sin((i * Math.PI) / 24),
  }));
  const end = +timeline[timeline.length - 1].time;
  const { slider } = renderScrubber(
    {
      timeline,
      events: fixture(t0).events.filter((e) => +e.time <= end),
      now: t0 + 2 * H,
      bounded: true,
    },
    736,
  );
  expect(value(slider)).toBe(t0 + 2 * H);
  slider.scrollLeft = slider.scrollWidth;
  await waitFor(() => expect(value(slider)).toBe(end));
});

test.each(["minFlood", "minEbb"] as const)("%s speed labels hang into the local turn", (kind) => {
  reduceMotion();
  const { container } = renderScrubber({
    events: [{ time: new Date(t0 + 3 * H), speed: kind === "minFlood" ? 0.1 : -0.1, kind }],
    now: t0 + H,
    bounded: true,
  });
  const label = container.querySelector('text[font-size="18"]')!;
  expect(label.textContent).toBe("0.1");
  expect(label.getAttribute("y")).toBe(kind === "minFlood" ? "-7" : "7");
});
