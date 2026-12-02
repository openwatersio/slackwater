import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test } from "vitest";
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

  test("the dot takes the ink of the line it rides", async () => {
    const onLive = render(strip({ live: readings(2) }));
    await settles(() => expect(spoken()).toContain("3.5"));
    expect(ridingDot(onLive.container).style.backgroundColor).toContain("--sw-paper");
    onLive.unmount();

    const ahead = render(strip({ live: readings(2), selected: NOW + 6 * H }));
    await settles(() => expect(spoken()).toContain("0.5"));
    expect(ridingDot(ahead.container).style.backgroundColor).toContain("--sw-graph-line");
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

  test("a gauge gone quiet leaves now to the prediction", async () => {
    render(strip({ live: readings(2, 6, NOW - 2 * H) }));
    await settles(() => expect(spoken()).toContain("1.5"));
    expect(spoken()).not.toContain("live reading");
  });
});
