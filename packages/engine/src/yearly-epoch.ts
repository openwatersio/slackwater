import { astro } from "./tidal-astronomy.js";

const utcDate = (year: number, month: number, day: number) =>
  new Date(new Date(0).setUTCFullYear(year, month, day));

export function yearlyEpoch(year: number) {
  const january = utcDate(year, 0, 1);
  return {
    startMs: january.getTime(),
    endMs: utcDate(year + 1, 0, 1).getTime(),
    start: astro(january),
    middle: astro(utcDate(year, 6, 2)),
  };
}
