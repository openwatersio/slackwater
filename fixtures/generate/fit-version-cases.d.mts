/** Tolerances a result keeps from the fixture's while `fitVersion` stays the same. */
export const tolerances: { amplitude: number; phase: number; snr: number };

/** Each case's name and what the engine returns for it now. */
export function fitVersionCases(engine: typeof import("../../packages/engine/src/index.js")): {
  name: string;
  result: unknown;
}[];

/** Where `actual` differs from `expected` past the tolerances, one line each; empty where it doesn't. */
export function fitVersionDifferences(expected: unknown, actual: unknown): string[];
