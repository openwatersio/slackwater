/** Tolerances a result keeps from the fixture's while `fitVersion` stays the same. */
export const tolerances: { amplitude: number; phase: number; snr: number };

/** A case: its name, the solvers it expects to answer its solves, and what it returns, computed by `run`. */
export interface FitVersionCase {
  name: string;
  solvers: ("normal" | "qr")[];
  run: () => unknown;
}

/** Each case of the fixture. */
export function fitVersionCases(
  engine: typeof import("../../packages/engine/src/index.js"),
): FitVersionCase[];

/**
 * Where `actual`'s cases differ from `expected`'s past the tolerances, matched by name; the
 * cases and entries `expected` lacks; and the cases `actual` lacks.
 */
export function fitVersionDifferences(
  expected: readonly { name: string; result: unknown }[],
  actual: readonly { name: string; result: unknown }[],
): { differences: string[]; added: string[]; removed: string[] };

/** `recorded` with the keys `current` adds beside it, through objects and same-length arrays. */
export function mergeRecorded<T>(recorded: T, current: unknown): T;
