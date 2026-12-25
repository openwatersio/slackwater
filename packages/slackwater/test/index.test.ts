import {
  getExtremesPrediction,
  nearestStation,
  findStation,
  StationWithdrawnError,
  hasTideModel,
  getTimelinePrediction,
  getWaterLevelAtTime,
  stationsNear,
  readCurrent,
  readTide,
  slackRuns,
  tideRates,
  peakRank,
  compass16,
} from "../src/index.js";
import { describe, test, expect } from "vitest";
import { loadStations } from "@slackwater/database";

const { accepted: dbStations } = await loadStations();

describe("getExtremesPrediction", () => {
  const options = {
    lat: 26.772,
    lon: -80.05,
    start: new Date("2025-12-18T00:00:00-05:00"),
    end: new Date("2025-12-19T00:00:00-05:00"),
    datum: "MLLW",
  };

  test("gets extremes from nearest station", async () => {
    const prediction = await getExtremesPrediction(options);

    expect(prediction.station.id).toEqual("noaa/8722588");
    expect(prediction.datum).toBe("MLLW");

    const { extremes } = prediction;
    expect(extremes.length).toBe(4);
    expect(extremes[0].time).toEqual(new Date("2025-12-18T05:29:32.278Z"));
    expect(extremes[0].level).toBeCloseTo(0.02, 2);
    expect(extremes[0].high).toBe(false);
    expect(extremes[0].low).toBe(true);
    expect(extremes[0].label).toBe("Low");
    expect(prediction.units).toBe("meters");
  });

  test("with units=feet", async () => {
    const prediction = await getExtremesPrediction({ ...options, units: "feet" });
    expect(prediction.units).toBe("feet");
    expect(prediction.extremes[0].level).toBeCloseTo(0.08, 2);
    expect(prediction.extremes[1].level).toBeCloseTo(3.01, 2);
  });
});

describe("getTimelinePrediction", () => {
  test("gets timeline from nearest station", async () => {
    const prediction = await getTimelinePrediction({
      lat: 26.772,
      lon: -80.05,
      start: new Date("2025-12-19T00:00:00-05:00"),
      end: new Date("2025-12-19T01:00:00-05:00"),
    });

    expect(prediction.station.id).toEqual("noaa/8722588");
    expect(prediction.datum).toBe("MLLW");
    expect(prediction.units).toBe("meters");
    expect(prediction.timeline.length).toBe(7); // Every 10 minutes for 1 hour = 7 points
  });

  test("with units=feet", async () => {
    const prediction = await getTimelinePrediction({
      lat: 26.772,
      lon: -80.05,
      start: new Date("2025-12-19T00:00:00-05:00"),
      end: new Date("2025-12-19T01:00:00-05:00"),
      units: "feet",
    });
    expect(prediction.units).toBe("feet");
    expect(prediction.timeline[0].level).toBeCloseTo(0.25, 2);
  });
});

describe("getWaterLevelAtTime", () => {
  test("gets water level at specific time from nearest station", async () => {
    const prediction = await getWaterLevelAtTime({
      lat: 26.772,
      lon: -80.05,
      time: new Date("2025-12-19T00:30:00-05:00"),
      datum: "MSL",
    });

    expect(prediction.station.id).toEqual("noaa/8722588");
    expect(prediction.datum).toBe("MSL");
    expect(prediction.time).toEqual(new Date("2025-12-19T05:30:00.000Z"));
    expect(typeof prediction.level).toBe("number");
  });

  test("with units=feet", async () => {
    const prediction = await getWaterLevelAtTime({
      lat: 26.772,
      lon: -80.05,
      time: new Date("2025-12-19T00:30:00-05:00"),
      datum: "MSL",
      units: "feet",
    });
    expect(prediction.units).toBe("feet");
    expect(prediction.level).toBeCloseTo(-1.42, 2);
  });

  test("with unknown units", async () => {
    await expect(
      getWaterLevelAtTime({
        lat: 26.772,
        lon: -80.05,
        time: new Date("2025-12-19T00:30:00-05:00"),
        // @ts-expect-error Testing unknown units
        units: "fathoms",
      }),
    ).rejects.toThrow("Unsupported units: fathoms");
  });
});

describe("for a specific station", async () => {
  const station = await nearestStation({ lat: 45.6, lon: -122.7 });

  describe("getExtremesPrediction", () => {
    test("can return extremes from station", async () => {
      const station = await nearestStation({ lat: 26.772, lon: -80.05 });

      const start = new Date("2025-12-17T00:00:00-05:00");
      const end = new Date("2025-12-18T05:00:00-05:00");

      const { extremes: predictions } = station.getExtremesPrediction({
        start,
        end,
        datum: "MLLW",
      });

      expect(predictions.length).toBe(4);
      expect(predictions[0].time).toEqual(new Date("2025-12-17T11:22:09.411Z"));
      expect(predictions[0].level).toBeCloseTo(0.9, 1);
      expect(predictions[0].high).toBe(true);
      expect(predictions[0].low).toBe(false);
      expect(predictions[0].label).toBe("High");
    });
  });

  describe("getTimelinePrediction", () => {
    test("gets timeline", async () => {
      const prediction = station.getTimelinePrediction({
        start: new Date("2025-12-19T00:00:00Z"),
        end: new Date("2025-12-19T01:00:00Z"),
      });
      // Every 10 minutes for 1 hour = 7 points
      expect(prediction.timeline.length).toBe(7);
      expect(prediction.datum).toBe("MLLW");
    });
  });

  describe("getWaterLevelAtTime", () => {
    test("gets water level at specific time", async () => {
      const prediction = station.getWaterLevelAtTime({
        time: new Date("2025-12-19T00:30:00Z"),
      });
      expect(prediction.time).toEqual(new Date("2025-12-19T00:30:00Z"));
      expect(prediction.datum).toBe("MLLW");
      expect(typeof prediction.level).toBe("number");
    });
  });
});

describe("nearestStation", () => {
  [
    { lat: 26.772, lon: -80.052 },
    { lat: 26.772, lng: -80.052 },
    { latitude: 26.772, longitude: -80.052 },
  ].forEach((position) => {
    test(`finds station with ${Object.keys(position).join("/")}`, async () => {
      const station = await nearestStation(position);
      expect(station.source.id).toBe("8722588");
    });
  });

  test("raises error when no stations found", async () => {
    await expect(nearestStation({ lat: 0, lon: 0, maxDistance: 1 })).rejects.toThrow(
      'No stations found with options: {"lat":0,"lon":0,"maxDistance":1}',
    );
  });
});

describe("stationsNear", () => {
  test("finds nearby stations", async () => {
    const nearby = await stationsNear({ lat: 26.772, lon: -80.05, maxResults: 3 });
    expect(nearby.length).toBe(3);
  });
});

describe("tide stations that can't be predicted", () => {
  // CHS tide stations carry identity only.
  const chs = dbStations.find((s) => s.id === "chs/08074")!; // Campbell River
  const position = { latitude: chs.latitude, longitude: chs.longitude };

  test("stationsNear leaves it out", async () => {
    const nearby = await stationsNear({ ...position, maxResults: 10 });
    expect(nearby.length).toBeGreaterThan(0);
    expect(nearby.map((s) => s.id)).not.toContain(chs.id);
  });

  test("the caller's filter still applies", async () => {
    const station = await nearestStation({ ...position, filter: (s) => s.type === "subordinate" });
    expect(station.type).toBe("subordinate");
  });

  test("findStation still finds it by id", async () => {
    expect((await findStation(chs.id)).id).toBe(chs.id);
  });

  test("findStation finds it by the id the database renamed", async () => {
    expect((await findStation("chs-campbell-river")).id).toBe(chs.id);
  });

  test.each([chs.id, "chs-campbell-river"])(
    "findStation's %s refuses to predict a flat zero tide",
    async (id) => {
      const station = await findStation(id);
      const start = new Date("2026-06-01T00:00:00Z");
      const end = new Date("2026-06-02T00:00:00Z");
      const reason = `Predictions for ${chs.name} are published by the Canadian Hydrographic Service`;

      expect(() => station.getExtremesPrediction({ start, end })).toThrow(reason);
      expect(() => station.getTimelinePrediction({ start, end })).toThrow(reason);
      expect(() => station.getWaterLevelAtTime({ time: start })).toThrow(reason);
    },
  );
});

describe("nearestStation at a port that can't be predicted", () => {
  const port = (id: string) => {
    const { latitude, longitude } = dbStations.find((s) => s.id === id)!;
    return { latitude, longitude };
  };
  const named = (name: string) =>
    dbStations.find((s) => s.kind === "tide" && s.name === name && !hasTideModel(s))!;
  const span = { start: new Date("2026-06-01T00:00:00Z"), end: new Date("2026-06-02T00:00:00Z") };

  test("uses a modeled station in the same harbor", async () => {
    // TICON's Halifax record is under 1 km from CHS's.
    const station = await nearestStation(port(named("Halifax").id));
    expect(station.id).toBe("ticon/halifax-275-can-uhslc_fd");
    expect(station.distance).toBeLessThan(2);
  });

  test("refuses to predict when the closest modeled station is a different place", async () => {
    // The closest modeled station to Abbotts Harbour is Yarmouth, 30 km away.
    const chs = named("Abbotts Harbour");
    const position = port(chs.id);
    const reason = "Predictions for Abbotts Harbour are published by the Canadian";
    const station = await nearestStation(position);
    expect(station.id).toBe(chs.id);
    expect(station.distance).toBeCloseTo(0);
    expect(() => station.getExtremesPrediction(span)).toThrow(reason);
    await expect(getExtremesPrediction({ ...position, ...span })).rejects.toThrow(reason);
    await expect(getTimelinePrediction({ ...position, ...span })).rejects.toThrow(reason);
    await expect(getWaterLevelAtTime({ ...position, time: span.start })).rejects.toThrow(reason);
  });

  test("measures the limit from the port, not the position asked for", async () => {
    // 0.02° of latitude, about 2.2 km, south of the port.
    const { latitude, longitude } = port(named("Halifax").id);
    const station = await nearestStation({ latitude: latitude - 0.02, longitude });
    expect(hasTideModel(station)).toBe(true);
    expect(station.distance).toBeGreaterThan(2);
  });

  // 5 km from the CHS port at Owls Head, whose modeled neighbor is 0.5 km from
  // it. Mill Cove is slightly closer to this position, and 7 km from the port.
  const offOwlsHead = { latitude: 44.56528, longitude: -63.98904 };

  test("never answers from a station away from the port", async () => {
    const station = await nearestStation(offOwlsHead);
    expect(station.id).toBe("ticon/owls_head-473-can-meds");
    expect(station.distance).toBeCloseTo(5.11, 1);
  });

  test("refuses when only a station away from the port is within maxDistance", async () => {
    const station = await nearestStation({ ...offOwlsHead, maxDistance: 5.1 });
    expect(station.id).toBe("chs/00473");
  });

  test("looks beside the port among all stations with includeAll", async () => {
    // Fredericton's TICON record is 0.4 km away and left out of the accepted stations.
    const fredericton = { latitude: 45.966423, longitude: -66.65197 };
    expect((await nearestStation(fredericton)).id).toBe("chs/00120");
    const station = await nearestStation({ ...fredericton, includeAll: true });
    expect(station.id).toBe("ticon/fredericton-120-can-meds");
  });

  test("keeps the caller's maxDistance", async () => {
    // The port is in range and its modeled neighbor is not.
    const station = await nearestStation({ ...port(named("Halifax").id), maxDistance: 0.5 });
    expect(station.id).toBe(named("Halifax").id);
  });

  test("still answers at every modeled station's own position", async () => {
    const refused = [];
    for (const { id, latitude, longitude } of dbStations.filter(
      (s) => s.kind === "tide" && hasTideModel(s),
    )) {
      if (!hasTideModel(await nearestStation({ latitude, longitude }))) refused.push(id);
    }
    expect(refused).toEqual([]);
  }, 30_000);
});

describe("excludes current stations", () => {
  // The database also carries current stations, which the tide predictor
  // can't use; every lookup must filter them out before useStation.
  const currentIds = new Set(dbStations.filter((s) => s.kind === "current").map((s) => s.id));
  const current = dbStations.find((s) => s.kind === "current")!;

  test("nearestStation at a current station's own position", async () => {
    const station = await nearestStation({ lat: current.latitude, lon: current.longitude });
    expect(currentIds.has(station.id)).toBe(false);
  });

  test("stationsNear around a current station", async () => {
    const nearby = await stationsNear({
      lat: current.latitude,
      lon: current.longitude,
      maxResults: 5,
    });
    expect(nearby.length).toBeGreaterThan(0);
    expect(nearby.some((station) => currentIds.has(station.id))).toBe(false);
  });

  test("findStation refuses a current station's id", async () => {
    await expect(findStation(current.id)).rejects.toThrow(`Station not found: ${current.id}`);
  });
});

describe("findStation", () => {
  test.each(["ticon/abashiri-347-jpn-uhslc_fd", "abashiri-347-jpn-uhslc_fd"])(
    "resolves superseded tide-station ID %s to its accepted gauge",
    async (id) => {
      const station = await findStation(id);
      expect(station.id).toBe("jma/AS");
      expect(station.harmonic_constituents.length).toBeGreaterThan(0);
    },
  );

  test("says a rejected station was withdrawn, and why", async () => {
    const id = "ticon/alpena_mi-9075065-usa-noaa";
    const { reason, issues } = (await loadStations()).byId(id)!.quality!;
    expect(reason).toBe("range");
    expect(issues).toContain("Modeled tidal range 0.60cm < 2cm threshold");

    for (const query of [id, "alpena_mi-9075065-usa-noaa"]) {
      const error = await findStation(query).catch((e) => e);
      expect(error).toBeInstanceOf(StationWithdrawnError);
      expect(error).toMatchObject({ id, reason, issues });
      expect(error.message).toBe(
        `Station not found: ${id} was withdrawn (range; ${issues!.join("; ")})`,
      );
    }
  });

  test("still refuses rejected tide models without an accepted replacement", async () => {
    const db = await loadStations();
    const accepted = new Set(db.accepted.map((station) => station.id));
    const rejected = db.all.find(
      (station) =>
        station.kind === "tide" && !accepted.has(station.id) && !station.quality?.redundant,
    );
    expect(rejected).toBeDefined();
    await expect(findStation(rejected!.id)).rejects.toThrow(`${rejected!.id} was withdrawn`);
  });

  test("names the replacement it can't switch to", async () => {
    // Its only replacement is noncommercial, and the database lists no issues.
    await expect(findStation("dmi/23132")).rejects.toMatchObject({
      message:
        "Station not found: dmi/23132 was withdrawn (duplicate; replaced by ticon/juelsminde-jue-dnk-cmems)",
      reason: "duplicate",
      issues: [],
      redundant: "ticon/juelsminde-jue-dnk-cmems",
    });
  });

  test("says a station was withdrawn when the database gives no reason", async () => {
    const error = new StationWithdrawnError({ id: "test/bare", kind: "tide" });
    expect(error.message).toBe("Station not found: test/bare was withdrawn");
    expect(error.issues).toEqual([]);
  });

  test("raises error for unknown station", async () => {
    await expect(findStation("unknown")).rejects.toThrow("Station not found: unknown");
  });

  test("finds station by id", async () => {
    const station = await findStation("noaa/8443970");
    expect(station).toBeDefined();
    expect(station.source.id).toBe("8443970");
    expect(station.getExtremesPrediction).toBeDefined();
  });

  test("finds station by source id", async () => {
    const station = await findStation("8443970");
    expect(station).toBeDefined();
    expect(station.id).toBe("noaa/8443970");
    expect(station.getExtremesPrediction).toBeDefined();
  });
});

describe("readings", () => {
  test("re-exports the engine's reading helpers", () => {
    for (const helper of [readCurrent, readTide, slackRuns, tideRates, peakRank, compass16]) {
      expect(helper).toBeTypeOf("function");
    }
  });
});

describe("Foreman's nodal corrections", () => {
  test("predict Kartverket's constants, which are on t_tide's lines", async () => {
    const station = await findStation("kartverket/BGO");
    const options = { start: new Date("2025-12-18"), end: new Date("2025-12-19") };
    const foreman = station.getTimelinePrediction({ ...options, nodeCorrections: "foreman" });
    const byDefault = station.getTimelinePrediction(options);
    const iho = station.getTimelinePrediction({ ...options, nodeCorrections: "iho" });
    expect(foreman.timeline).toEqual(byDefault.timeline);
    expect(foreman.timeline).toHaveLength(iho.timeline.length);
    expect(foreman.timeline.map((p) => p.level)).not.toEqual(iho.timeline.map((p) => p.level));
  });

  test("reach a subordinate's reference station", async () => {
    // NOAA's constants carry the catalog's Sa, so Foreman's set refuses them, after the reference
    // whose latitude it takes is found.
    const station = await findStation("8417988");
    expect(station.offsets?.reference).toBeDefined();
    expect(() =>
      station.getWaterLevelAtTime({ time: new Date("2025-12-18"), nodeCorrections: "foreman" }),
    ).toThrow("notForemanLine");
    const [near] = await stationsNear({ lat: station.latitude, lon: station.longitude });
    expect(() =>
      near.getWaterLevelAtTime({ time: new Date("2025-12-18"), nodeCorrections: "foreman" }),
    ).toThrow("notForemanLine");
  });
});
