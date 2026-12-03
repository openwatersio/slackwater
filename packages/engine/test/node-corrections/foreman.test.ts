import { describe, it, expect } from "vitest";
import { astro } from "../../src/tidal-astronomy.js";
import constituents from "../../src/constituents/index.js";
import { foreman } from "../../src/node-corrections/index.js";
import table from "../../src/node-corrections/foreman.json" with { type: "json" };
import reference from "../../../../fixtures/foreman-utide.json" with { type: "json" };

const turn = (degrees: number) => degrees - 360 * Math.round(degrees / 360);

describe("foreman", () => {
  // UTide's own f and u, written by scripts/gen-foreman.py and shared with Swift and Kotlin. The two astronomies differ in their
  // polynomials, which leaves about 1e-5 in f and 0.002° in u.
  it.each(reference.map((r) => [r.time, r.latitude, r.values] as const))(
    "matches UTide at %s, latitude %d",
    (time, latitude, values) => {
      const a = astro(new Date(time));
      const fundamentals = foreman(latitude);
      for (const [name, [f, u]] of Object.entries(values)) {
        const c = constituents[name].correction(a, fundamentals);
        expect(c.f, name).toBeCloseTo(f, 4);
        expect(Math.abs(turn(c.u - u)), name).toBeLessThan(0.01);
      }
    },
  );

  // Foreman's set changes f and u only. The catalog's arguments are t_tide's except on these lines,
  // so their phases as t_tide publishes them differ by this much; the docs list them. t_tide's M7 is
  // 3.5 times M2's argument wrapped to a turn, so it flips between agreeing and 180° with the date.
  const argumentOffsets: Record<string, number> = { O2: 180 };
  it("has UTide's arguments on every line but O2 and M7", () => {
    for (const { time, arguments: v } of reference) {
      const a = astro(new Date(time));
      for (const [name, utide] of Object.entries(v)) {
        const off = Math.abs(
          turn(constituents[name].value(a) - utide - (argumentOffsets[name] ?? 0)),
        );
        expect(name === "M7" ? Math.min(off, 180 - off) : off, name).toBeLessThan(0.01);
      }
    }
  });

  it("has UTide's values for every line in the table", () => {
    const lines = [...Object.keys(table.satellites), ...Object.keys(table.products)];
    for (const { values } of reference) expect(Object.keys(values).sort()).toEqual(lines.sort());
  });

  it("gives M1 the correction of its line, which t_tide calls NO1", () => {
    const a = astro(new Date("2010-05-01T00:00:00Z"));
    const fundamentals = foreman(60);
    expect(constituents.M1.correction(a, fundamentals)).toEqual(
      constituents.NO1.correction(a, fundamentals),
    );
  });

  it("keeps each date's sums apart in one instance", () => {
    const shared = foreman(60);
    for (const when of ["2001-03-01T00:00:00Z", "2015-09-01T00:00:00Z"]) {
      const a = astro(new Date(when));
      expect(shared.M2(a, 0)).toEqual(foreman(60).M2(a, 0));
      expect(shared.M4(a, 0)).toEqual(foreman(60).M4(a, 0));
    }
  });

  it("gives each caller its own result, so changing one leaves the next alone", () => {
    const a = astro(new Date("2024-01-01T00:00:00Z"));
    const fundamentals = foreman(60);
    const M4 = fundamentals.M4(a, 0);
    fundamentals.M2(a, 0).f = 0;
    expect(fundamentals.M2(a, 0).f).not.toBe(0);
    expect(fundamentals.M4(a, 0)).toEqual(M4);
  });

  it("takes NO1's argument to hold one turn of p when no count is given", () => {
    const a = astro(new Date("2010-05-01T00:00:00Z"));
    const { NO1 } = foreman(60);
    expect((NO1 as (astro: unknown) => unknown)(a)).toEqual(NO1(a, 1));
  });

  it("gives t_tide's H1 and H2 the corrections of the catalog's alpha2 and M(KS)2", () => {
    const fundamentals = foreman(60);
    expect(fundamentals.H1).toBe(fundamentals.alpha2);
    expect(fundamentals.H2).toBe(fundamentals["M(KS)2"]);
    expect(fundamentals.M1).toBe(fundamentals.NO1);
  });

  it("adds p back for an M1 argument without it, at the argument's epoch", () => {
    const a = astro(new Date("2010-05-01T00:00:00Z"));
    const epoch = astro(new Date("2010-01-01T00:00:00Z"));
    const { M1 } = foreman(60);
    expect(turn(M1(a, 0, epoch).u - M1(a, 1).u - epoch.p.value)).toBeCloseTo(0, 9);
  });

  it("builds no product from M1 or NO1, the lines whose correction needs a perigee count", () => {
    for (const members of Object.values(table.products))
      expect((members as [string, number][]).map(([m]) => m)).not.toContain("M1");
    for (const members of Object.values(table.products))
      expect((members as [string, number][]).map(([m]) => m)).not.toContain("NO1");
  });

  it("holds the latitude 5° from the equator, on either side", () => {
    const a = astro(new Date("2010-05-01T00:00:00Z"));
    expect(foreman(0).K1(a, 0)).toEqual(foreman(4).K1(a, 0));
    expect(foreman(-1).K1(a, 0)).toEqual(foreman(-5).K1(a, 0));
    expect(foreman(-1).K1(a, 0)).not.toEqual(foreman(1).K1(a, 0));
  });

  it.each(["Sa", "SA_KV", "S1", "MSf", "MSm", "Mf"])(
    "leaves %s uncorrected, as t_tide does or has no such line",
    (name) => {
      const a = astro(new Date("2010-05-01T00:00:00Z"));
      expect(constituents[name].correction(a, foreman(60))).toEqual({ f: 1, u: 0 });
    },
  );

  it.each([Number.NaN, 91, -90.5])("rejects latitude %d", (latitude) => {
    expect(() => foreman(latitude)).toThrow("invalidLatitude");
  });
});
