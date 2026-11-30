import {
  degreesToRadians,
  radiansToDegrees,
  tidalAstronomy,
  type TidalAstronomy,
} from "@openwaters/almanac";

export interface AstroValue {
  value: number;
  speed: number;
}

export interface AstroData extends Record<keyof TidalAstronomy, AstroValue> {}

// The engine's existing TypeScript declaration types every speed as a number.
export const astro = tidalAstronomy as unknown as (time: Date) => AstroData;

export const d2r = degreesToRadians(1);
export const r2d = radiansToDegrees(1);
