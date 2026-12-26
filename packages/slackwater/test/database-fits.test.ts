import { describe, expect, test } from "vitest";
import { loadStations } from "@slackwater/database";
import { findStation } from "../src/index.js";

const db = await loadStations();

// DMI's own hourly predictions for Upernavik, Greenland, from 2027-03-10T00:00Z, in centimetres
// above mean sea level. Source: Danish Meteorological Institute, oceanObs tidewater API (CC BY 4.0),
// https://opendataapi.dmi.dk/v2/oceanObs/collections/tidewater/items?stationId=2991710
// prettier-ignore
const UPERNAVIK = [-33.5, -4.3, 22.9, 41.1, 46.3, 38.0, 18.8, -5.8, -28.4, -42.4, -44.0, -32.6, -10.5, 17.3, 43.4, 60.6, 64.2, 52.9, 28.5, -4.0, -36.8, -61.7, -72.7, -67.8, -48.4, -18.9, 13.0, 39.2, 53.5, 53.7, 40.6, 18.2, -7.2, -28.1, -38.7, -36.5, -22.3, 0.4, 25.9, 46.6, 56.2, 51.7, 33.5, 5.1, -27.5, -56.2, -73.8, -76.0];

describe("stations fitted in the database", () => {
  test("Upernavik follows DMI's own predictions to about a centimetre", async () => {
    const station = await findStation("dmi/2991710");
    const start = Date.UTC(2027, 2, 10);
    const { timeline } = station.getTimelinePrediction({
      start: new Date(start),
      end: new Date(start + (UPERNAVIK.length - 1) * 3600000),
      timeFidelity: 3600,
      datum: "MSL",
      units: "meters",
    });
    expect(timeline).toHaveLength(UPERNAVIK.length);
    const errors = timeline.map((point, i) => point.level - UPERNAVIK[i]! / 100);
    const rms = Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length);
    expect(rms).toBeLessThan(0.01);
  });

  test("lists Vaasa Vaskiluoto and no longer lists CRMS0033", () => {
    const accepted = new Set(db.accepted.map((s) => s.id));
    expect(accepted.has("ticon/vaasa_vaskiluoto-134223-fin-fmi")).toBe(true);
    expect(accepted.has("ticon/crms0033-crms0033-usa-crms")).toBe(false);
  });
});
