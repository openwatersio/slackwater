import { describe, it, expect } from "vitest";
import constituents from "../../src/constituents/index.js";
import { astro } from "../../src/tidal-astronomy.js";
import { foreman, iho, schureman } from "../../src/node-corrections/index.js";

const sampleTime = new Date("2019-10-04T10:15:40.010Z");
const testAstro = astro(sampleTime);

describe("Base constituent definitions", () => {
  it.each([
    ["ALP1", 12.38276516, [1, -4, 2, 1, 0, 0, 1]],
    ["BET1", 14.41455671, [1, 0, -2, 1, 0, 0, -1]],
    ["SA_KV", 0.04106668, [0, 0, 1, 0, 0, -1, 0]],
    ["S1_KV", 15.00000196, [1, 1, -1, 0, 0, 1, -1]],
    ["OQ2_KV", 27.35098024, [2, -3, 0, 3, 0, 0, 0]],
  ] as const)("loads Kartverket constituent %s", (name, speed, coefficients) => {
    const constituent = constituents[name];
    expect(constituent.speed).toBeCloseTo(speed, 8);
    expect(constituent.coefficients).toEqual(coefficients);
    expect(constituent.correction(testAstro)).toEqual({ f: 1, u: 0 });
  });

  it("it prepared constituent SA", () => {
    expect(constituents.SA.value(testAstro)).toBeCloseTo(192.826398978, 4);
  });

  it("it prepared constituent SSA", () => {
    expect(constituents.SSA.value(testAstro)).toBeCloseTo(385.652797955, 4);
  });

  it("it prepared constituent M2", () => {
    expect(constituents.M2.value(testAstro)).toBeCloseTo(537.008790781, 4);
  });

  // Schureman's arguments for these are multiples of M2's and S2's, with no
  // extra phase: M3 = 3T − 3s + 3h, and NOAA publishes M3 against it.
  it.each([
    ["M3", "M2", 1.5],
    ["M7", "M2", 3.5],
    ["S3", "S2", 1.5],
  ] as const)("puts %s at %s's argument times %d", (name, base, factor) => {
    const turns =
      (constituents[name].value(testAstro) - factor * constituents[base].value(testAstro)) / 360;
    expect(turns - Math.round(turns)).toBeCloseTo(0, 9);
  });

  it("computes IHO nodal corrections for M2", () => {
    const correction = constituents.M2.correction(testAstro);
    expect(correction.u).toBeCloseTo(-2.085704074, 4);
    expect(correction.f).toBeCloseTo(1.00886892009, 4);
  });

  it("computes IHO nodal corrections for M3", () => {
    const correction = constituents.M3.correction(testAstro);
    expect(correction.u).toBeCloseTo(-3.128556111, 4);
    expect(correction.f).toBeCloseTo(1.01333283333, 4);
  });

  it("has correct properties for LAMBDA2 (alias of LAM2)", () => {
    expect(constituents.LAMBDA2).toBeDefined();
    expect(constituents.LAMBDA2.speed).toBeCloseTo(29.455626, 2);
  });

  it("has correct properties for RHO1 (alias of RHO)", () => {
    expect(constituents.RHO1).toBeDefined();
    const expectedSpeed = constituents.NU2.speed - constituents.K1.speed;
    expect(constituents.RHO1.speed).toBeCloseTo(expectedSpeed, 2);
  });

  it("has correct properties for EP2 (lunar elliptic semi-diurnal)", () => {
    expect(constituents.EP2).toBeDefined();
    expect(constituents.EP2.speed).toBeCloseTo(27.4238338, 7);
  });

  it("has correct properties for MA2 (lunar variational semi-diurnal, mu2)", () => {
    expect(constituents.MA2).toBeDefined();
    expect(constituents.MA2.speed).toBeCloseTo(28.943036, 6);
  });

  it("has correct properties for MB2 (lunar elliptic parameter variation)", () => {
    expect(constituents.MB2).toBeDefined();
    expect(constituents.MB2.speed).toBeCloseTo(29.025173, 6);
  });

  it("has correct properties for SGM (lunar diurnal variational, sigma1)", () => {
    expect(constituents.SGM).toBeDefined();
    expect(constituents.SGM.speed).toBeCloseTo(12.9271398);
  });

  // IHO MSqm is a long-period constituent (not the old compound M2+S2+K1)
  it("has correct properties for MSQM (long-period, alias of MSqm)", () => {
    expect(constituents.MSQM).toBeDefined();
    expect(constituents.MSQM.speed).toBeCloseTo(2.1139287, 6);
  });

  // IHO MKS2 = M2+K2-S2 (semi-diurnal)
  it("has correct properties for MKS2 (semi-diurnal M2+K2-S2)", () => {
    expect(constituents.MKS2).toBeDefined();
    expect(constituents.MKS2.speed).toBeCloseTo(29.0662415, 2);
  });

  it("has correct properties for N4 (N2 overtide)", () => {
    expect(constituents.N4).toBeDefined();
    const expectedSpeed = 2 * constituents.N2.speed;
    expect(constituents.N4.speed).toBeCloseTo(expectedSpeed, 2);
  });

  it("has correct properties for T3 (terdiurnal)", () => {
    expect(constituents.T3).toBeDefined();
    expect(constituents.T3.speed).toBeCloseTo(44.9589333, 4);
    expect(constituents.T3.coefficients).toEqual([3, 3, -4, 0, 0, 0, 0]);
  });

  it("has correct properties for R3 (terdiurnal, alias of SK3)", () => {
    expect(constituents.R3).toBeDefined();
    expect(constituents.R3).toBe(constituents.SK3);
    expect(constituents.R3.speed).toBeCloseTo(45.0410686, 4);
  });

  it("has correct properties for 3L2 (semidiurnal)", () => {
    expect(constituents["3L2"]).toBeDefined();
    expect(constituents["3L2"].speed).toBeCloseTo(29.5331208, 4);
    expect(constituents["3L2"].coefficients).toEqual([2, 1, 0, 0, 0, 0, 0]);
  });

  // TICON-4's manual lists 3N2 at MKS2's Doodson number, but its published phases fit 245.555 + 90°
  it("has correct properties for 3N2 (TICON degree-3 semidiurnal)", () => {
    expect(constituents["3N2"]).not.toBe(constituents.MKS2);
    expect(constituents["3N2"].speed).toBeCloseTo(28.4350877, 7);
    expect(constituents["3N2"].coefficients).toEqual([2, -1, 0, 0, 0, 0, 1]);
    expect(constituents["3N2"].members).toEqual([{ constituent: constituents.N2, factor: 1 }]);
  });

  it("has correct properties for S3 (solar terdiurnal)", () => {
    expect(constituents.S3).toBeDefined();
    expect(constituents.S3.speed).toBeCloseTo(45.0, 2);
  });

  // Compounds without coefficients derive V₀ from their members
  it("derives V₀ for MS4 (M2+S2) from structural members", () => {
    const expected = constituents.M2.value(testAstro) + constituents.S2.value(testAstro);
    expect(constituents.MS4.value(testAstro)).toBeCloseTo(expected, 4);
  });

  it("derives V₀ for MN4 (M2+N2) from structural members", () => {
    const expected = constituents.M2.value(testAstro) + constituents.N2.value(testAstro);
    expect(constituents.MN4.value(testAstro)).toBeCloseTo(expected, 4);
  });

  it("derives V₀ for 2MK3 (2×M2−K1) from structural members", () => {
    // Sign resolution: M(2)×2 + K(1)×1 = 5, target=3 → K flipped to −1
    const expected = 2 * constituents.M2.value(testAstro) - constituents.K1.value(testAstro);
    expect(constituents["2MK3"].value(testAstro)).toBeCloseTo(expected, 4);
  });

  it("has correct properties for 2MS6 (quarter-diurnal M2-S2 interaction)", () => {
    expect(constituents["2MS6"]).toBeDefined();
    expect(constituents["2MS6"].speed).toBeCloseTo(87.9682085, 7);
  });

  it("has correct properties for 2MK5 (fifth-diurnal M2-K1 interaction)", () => {
    expect(constituents["2MK5"]).toBeDefined();
    const expectedSpeed = 2 * constituents.M2.speed + constituents.K1.speed;
    expect(constituents["2MK5"].speed).toBeCloseTo(expectedSpeed, 2);
  });

  it("has correct properties for 2MO5 (fifth-diurnal M2-O1 interaction)", () => {
    expect(constituents["2MO5"]).toBeDefined();
    expect(constituents["2MO5"].speed).toBeCloseTo(71.911244, 6);
  });

  it("has correct properties for MP1 (solar-lunar diurnal)", () => {
    expect(constituents.MP1).toBeDefined();
    expect(constituents.MP1.speed).toBeCloseTo(14.0251729, 7);
  });

  // NOAA fits Anchorage (9455920) with these compounds, each argument the sum of its
  // members' arguments, so L2 lends +180°, K1 −90° and P1 +90°.
  it.each([
    [
      "MP1",
      [
        ["M2", 1],
        ["P1", -1],
      ],
    ],
    [
      "MLN2S2",
      [
        ["M2", 1],
        ["L2", 1],
        ["N2", 1],
        ["S2", -2],
      ],
    ],
    [
      "MKL2S2",
      [
        ["M2", 1],
        ["K2", 1],
        ["L2", 1],
        ["S2", -2],
      ],
    ],
    [
      "ML4",
      [
        ["M2", 1],
        ["L2", 1],
      ],
    ],
    [
      "MSK5",
      [
        ["M2", 1],
        ["S2", 1],
        ["K1", 1],
      ],
    ],
    [
      "3KM5",
      [
        ["K1", 1],
        ["M2", 1],
        ["K2", 1],
      ],
    ],
    [
      "2NMLS6",
      [
        ["N2", 2],
        ["M2", 1],
        ["L2", 1],
        ["S2", -1],
      ],
    ],
    [
      "2MLNS6",
      [
        ["M2", 2],
        ["L2", 1],
        ["N2", 1],
        ["S2", -1],
      ],
    ],
    [
      "3MLS6",
      [
        ["M2", 3],
        ["L2", 1],
        ["S2", -1],
      ],
    ],
    [
      "4MLS8",
      [
        ["M2", 4],
        ["L2", 1],
        ["S2", -1],
      ],
    ],
    [
      "3ML8",
      [
        ["M2", 3],
        ["L2", 1],
      ],
    ],
  ] as const)("builds NOAA's %s from its members' arguments", (name, members) => {
    const c = constituents[name];
    expect(c.members.map(({ constituent, factor }) => [constituent.name, factor])).toEqual(members);
    const sum = members.reduce((v, [m, k]) => v + k * constituents[m].value(testAstro), 0);
    const turns = (c.value(testAstro) - sum) / 360;
    expect(turns - Math.round(turns)).toBeCloseTo(0, 9);
  });

  // NOAA's RP1 is IHO's turned 180°, so its argument is psi1's, not the sum of R2−P1.
  it("gives NOAA's RP1 psi1's argument in an entry of its own", () => {
    expect(constituents.RP1).not.toBe(constituents.psi1);
    expect(constituents.RP1.coefficients).toEqual(constituents.psi1.coefficients);
    expect(constituents.RP1.correction(testAstro)).toEqual({ f: 1, u: 0 });
  });

  // Long-period compounds with explicit members from data.json
  it.each([
    {
      name: "Sta",
      members: [
        ["K2", 1],
        ["T2", -1],
      ],
    },
    {
      name: "MSm",
      members: [
        ["M2", 1],
        ["nu2", -1],
      ],
    },
    {
      name: "Mnum",
      members: [
        ["M2", 1],
        ["nu2", -1],
      ],
    },
    {
      name: "SM",
      members: [
        ["S2", 1],
        ["M2", -1],
      ],
    },
    {
      name: "KOo",
      members: [
        ["K1", 1],
        ["O1", -1],
      ],
    },
    {
      name: "MKo",
      members: [
        ["K2", 1],
        ["M2", -1],
      ],
    },
    {
      name: "SN",
      members: [
        ["S2", 1],
        ["N2", -1],
      ],
    },
    {
      name: "MStm",
      members: [
        ["Mf", 1],
        ["M2", 1],
        ["nu2", -1],
      ],
    },
    {
      name: "2SMN",
      members: [
        ["S2", 2],
        ["M2", -1],
        ["N2", -1],
      ],
    },
  ])("$name has explicit members from data.json", ({ name, members: expected }) => {
    const c = constituents[name];
    expect(c).toBeDefined();
    expect(c.members).not.toBeNull();
    expect(c.members).toHaveLength(expected.length);
    for (let i = 0; i < expected.length; i++) {
      expect(c.members![i].constituent).toBe(constituents[expected[i][0] as string]);
      expect(c.members![i].factor).toBe(expected[i][1]);
    }
  });

  it("long-period explicit member speeds match constituent speeds", () => {
    const longPeriod = ["Sta", "MSm", "Mnum", "SM", "KOo", "MKo", "SN", "MStm", "2SMN"];
    for (const name of longPeriod) {
      const c = constituents[name];
      let computedSpeed = 0;
      for (const { constituent, factor } of c.members!) {
        computedSpeed += factor * constituent.speed;
      }
      expect(Math.abs(computedSpeed - c.speed), `${name} speed`).toBeLessThan(0.0001);
    }
  });
});

describe("equilibrium arguments", () => {
  // Prediction evaluates V0 at a start and advances it at `speed`, so a V0 that moves at
  // another rate makes the phase depend on that start, and extremes, which start each
  // day from its own midnight, then disagree with a timeline started months earlier.
  it("advance at every constituent's listed speed", () => {
    const start = Date.UTC(2026, 0, 1);
    const V0 = astro(new Date(start));
    const drifting: string[] = [];
    for (const c of new Set(Object.values(constituents))) {
      for (const hours of [1, 240, 24 * 365]) {
        const moved = c.value(astro(new Date(start + hours * 3_600_000))) - c.value(V0);
        const behind = ((((moved - c.speed * hours) % 360) + 540) % 360) - 180;
        if (Math.abs(behind / hours) > 1e-5) drifting.push(`${c.name} after ${hours} h`);
      }
    }
    expect(drifting).toEqual([]);
  });
});

describe("Compound members", () => {
  // Members whose speeds don't add up because the Annex B decomposition is wrong (#361).
  const defects = ["M(SK)2", "M(KS)2", "2NKMS5", "NSK5", "4MSN8", "5MSN10", "4M2SN10", "3N2MS12"];
  // Members only lend these a nodal correction, so their speeds don't add up.
  // N2 takes M2's, OO1 takes KQ1's, and the MA and MB variants take M2's, as IHO's list says.
  const borrowed = [
    "MSf",
    "MSo",
    "Mfm",
    "2SM",
    "MSqm",
    "Mqm",
    "2Q1",
    "nuJ1",
    "sigma1",
    "Q1",
    "rho1",
    "tau1",
    "chi1",
    "phi1",
    "theta1",
    "OO1",
    "eps2",
    "2N2",
    "mu2",
    "3N2",
    "N2",
    "nu2",
    "lambda2",
    "3L2",
    "T3",
    "MA4",
    "MB5",
    "MA6",
    "MA8",
    "MA9",
    "MA12",
  ];

  it("reproduce each compound's speed, except where they only lend a correction", () => {
    const mismatched = [...new Set(Object.values(constituents))]
      .filter(({ members, speed }) => {
        if (!members.length) return false;
        const sum = members.reduce(
          (t, { constituent, factor }) => t + factor * constituent.speed,
          0,
        );
        return Math.abs(sum - speed) > 1e-3;
      })
      .map(({ name }) => name);
    expect(mismatched.sort()).toEqual([...borrowed, ...defects].sort());
  });

  it("leave only these constituents without a nodal correction", () => {
    // IHO's list gives these unity (codes z and f).
    const unity = [
      "Zo",
      "SA_KV",
      "Sa",
      "Ssa",
      "ALP1",
      "BET1",
      "pi1",
      "P1",
      "S1",
      "S1_KV",
      "psi1",
      "OQ2_KV",
      "T2",
      "S2",
      "R2",
      "NA2",
      "NB2",
      "NA2*",
      "MA2",
      "MB2",
      "MA2*",
    ];
    // IHO's list decomposes these from their names (code x), which Annex B parsing couldn't do (#361).
    const undecomposed = [
      "Snu2",
      "MS1",
      "3MS2",
      "MPS2",
      "MSP2",
      "3(SM)N2",
      "2MS3",
      "MS3",
      "4MS4",
      "3MS5",
      "2MS5",
      "(SK)K5",
      "2MNO6",
      "4ML12",
      "5MSN12",
    ];
    const uncorrected = [...new Set(Object.values(constituents))]
      .filter((c) => !c.members.length && !Object.hasOwn(iho, c.name))
      .map(({ name }) => name);
    expect(uncorrected.sort()).toEqual([...unity, ...undecomposed].sort());
  });
});

describe("Corrections shared through a memo", () => {
  it.each([
    ["iho", iho],
    ["schureman", schureman],
    ["foreman", foreman(48)],
  ] as const)("equal those computed alone, with %s's formulas", (_, fundamentals) => {
    const memo = new Map();
    for (const c of new Set(Object.values(constituents)))
      expect(c.correction(testAstro, fundamentals, undefined, memo)).toEqual(
        c.correction(testAstro, fundamentals),
      );
    expect(memo.size).toBe(new Set(Object.values(constituents)).size);
  });
});
