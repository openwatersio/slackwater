import { render, screen, waitFor } from "@testing-library/react";
import { Activity } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { G } from "../../src/components/Scrubber.js";
import { TideScrubber, type TideScrubberProps } from "../../src/components/TideScrubber.js";
import type { TimelineEntry } from "../../src/types.js";
import { H, NOW, t0, tides } from "../scrubber-fixtures.js";

const M = 60_000;
/** The fixture's prediction: a 12-hour sine about 1 m. */
const predicted = (t: number) => 1 + Math.sin((2 * Math.PI * (t - t0)) / (12 * H));

/** Readings every five minutes over the `hours` before `until`, `gap` above the prediction. */
function readings(gap: number, hours = 6, until = NOW): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  for (let t = until - hours * H; t <= until; t += 5 * M) {
    out.push({ time: new Date(t), level: predicted(t) + gap });
  }
  return out;
}

function strip(props: Partial<TideScrubberProps> = {}) {
  return (
    <div style={{ width: 360 }}>
      <TideScrubber
        {...tides()}
        timezone="UTC"
        latitude={50}
        longitude={0}
        units="meters"
        locale="en-US"
        now={NOW}
        {...props}
      />
    </div>
  );
}

/** The strip glides onto its opening moment, and slower beside the rest of the suite. */
const settles = (check: () => void) => waitFor(check, { timeout: 4000 });
const slider = () => screen.getByRole("slider", { name: "Tide timeline" });
const spoken = () => slider().getAttribute("aria-valuetext") ?? "";
const ridingDot = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("div.rounded-full")].find(
    (d) => d.style.width === "13px",
  )!;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TideScrubber live readings", () => {
  test("the headline reads the live level at now", async () => {
    // The prediction at NOW is 1.5 m; the gauge reads 2 m above it.
    render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
    expect(spoken()).toContain("live reading");
  });

  test("ahead of now the headline is the prediction", async () => {
    render(strip({ live: readings(2), selected: NOW + 6 * H }));
    await settles(() => expect(spoken()).toContain("0.5"));
    expect(spoken()).not.toContain("live reading");
  });

  test("without readings the headline is the prediction", async () => {
    render(strip());
    await settles(() => expect(spoken()).toContain("1.5"));
    expect(spoken()).not.toContain("live reading");
  });

  test("an empty list draws the strip a missing one does", () => {
    const html = (props: Partial<TideScrubberProps>) => {
      const view = render(strip(props));
      const out = view.container.innerHTML.replace(/_r_\w+_|«\w+»|:r\w+:/g, "ID");
      view.unmount();
      return out;
    };
    expect(html({ live: [] })).toBe(html({}));
  });

  test("the dot turns blue on live readings and is white everywhere else", async () => {
    const onLive = render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
    // Blue against the white live line it rides.
    expect(ridingDot(onLive.container).style.backgroundColor).toContain("--sw-graph-line");
    expect(ridingDot(onLive.container).style.boxShadow).toContain("--sw-graph-line");
    onLive.unmount();

    // On the prediction it is the white dot every strip has, readings or not.
    const ahead = render(strip({ live: readings(2), selected: NOW + 6 * H }));
    await settles(() => expect(spoken()).toContain("0.5"));
    expect(ridingDot(ahead.container).style.backgroundColor).toBe("");
    expect(ridingDot(ahead.container).className).toContain("bg-white");
    // Its usual white glow, not a shadow with no colour in it.
    expect(ridingDot(ahead.container).style.boxShadow).toContain("255");
  });

  test("the dot stays white on a strip with no readings", async () => {
    const view = render(strip());
    await settles(() => expect(spoken()).toContain("1.5"));
    expect(ridingDot(view.container).style.backgroundColor).toBe("");
    expect(ridingDot(view.container).className).toContain("bg-white");
  });

  test("the scale makes room for water above every predicted high", async () => {
    // The fixture's highs are 2 m; the gauge reads 3 m above a 1.5 m prediction.
    const view = render(strip({ live: readings(3) }));
    await settles(() => expect(spoken()).toContain("4.5"));
    await settles(() => {
      const top = parseFloat(ridingDot(view.container).style.top);
      expect(top).toBeGreaterThan(G.plotTop);
      expect(top).toBeLessThan(G.plotBottom);
    });
  });

  test("readings that arrive later rise into the headline", async () => {
    const view = render(strip());
    await settles(() => expect(spoken()).toContain("1.5"));
    view.rerender(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
  });

  test("a source whose readings arrive late still reads at now, within the reach it gives", async () => {
    // The newest reading is half an hour old: past the usual reach, inside this source's forty-five minutes.
    const late = readings(2, 6, NOW - 30 * M);
    render(strip({ live: late, liveReach: 45 * M }));
    await settles(() => expect(spoken()).toContain("3.5"));
    expect(spoken()).toContain("live reading");
  });

  test("late readings inside their reach run to now with the drop, not a ring", async () => {
    const view = render(strip({ live: readings(2, 6, NOW - 30 * M), liveReach: 45 * M }));
    await settles(() => expect(view.container.querySelector("[data-live-drop]")).not.toBeNull());
    expect(view.container.querySelector("[data-live-end]")).toBeNull();
  });

  test("the same late readings leave now to the prediction at the usual reach", async () => {
    render(strip({ live: readings(2, 6, NOW - 30 * M) }));
    await settles(() => expect(spoken()).toContain("1.5"));
    expect(spoken()).not.toContain("live reading");
  });

  test("a gauge gone quiet leaves now to the prediction", async () => {
    render(strip({ live: readings(2, 6, NOW - 2 * H) }));
    await settles(() => expect(spoken()).toContain("1.5"));
    expect(spoken()).not.toContain("live reading");
  });
});

/** The numbers of an SVG path's points, as [x, y] pairs. */
const points = (d: string) =>
  [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const stretches = (container: HTMLElement) => [...container.querySelectorAll("[data-live]")];
const opacity = (el: Element | null) => Number(getComputedStyle(el!).opacity);

describe("TideScrubber live drawing", () => {
  test("draws nothing live without readings", () => {
    const view = render(strip());
    expect(stretches(view.container)).toHaveLength(0);
  });

  test("draws one group for each stretch", async () => {
    const live = [...readings(2, 3, NOW - 4 * H), ...readings(2, 2)];
    const view = render(strip({ live }));
    await settles(() => expect(stretches(view.container)).toHaveLength(2));
  });

  test("a reporting gauge stops at now with a drop to the prediction", async () => {
    const view = render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
    const [stretch] = stretches(view.container);
    const line = points(stretch.querySelector("[data-live-line]")!.getAttribute("d")!);
    const drop = stretch.querySelector("[data-live-drop]")!;
    expect(Number(drop.getAttribute("x1"))).toBeCloseTo(line[line.length - 1][0], 1);
    // Down the strip: the prediction is below the live water.
    expect(Number(drop.getAttribute("y2"))).toBeGreaterThan(Number(drop.getAttribute("y1")));
    expect(stretch.querySelector("[data-live-end]")).toBeNull();
  });

  test("a gauge gone quiet ends in a ring short of now", async () => {
    const view = render(strip({ live: readings(2, 6, NOW - 2 * H) }));
    await settles(() => expect(stretches(view.container)).toHaveLength(1));
    const [stretch] = stretches(view.container);
    expect(stretch.querySelector("[data-live-end]")).not.toBeNull();
    expect(stretch.querySelector("[data-live-drop]")).toBeNull();
  });

  test("live readings are in front while the reader is on them", async () => {
    const view = render(strip({ live: readings(2) }));
    await settles(() =>
      expect(stretches(view.container)[0]?.getAttribute("data-live-front")).toBe("true"),
    );
    const [stretch] = stretches(view.container);
    await settles(() => {
      expect(opacity(stretch.querySelector("[data-live-ground]"))).toBe(1);
      expect(opacity(stretch.querySelector("[data-live-line]"))).toBe(1);
    });
  });

  test("the prediction is in front once the reader moves off them", async () => {
    const view = render(strip({ live: readings(2), selected: NOW + 6 * H }));
    await settles(() => expect(spoken()).toContain("0.5"));
    const [stretch] = stretches(view.container);
    expect(stretch.getAttribute("data-live-front")).toBe("false");
    await settles(() => {
      expect(opacity(stretch.querySelector("[data-live-ground]"))).toBe(0);
      expect(opacity(stretch.querySelector("[data-live-line]"))).toBeLessThan(1);
    });
  });

  test("water below the prediction draws under its ghost", async () => {
    const view = render(strip({ live: readings(-1) }));
    await settles(() => expect(spoken()).toContain("0.5"));
    const [stretch] = stretches(view.container);
    const line = points(stretch.querySelector("[data-live-line]")!.getAttribute("d")!);
    const drop = stretch.querySelector("[data-live-drop]")!;
    // Up the strip this time: the prediction is above the live water.
    expect(Number(drop.getAttribute("y2"))).toBeLessThan(line[line.length - 1][1]);
    expect(stretch.querySelector("[data-live-fill]")!.getAttribute("d")).toContain(
      ` ${G.plotBottom}Z`,
    );
  });
});

describe("TideScrubber live readings and the clock", () => {
  test("with the reader's own clock, nothing live is read past now", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    render(strip({ now: undefined, live: readings(2, 6, NOW - 2 * M), selected: NOW + 10 * M }));
    await settles(() => expect(spoken()).toContain("1:10"));
    expect(spoken()).not.toContain("live reading");
  });

  test("with the reader's own clock, now reads the gauge", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    render(strip({ now: undefined, live: readings(2, 6, NOW - 2 * M) }));
    await settles(() => expect(spoken()).toContain("live reading"));
  });

  test("a server render with no clock draws nothing live", () => {
    const html = renderToString(strip({ now: undefined, live: readings(2) }));
    expect(html).not.toContain("data-live");
    expect(html).not.toContain("live reading");
  });

  test("a server render on a live moment draws it in front and inside the plot", () => {
    const html = renderToString(strip({ live: readings(3), selected: NOW }));
    expect(html).toContain('data-live-front="true"');
    const line = /data-live-line="" d="([^"]+)"/.exec(html)![1];
    for (const [, y] of points(line)) {
      expect(y).toBeGreaterThanOrEqual(G.plotTop);
      expect(y).toBeLessThanOrEqual(G.plotBottom);
    }
  });

  test("a server render leaves out readings beyond its first view", () => {
    // Readings the strip holds, three days from the moment the server draws.
    const live = readings(2, 4, t0 + 8 * H);
    expect(renderToString(strip({ live, selected: t0 + 6 * H }))).toContain("data-live");
    expect(renderToString(strip({ live, selected: t0 + 80 * H }))).not.toContain("data-live");
  });

  test("the spoken reading names the gauge last, clear of the predicted rate", async () => {
    render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toMatch(/live reading$/));
  });

  test("a rise cut short by hiding the strip finishes when it shows again", async () => {
    const view = (mode: "visible" | "hidden", live?: TimelineEntry[]) => (
      <Activity mode={mode}>{strip({ live })}</Activity>
    );
    const { rerender } = render(view("visible"));
    await settles(() => expect(spoken()).toContain("1.5"));
    rerender(view("visible", readings(2)));
    rerender(view("hidden", readings(2)));
    rerender(view("visible", readings(2)));
    await settles(() => expect(spoken()).toContain("3.5"));
  });
});

describe("TideScrubber live drawing beside the prediction's marks", () => {
  test("covers nothing: the turns behind now stay in view", async () => {
    const view = render(strip({ live: readings(2, 12) }));
    await settles(() =>
      expect(stretches(view.container)[0]?.getAttribute("data-live-front")).toBe("true"),
    );
    const [stretch] = stretches(view.container);
    expect([...stretch.querySelectorAll("rect")].filter((r) => !r.closest("defs"))).toEqual([]);
    const mark = view.container.querySelector("svg g[opacity] > circle")!;
    expect(stretch.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("the line bends where the readings do, between the prediction's samples", async () => {
    // A flat prediction sampled hourly; the gauge reads 0, 1 and 0 above it over the last half hour.
    const timeline = Array.from({ length: 97 }, (_, i) => ({
      time: new Date(t0 + i * H),
      level: 1,
    }));
    const live = [30, 15, 0].map((m, i) => ({
      time: new Date(NOW - m * M),
      level: i === 1 ? 2 : 1,
    }));
    const view = render(strip({ timeline, extremes: [], live }));
    await settles(() => expect(stretches(view.container)).toHaveLength(1));
    const line = points(
      stretches(view.container)[0].querySelector("[data-live-line]")!.getAttribute("d")!,
    );
    expect(line).toHaveLength(3);
    // Up the strip in the middle, where the gauge read highest.
    expect(line[1][1]).toBeLessThan(line[0][1]);
    expect(line[1][1]).toBeLessThan(line[2][1]);
  });

  test("the curve hands over to the live line across the stretch's fade-in", async () => {
    const view = render(strip({ live: readings(2, 12) }));
    await settles(() => expect(stretches(view.container)).toHaveLength(1));
    const hole = view.container.querySelector('mask[id$="liveholes"] rect[fill^="url"]')!;
    const fill = view.container.ownerDocument.getElementById(
      /url\(#(.+)\)/.exec(hole.getAttribute("fill")!)![1],
    )!;
    const fade = view.container.querySelector('[id*="livefade"]')!;
    for (const edge of ["x1", "x2"]) {
      expect(fill.getAttribute(edge)).toBe(fade.getAttribute(edge));
    }
  });
});

describe("TideScrubber without live readings", () => {
  test("nests the prediction's curve as it always has, so a page rendered before live readings existed still hydrates", () => {
    const view = render(strip());
    const curve = view.container.querySelector('path[stroke^="url("]')!;
    // The past mask directly inside the halo mask, with no layer between them.
    expect(curve.parentElement!.getAttribute("mask")).toContain("past");
    expect(curve.parentElement!.parentElement!.getAttribute("mask")).toContain("halo");
  });
});

describe("TideScrubber live readings between sparse predictions", () => {
  test("fits the scale to readings that fall between the prediction's samples", async () => {
    // Two predictions a day apart, both 1 m; the gauge reads 3 m around noon.
    const timeline = [0, 24].map((h) => ({ time: new Date(t0 + h * H), level: 1 }));
    const noon = t0 + 12 * H;
    const live = [10, 5, 0].map((m) => ({ time: new Date(noon - m * M), level: 3 }));
    const view = render(strip({ timeline, extremes: [], now: noon, bounded: true }));
    view.rerender(strip({ timeline, extremes: [], now: noon, bounded: true, live }));
    await settles(() => expect(spoken()).toContain("3.00"));
    await settles(() => {
      const top = parseFloat(ridingDot(view.container).style.top);
      expect(top).toBeGreaterThan(G.plotTop);
      expect(top).toBeLessThan(G.plotBottom);
      // The prediction it is compared with stays in the plot too: the drop's foot is on the 1 m curve.
      const foot = Number(view.container.querySelector("[data-live-drop]")!.getAttribute("y2"));
      expect(foot).toBeLessThan(G.plotBottom);
      expect(foot).toBeGreaterThan(top);
    });
  });
});

describe("TideScrubber live readings as the reader and the host move", () => {
  test("the headline is the gauge's own level from the first frame of the rise", async () => {
    const view = render(strip());
    await settles(() => expect(spoken()).toContain("1.5"));
    view.rerender(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("live reading"));
    // Never a height part-way between the prediction and the gauge.
    expect(spoken()).toContain("3.5");
  });

  test("taking the readings away returns the headline to the prediction", async () => {
    const view = render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
    view.rerender(strip());
    await settles(() => expect(spoken()).toContain("1.5"));
    expect(spoken()).not.toContain("live reading");
    expect(stretches(view.container)).toHaveLength(0);
  });

  test("moving off the readings and back trades which is in front", async () => {
    const live = readings(2);
    const view = render(strip({ live }));
    const frontIs = (value: string) =>
      settles(() =>
        expect(stretches(view.container)[0]?.getAttribute("data-live-front")).toBe(value),
      );
    await frontIs("true");
    view.rerender(strip({ live, moveTo: { time: NOW + 6 * H } }));
    await frontIs("false");
    view.rerender(strip({ live, moveTo: { time: NOW - H } }));
    await frontIs("true");
  });

  test("a reader at now follows the host's clock, and hears the newer reading", async () => {
    const view = render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
    // Half an hour on the host passes its clock and the gauge's newer readings; the prediction there is 1.71 m.
    view.rerender(strip({ now: NOW + 30 * M, live: readings(2, 6, NOW + 30 * M) }));
    await settles(() => expect(spoken()).toContain("1:30"));
    expect(spoken()).toContain("3.7");
    expect(screen.queryByRole("button", { name: "Return to now" })).toBeNull();
  });

  test("a reader who has moved away is left where they are when the host's clock moves", async () => {
    const view = render(strip({ live: readings(2), selected: NOW + 6 * H }));
    await settles(() => expect(spoken()).toContain("0.5"));
    const said = spoken();
    view.rerender(
      strip({ now: NOW + 30 * M, live: readings(2, 6, NOW + 30 * M), selected: NOW + 6 * H }),
    );
    await new Promise((done) => setTimeout(done, 400));
    expect(spoken()).toBe(said);
  });

  test("a long run of close readings draws about a point a pixel", async () => {
    // A minute apart for twelve hours: 720 readings across 216 px.
    const live: TimelineEntry[] = Array.from({ length: 721 }, (_, i) => {
      const t = NOW - 12 * H + i * M;
      return { time: new Date(t), level: predicted(t) + 2 };
    });
    const view = render(strip({ live }));
    await settles(() => expect(stretches(view.container)).toHaveLength(1));
    const line = points(
      stretches(view.container)[0].querySelector("[data-live-line]")!.getAttribute("d")!,
    );
    expect(line.length).toBeLessThan(500);
    expect(line.length).toBeGreaterThan(200);
  });
});
