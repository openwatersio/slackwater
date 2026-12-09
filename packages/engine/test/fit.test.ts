import { describe, expect, test, vi } from "vitest";
import input from "../../../fixtures/harmonic-fit.json";
import parity from "../../../fixtures/harmonic-fit-parity.json";
import invalid from "../../../fixtures/harmonic-fit-invalid.json";
import { astro, constituents, fit, type HarmonicFit, type HarmonicSample } from "../src/index.js";
import { Matrix, SingularValueDecomposition } from "ml-matrix";
import { fitLimits } from "../src/fit.js";
import { foreman, schureman, type Fundamentals } from "../src/node-corrections/index.js";

const astronomy = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../src/tidal-astronomy.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/tidal-astronomy.js")>();
  return {
    ...actual,
    astro: (time: Date) => {
      astronomy.calls++;
      return actual.astro(time);
    },
  };
});

const samples = input.cases[0].samples.map(({ t, v }) => ({ time: new Date(t), value: v }));
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const residualRms = (data: readonly HarmonicSample[], result: HarmonicFit) =>
  Math.sqrt(
    data.reduce((sum, { time, value }) => {
      const state = astro(time);
      const model = result.constituents.reduce((height, { name, amplitude, phase }) => {
        const c = constituents[name];
        const { f, u } = c.correction(state);
        return height + amplitude * f * Math.cos(((c.value(state) + u - phase) * Math.PI) / 180);
      }, result.offset);
      return sum + (model - value) ** 2;
    }, 0) / data.length,
  );

describe("fit", () => {
  test.each(input.cases)("matches the shared SVD oracle for $days days", (entry) => {
    const result = fit(
      entry.samples.map(({ t, v }) => ({ time: new Date(t), value: v })),
      input.basis,
    );
    const expected = parity.cases.find(({ days }) => days === entry.days)!.expected;
    expect(Math.abs(result.offset - expected.offset)).toBeLessThan(1e-7);
    expect(Math.abs(result.rms - expected.rms)).toBeLessThan(1e-7);
    expect(result.constituents).toHaveLength(expected.constituents.length);
    result.constituents.forEach((actual, i) => {
      expect(actual.name).toBe(expected.constituents[i].name);
      expect(Math.abs(actual.amplitude - expected.constituents[i].amplitude)).toBeLessThan(1e-6);
      expect(angleDiff(actual.phase, expected.constituents[i].phase)).toBeLessThan(1e-3);
    });
    expect(result.unseparable).toEqual(entry.expected.unseparable);
  });

  test("recovers unrounded coefficients with gaps and repeated timestamps", () => {
    const truth = [
      { name: "M2", amplitude: 1.23456789, phase: 359.999 },
      { name: "O1", amplitude: 0.3456789, phase: 0.001 },
    ];
    const signal: HarmonicSample[] = Array.from({ length: 800 }, (_, i) => {
      const time = new Date(Date.UTC(2010, 0, 1) + Math.floor(i / 2) * 37 * 3600000);
      const state = astro(time);
      const value = truth.reduce((sum, { name, amplitude, phase }) => {
        const c = constituents[name];
        const { f, u } = c.correction(state);
        return sum + amplitude * f * Math.cos(((c.value(state) + u - phase) * Math.PI) / 180);
      }, -2.3456789);
      return { time, value };
    });
    const result = fit(
      signal,
      truth.map(({ name }) => name),
    );
    expect(result.offset).toBeCloseTo(-2.3456789, 10);
    expect(result.rms).toBeLessThan(1e-10);
    expect(result.unseparable).toEqual([]);
    result.constituents.forEach((c, i) => {
      expect(c.amplitude).toBeCloseTo(truth[i].amplitude, 10);
      expect(angleDiff(c.phase, truth[i].phase)).toBeLessThan(1e-8);
    });
  });

  // Hourly over 2023 and 2024, from M2, K1 and M1 with the given terms at each time.
  const synthetic = (terms: (time: Date, name: string) => { v: number; f: number; u: number }) =>
    Array.from({ length: 2 * 8760 }, (_, i) => {
      const time = new Date(Date.UTC(2023, 0, 1) + i * 3600000);
      const value = truthNodal.reduce((sum, { name, amplitude, phase }) => {
        const { v, f, u } = terms(time, name);
        return sum + amplitude * f * Math.cos(((v + u - phase) * Math.PI) / 180);
      }, 0.5);
      return { time, value };
    });
  const truthNodal = [
    { name: "M2", amplitude: 1.2, phase: 100 },
    { name: "K1", amplitude: 0.4, phase: 200 },
    { name: "M1", amplitude: 0.02, phase: 300 },
  ];
  const recovers = (result: HarmonicFit) => {
    expect(result.rms).toBeLessThan(1e-9);
    result.constituents.forEach((c, i) => {
      expect(c.amplitude).toBeCloseTo(truthNodal[i].amplitude, 9);
      expect(angleDiff(c.phase, truthNodal[i].phase)).toBeLessThan(1e-6);
    });
  };
  const names = truthNodal.map(({ name }) => name);

  test.each([
    ["schureman", schureman, {}],
    ["foreman", foreman(59.9), { latitude: 59.9 }],
  ] as const)(
    "fits with %s corrections",
    (nodeCorrections, fundamentals, options) => {
      const data = synthetic((time, name) => {
        const state = astro(time);
        return {
          ...constituents[name].correction(state, fundamentals),
          v: constituents[name].value(state),
        };
      });
      recovers(fit(data, names, { nodeCorrections, ...options }));
      // IHO's corrections leave a residual, so the option took effect.
      expect(fit(data, names).rms).toBeGreaterThan(1e-4);
    },
    15_000,
  );

  // The argument at January 1 advanced at the constituent's speed, and f and u at July 2.
  const yearlyTerms = (fundamentals: Fundamentals) => (time: Date, name: string) => {
    const year = time.getUTCFullYear();
    const january = new Date(new Date(0).setUTCFullYear(year, 0, 1));
    const start = astro(january);
    const c = constituents[name];
    const hours = (time.getTime() - january.getTime()) / 3600000;
    return {
      ...c.correction(astro(new Date(new Date(0).setUTCFullYear(year, 6, 2))), fundamentals, start),
      v: c.value(start) + c.speed * hours,
    };
  };

  test.each([
    ["schureman", schureman, {}],
    ["foreman", foreman(59.9), { latitude: 59.9 }],
  ] as const)(
    "fits a year at a time with %s corrections",
    (nodeCorrections, fundamentals, options) => {
      const data = synthetic(yearlyTerms(fundamentals));
      recovers(fit(data, names, { nodeCorrections, nodal: "yearly", ...options }));
      expect(fit(data, names, { nodeCorrections, ...options }).rms).toBeGreaterThan(1e-4);
    },
    15_000,
  );

  test("fits years 0 to 99 a year at a time in their own century", () => {
    // Three-hourly in years 23 and 24, which keeps the test fast under coverage.
    const terms = yearlyTerms(schureman);
    const data = Array.from({ length: (2 * 8760) / 3 }, (_, i) => {
      const time = new Date(new Date(Date.UTC(2023, 0, 1) + i * 3 * 3600000).setUTCFullYear(0));
      time.setUTCFullYear(23 + Math.floor(i / (8760 / 3)), 0, 1);
      time.setUTCHours((i % (8760 / 3)) * 3);
      const value = truthNodal.reduce((sum, { name, amplitude, phase }) => {
        const { v, f, u } = terms(time, name);
        return sum + amplitude * f * Math.cos(((v + u - phase) * Math.PI) / 180);
      }, 0.5);
      return { time, value };
    });
    expect(data[0].time.getUTCFullYear()).toBe(23);
    recovers(fit(data, names, { nodeCorrections: "schureman", nodal: "yearly" }));
  });

  test.each(["Sa", "SA", "S1", "OQ2"])(
    "refuses %s with Foreman's set, whose line it isn't",
    (name) => {
      const data = synthetic(yearlyTerms(schureman)).slice(0, 2000);
      expect(() => fit(data, [name, "M2"], { nodeCorrections: "foreman", latitude: 60 })).toThrow(
        "notForemanLine",
      );
      expect(() => fit(data, [name, "M2"])).not.toThrow();
    },
  );

  test("fits a caller's own definition under a name Foreman's set refuses", () => {
    const data = synthetic(yearlyTerms(schureman)).slice(0, 2000);
    const definitions = [
      {
        name: "S1",
        speed: 15,
        coefficients: [1, 1, -1, 0, 0, 0, 1] as [
          number,
          number,
          number,
          number,
          number,
          number,
          number,
        ],
      },
    ];
    expect(() =>
      fit(data, ["S1", "M2"], { definitions, nodeCorrections: "foreman", latitude: 60 }),
    ).not.toThrow();
  });

  test("reproduces NOAA's yearly M1, whose argument leaves p out", () => {
    // Schureman's second form: V = T − s + h − 90° at January 1, advanced at the catalog's
    // speed, and u = ξ − ν + Q at July 2 (Parker 2007; Schureman eq. 202).
    const data = synthetic((time, name) => {
      const year = time.getUTCFullYear();
      const start = astro(new Date(Date.UTC(year, 0, 1)));
      const middle = astro(new Date(Date.UTC(year, 6, 2)));
      const c = constituents[name];
      const hours = (time.getTime() - Date.UTC(year, 0, 1)) / 3600000;
      const v = c.value(start) + c.speed * hours;
      if (name !== "M1") return { ...c.correction(middle, schureman), v };
      return { ...schureman.M1(middle, 0), v: v - start.p.value };
    });
    recovers(fit(data, names, { nodeCorrections: "schureman", nodal: "yearly" }));
  });

  test("rejects Foreman's corrections without a latitude, and an unknown set or nodal mode", () => {
    expect(() => fit(samples, ["M2"], { nodeCorrections: "foreman" })).toThrow("invalidLatitude");
    expect(() =>
      fit(samples, ["M2"], { nodeCorrections: "foreman", latitude: null as unknown as number }),
    ).toThrow("invalidLatitude");
    expect(() =>
      fit(samples, ["M2"], { nodeCorrections: "foreman", latitude: "60" as unknown as number }),
    ).toThrow("invalidLatitude");
    expect(() => fit(samples, ["M2"], { latitude: 60 })).toThrow("invalidLatitude");
    for (const name of ["constructor", "", "IHO"])
      expect(() => fit(samples, ["M2"], { nodeCorrections: name as "iho" })).toThrow(RangeError);
    expect(() =>
      fit(samples, ["M2"], { nodeCorrections: "foreman", latitude: Number.NaN }),
    ).toThrow("invalidLatitude");
    expect(() => fit(samples, ["M2"], { nodal: "daily" as "exact" })).toThrow("invalidNodal");
  });

  test("fits an offset without harmonics", () => {
    const result = fit(
      [
        { time: new Date(0), value: 1 },
        { time: new Date(1000), value: 3 },
      ],
      [],
    );
    expect(result.offset).toBeCloseTo(2, 12);
    expect(result.rms).toBeCloseTo(1, 12);
    expect(result.constituents).toEqual([]);
  });

  test("preserves residuals across batches with initially singular timestamps", () => {
    const data = Array.from({ length: 1200 }, (_, i) => ({
      time: new Date(i < 600 ? 0 : i * 3600000),
      value: i % 2 ? 1 : 3,
    }));
    const result = fit(data, []);
    expect(result.offset).toBeCloseTo(2, 12);
    expect(result.rms).toBeCloseTo(1, 12);
    const m2 = fit(data, ["M2"]);
    expect(m2.rms).toBeCloseTo(residualRms(data, m2), 12);
    expect(m2.rms).toBeLessThanOrEqual(result.rms);
  });

  test("fits a record that exactly fills a batch", () => {
    const data = Array.from({ length: 512 }, (_, i) => ({
      time: new Date(i * 3600000),
      value: i % 2 ? 1 : 3,
    }));
    const result = fit(data, []);
    expect(result.offset).toBeCloseTo(2, 12);
    expect(result.rms).toBeCloseTo(1, 12);
  });

  test("preserves repeated samples across batch boundaries", () => {
    const original = fit(samples, input.basis);
    const repeated = fit(
      samples.flatMap((s) => [s, s]),
      input.basis,
    );
    expect(repeated.offset).toBeCloseTo(original.offset, 10);
    expect(repeated.rms).toBeCloseTo(original.rms, 10);
    repeated.constituents.forEach((c, i) => {
      expect(c.amplitude).toBeCloseTo(original.constituents[i].amplitude, 9);
      expect(angleDiff(c.phase, original.constituents[i].phase)).toBeLessThan(1e-6);
    });
  });

  test("evaluates the astronomy once per sample", () => {
    astronomy.calls = 0;
    fit(samples, input.basis);
    expect(astronomy.calls).toBe(samples.length);
  });

  test("evaluates the astronomy twice a year in yearly mode", () => {
    const years = new Set(samples.map((s) => s.time.getUTCFullYear()));
    astronomy.calls = 0;
    fit(samples, input.basis, { nodal: "yearly" });
    expect(astronomy.calls).toBe(2 * years.size);
  });

  describe("on records large enough for the normal equations", () => {
    // Two years hourly of 20 constituents with noise: enough rows and columns that the
    // fit solves the normal equations rather than the QR.
    const basis = ["M2", "S2", "N2", "K2", "K1", "O1", "P1", "Q1", "M4", "MS4"];
    const names = [...basis, "2N2", "mu2", "nu2", "L2", "T2", "J1", "OO1", "M3", "MN4", "M6"];
    const record = (() => {
      let seed = 7;
      const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2;
      return Array.from({ length: 2 * 8760 }, (_, i) => {
        const time = new Date(Date.UTC(2015, 0, 1) + i * 3600000);
        const state = astro(time);
        const value = basis.reduce((sum, name, j) => {
          const c = constituents[name];
          const { f, u } = c.correction(state);
          return (
            sum + (1 / (j + 1)) * f * Math.cos(((c.value(state) + u - 37 * j) * Math.PI) / 180)
          );
        }, 1.5 + noise());
        return { time, value };
      });
    })();
    const close = (a: HarmonicFit, b: HarmonicFit) => {
      expect(a.constituents.map((c) => c.name)).toEqual(b.constituents.map((c) => c.name));
      expect(Math.abs(a.offset - b.offset)).toBeLessThan(1e-12);
      expect(Math.abs(a.rms - b.rms)).toBeLessThan(1e-12);
      a.constituents.forEach((c, i) => {
        const d = b.constituents[i];
        expect(Math.abs(c.amplitude - d.amplitude)).toBeLessThan(1e-12);
        expect(angleDiff(c.phase, d.phase)).toBeLessThan(1e-9);
        if (c.snr !== undefined) expect(Math.abs(c.snr / d.snr! - 1)).toBeLessThan(1e-9);
        if (c.amplitudeInterval !== undefined)
          expect(Math.abs(c.amplitudeInterval - d.amplitudeInterval!)).toBeLessThan(1e-12);
      });
    };
    const withLimits = <T>(limits: Partial<typeof fitLimits>, run: () => T): T => {
      const saved = { ...fitLimits };
      Object.assign(fitLimits, limits);
      try {
        return run();
      } finally {
        Object.assign(fitLimits, saved);
      }
    };

    test.each([
      ["plain", {}],
      ["robust, with intervals", { robust: true, confidence: true }],
    ] as const)(
      "fit as the QR does: %s",
      (_, options) => {
        const qr = withLimits({ normalLeastWork: Infinity }, () => fit(record, names, options));
        close(fit(record, names, options), qr);
      },
      60_000,
    );

    test("leave a column of rounding noise to the QR, which finds it dependent", () => {
      // Six-hourly values at 00, 06, 12 and 18 UTC: S2's argument is a multiple of 180° at
      // each, so its sine column is rounding noise, and its variance isn't inflated.
      const sixHourly = Array.from({ length: 365 * 4 }, (_, i) => {
        const time = new Date(Date.UTC(2015, 0, 1) + i * 6 * 3600000);
        return { time, value: record[i].value };
      });
      // With the shorter record, only the full basis should reach the normal equations.
      const normalLeastWork = sixHourly.length * (1 + 2 * names.length) ** 2;
      withLimits({ normalLeastWork }, () => {
        expect(() => fit(sixHourly, names)).toThrow("rankDeficient");
      });
      const qr = withLimits({ normalLeastWork: Infinity }, () =>
        fit(sixHourly, names, { dropDependent: true }),
      );
      expect(qr.dropped).toEqual(["S2"]);
      const fallback = withLimits({ normalLeastWork }, () =>
        fit(sixHourly, names, { dropDependent: true }),
      );
      expect(fallback).toEqual(qr);
    });

    test("leave a column the record can't tell from another to the QR", () => {
      // M2 again under another name: a column equal to M2's, which the QR drops.
      const definitions = [
        {
          name: "M2_AGAIN",
          speed: constituents.M2.speed,
          coefficients: constituents.M2.coefficients,
          members: [["M2", 1]] as [string, number][],
        },
      ];
      const result = fit(record, [...names, "M2_AGAIN"], { definitions, dropDependent: true });
      expect(result.dropped).toEqual(["M2_AGAIN"]);
      close(result, fit(record, names));
      expect(() => fit(record, [...names, "M2_AGAIN"], { definitions })).toThrow("rankDeficient");
    }, 60_000);

    test("solve them, not the QR", () => {
      const qr = withLimits({ normalLeastWork: Infinity }, () => fit(record, names));
      // Rounding differs between the two, so equal results would mean one path ran twice.
      expect(fit(record, names)).not.toEqual(qr);
    });

    // Robust at 1e150, which reaches a later pass that skips the normal equations; plain at
    // 1e-170, where the QR's robust loop squares its residual norm to zero and stops early.
    test.each([
      [1e150, { robust: true }],
      [1e-170, {}],
    ] as const)(
      "leave values whose squares the normal equations can't hold to the QR: %s",
      (scale, options) => {
        const reference = fit(record, names, options);
        const scaled = fit(
          record.map(({ time, value }) => ({ time, value: value * scale })),
          names,
          options,
        );
        expect(scaled.rms).toBeGreaterThan(0);
        expect(Math.abs(scaled.offset / scale / reference.offset - 1)).toBeLessThan(1e-9);
        expect(Math.abs(scaled.rms / scale / reference.rms - 1)).toBeLessThan(1e-9);
        scaled.constituents.forEach((c, i) => {
          const d = reference.constituents[i];
          expect(Math.abs(c.amplitude / scale / d.amplitude - 1)).toBeLessThan(1e-9);
          expect(angleDiff(c.phase, d.phase)).toBeLessThan(1e-7);
        });
      },
      60_000,
    );

    test("leave out samples weighted zero", () => {
      const weights = record.map((_, i) => (i % 7 ? 1 : 0));
      close(
        fit(record, names, { weights }),
        fit(
          record.filter((_, i) => weights[i]),
          names,
        ),
      );
    });

    test("fit exact data by the QR, as exactly", () => {
      const exact = fit(record, names);
      const fitted = record.map(({ time }) => {
        const state = astro(time);
        return {
          time,
          value: exact.constituents.reduce((sum, { name, amplitude, phase }) => {
            const c = constituents[name];
            const { f, u } = c.correction(state);
            return sum + amplitude * f * Math.cos(((c.value(state) + u - phase) * Math.PI) / 180);
          }, exact.offset),
        };
      });
      expect(fit(fitted, names).rms).toBeLessThan(1e-12);
    });

    test("compute the rows past the cache as the cached ones", () => {
      const options = { robust: true, confidence: true };
      const cached = fit(record, names, options);
      // Room for a hundred rows: the rest are computed again on each pass.
      const rowCacheBytes = 100 * 8 * (1 + 2 * names.length);
      expect(fit(record, names, { ...options, rowCacheBytes })).toEqual(cached);
      expect(fit(record, names, { ...options, rowCacheBytes: 0 })).toEqual(cached);
    }, 60_000);

    test("free the rows when the fit returns, and when it throws", () => {
      const buffers: Float64Array[] = [];
      const allocate = (length: number) => {
        const rows = new Float64Array(length);
        buffers.push(rows);
        return rows;
      };
      withLimits({ allocate }, () => fit(record, names, { robust: true }));
      expect(buffers.length).toBeGreaterThan(0);
      expect(buffers.every((rows) => rows.buffer.byteLength === 0)).toBe(true);
      buffers.length = 0;
      const definitions = [
        {
          name: "M2_AGAIN",
          speed: constituents.M2.speed,
          coefficients: constituents.M2.coefficients,
          members: [["M2", 1]] as [string, number][],
        },
      ];
      expect(() =>
        withLimits({ allocate }, () =>
          fit(record, [...names, "M2_AGAIN"], { definitions, robust: true }),
        ),
      ).toThrow("rankDeficient");
      expect(buffers.length).toBeGreaterThan(0);
      expect(buffers.every((rows) => rows.buffer.byteLength === 0)).toBe(true);
    }, 60_000);

    test("keep no rows where the runtime won't give the memory", () => {
      const options = { robust: true, confidence: true };
      const cached = fit(record, names, options);
      const refused = () => {
        throw new RangeError("Array buffer allocation failed");
      };
      expect(withLimits({ allocate: refused }, () => fit(record, names, options))).toEqual(cached);
      const broken = () => {
        throw new TypeError("not memory");
      };
      expect(() => withLimits({ allocate: broken }, () => fit(record, names, options))).toThrow(
        "not memory",
      );
    }, 60_000);

    test.each([-1, NaN, null, "100", true])("reject a row cache of %s bytes", (rowCacheBytes) => {
      expect(() => fit(record, names, { rowCacheBytes: rowCacheBytes as number })).toThrow(
        "invalidRowCacheBytes",
      );
    });

    test("fit a constant record as the QR does, not with the normal equations' rounding", () => {
      const flat = record.map(({ time }) => ({ time, value: 1 }));
      const qr = withLimits({ normalLeastWork: Infinity }, () =>
        fit(flat, names, { confidence: true }),
      );
      expect(fit(flat, names, { confidence: true })).toEqual(qr);
    });

    test.each([
      ["plain", {}],
      ["robust, with intervals", { robust: true, confidence: true }],
    ] as const)(
      "compute each sample's astronomy once: %s",
      (_, options) => {
        astronomy.calls = 0;
        fit(record, names, options);
        expect(astronomy.calls).toBe(record.length);
      },
      60_000,
    );

    test("compute astronomy only for the samples weighted above zero", () => {
      const weights = record.map((_, i) => (i % 73 ? 0 : 1));
      astronomy.calls = 0;
      fit(record, names, { weights });
      expect(astronomy.calls).toBe(weights.filter((w) => w > 0).length);
    });

    test("fit 150 lines over a year as the QR does, within fitVersion's tolerances", () => {
      // Every catalog line below the Nyquist frequency that a year separates from the rest.
      const step = 360 / 8760;
      const wide: string[] = [];
      for (const c of [...new Set(Object.values(constituents))].sort((a, b) => a.speed - b.speed))
        if (
          wide.length < 150 &&
          c.speed >= step &&
          c.speed < 180 &&
          wide.every((name) => Math.abs(constituents[name].speed - c.speed) >= step)
        )
          wide.push(c.name);
      const year = record.slice(0, 8760);
      const options = { confidence: true };
      const qr = withLimits({ normalLeastWork: Infinity }, () => fit(year, wide, options));
      const solvers = new Set<string>();
      const normal = withLimits({ solved: (solver) => solvers.add(solver) }, () =>
        fit(year, wide, options),
      );
      expect([...solvers]).toEqual(["normal"]);
      expect(normal.constituents.map((c) => c.name)).toEqual(qr.constituents.map((c) => c.name));
      normal.constituents.forEach((c, i) => {
        const d = qr.constituents[i];
        expect(Math.abs(c.amplitude - d.amplitude)).toBeLessThan(1e-9);
        expect(angleDiff(c.phase, d.phase)).toBeLessThan(1e-6);
        expect(Math.abs(c.snr! / d.snr! - 1)).toBeLessThan(1e-6);
      });
    }, 120_000);

    test("solve as an independent SVD does", () => {
      // ml-matrix's SVD of the same columns, as fixtures/generate/gen-fit.mjs builds them.
      const part = record.slice(0, 10_000);
      const rows = part.map(({ time }) => {
        const state = astro(time);
        return [
          1,
          ...names.flatMap((name) => {
            const c = constituents[name];
            const { f, u } = c.correction(state);
            const angle = ((c.value(state) + u) * Math.PI) / 180;
            return [f * Math.cos(angle), f * Math.sin(angle)];
          }),
        ];
      });
      const beta = new SingularValueDecomposition(new Matrix(rows))
        .solve(Matrix.columnVector(part.map(({ value }) => value)))
        .getColumn(0);
      const solvers = new Set<string>();
      const result = withLimits({ solved: (solver) => solvers.add(solver) }, () =>
        fit(part, names),
      );
      expect([...solvers]).toEqual(["normal"]);
      expect(Math.abs(result.offset - beta[0])).toBeLessThan(1e-11);
      result.constituents.forEach((c, j) => {
        expect(Math.abs(c.amplitude - Math.hypot(beta[1 + 2 * j], beta[2 + 2 * j]))).toBeLessThan(
          1e-11,
        );
        const phase = (Math.atan2(beta[2 + 2 * j], beta[1 + 2 * j]) * 180) / Math.PI;
        expect(angleDiff(c.phase, (phase + 360) % 360)).toBeLessThan(1e-8);
      });
    }, 60_000);
  });

  test("fits values near the largest finite number", () => {
    const result = fit(
      [
        { time: new Date(0), value: 5e307 },
        { time: new Date(1000), value: 5e307 },
      ],
      [],
    );
    expect(result.offset / 5e307).toBeCloseTo(1, 12);
    const spread = fit(
      [
        { time: new Date(0), value: 4e307 },
        { time: new Date(1000), value: 6e307 },
      ],
      [],
    );
    expect(spread.rms / 1e307).toBeCloseTo(1, 12);
  });

  test("keeps a maximum finite constant without explicit weights", () => {
    const result = fit(
      samples.map((s) => ({ ...s, value: Number.MAX_VALUE })),
      [],
    );
    expect(result.offset / Number.MAX_VALUE).toBeCloseTo(1, 12);
    expect(result.rms / Number.MAX_VALUE).toBeLessThan(1e-14);
  });

  test.each(invalid)("rejects shared invalid input %#", ({ samples, names, error }) => {
    expect(() =>
      fit(
        samples.map(({ t, v }) => ({ time: new Date(t), value: v })),
        names,
      ),
    ).toThrow(error);
  });

  test.each([NaN, Infinity, -Infinity])("rejects non-finite data %s", (value) => {
    expect(() => fit([{ ...samples[0], value }, ...samples.slice(1)], [])).toThrow(
      "invalidSamples",
    );
    expect(() => fit([{ time: new Date(value), value: 0 }, ...samples.slice(1)], [])).toThrow(
      "invalidSamples",
    );
  });
});
