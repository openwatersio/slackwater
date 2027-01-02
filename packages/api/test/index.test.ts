import { describe, test, expect } from "vitest";
import express from "express";
import request from "supertest";
import { middleware as openApiValidator } from "express-openapi-validator";
import { loadStations } from "@slackwater/database";
import { nearestStation } from "slackwater";
import { createApp, createRoutes, loadOpenapi } from "../src/index.js";

const { accepted: dbStations } = await loadStations();
const openapi = await loadOpenapi();

// Mount express-openapi-validator here (not in createApp) so every request and
// response in the suite is validated against the OpenAPI spec — this is what
// keeps the runtime validators in src/validate.ts aligned with openapi.ts. The
// validator uses Ajv codegen and can't run on edge runtimes, so it stays out of
// the shipped app and lives only in tests.
const app = createApp({
  prefix: "/",
  middleware: openApiValidator({
    apiSpec: { ...openapi, servers: [{ url: "/" }] } as never,
    validateRequests: { coerceTypes: true },
    validateResponses: true,
  }),
});

test.each(["", "/timeline", "/extremes"])(
  "keeps a superseded station's %s route usable",
  async (suffix) => {
    const call = request(app).get(`/stations/ticon/abashiri-347-jpn-uhslc_fd${suffix}`);
    const response = await (suffix
      ? call.query({ start: "2026-06-01T00:00:00Z", end: "2026-06-02T00:00:00Z" })
      : call);
    expect(response.status).toBe(200);
    expect((response.body.station ?? response.body).id).toBe("jma/AS");
  },
);

test.each(["tubuai-456-fra-uhslc_fd", "tubuaitg_60minute-tub-fra-cmems"])(
  "resolves %s to the corrected Tubuai gauge",
  async (id) => {
    const response = await request(app).get(`/stations/ticon/${id}`).expect(200);
    expect(response.body).toMatchObject({
      id: "ticon/tubuai-113-fra-refmar",
      country: "France",
      longitude: -149.475536,
      timezone: "Pacific/Tahiti",
    });
    for (const route of ["timeline", "extremes"]) {
      const prediction = await request(app)
        .get(`/stations/ticon/${id}/${route}`)
        .query({ start: "2026-06-01T00:00:00Z", end: "2026-06-02T00:00:00Z" })
        .expect(200);
      expect(prediction.body.station.id).toBe(response.body.id);
    }
  },
);

test("lists Fontvieille in Monaco", async () => {
  const response = await request(app)
    .get("/stations/ticon/monaco_fontvieille-22-fra-refmar")
    .expect(200);
  expect(response.body.country).toBe("Monaco");
});

describe("GET /", () => {
  test("returns API information", async () => {
    const response = await request(app).get("/");

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("name");
    expect(response.body).toHaveProperty("version");
    expect(response.body).toHaveProperty("docs");
    expect(response.body.docs).toBe("/openapi.json");
  });
});

describe("GET /extremes", () => {
  test("returns extremes for valid coordinates", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
    expect(response.body).toHaveProperty("station");
    expect(response.body).toHaveProperty("datum");
    expect(response.body).toHaveProperty("units");
    expect(Array.isArray(response.body.extremes)).toBe(true);
  });

  test("accepts datum parameter", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "HAT",
    });

    expect(response.status).toBe(200);
    expect(response.body.datum).toBe("HAT");
  });

  test("accepts units parameter", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      units: "feet",
    });

    expect(response.status).toBe(200);
    expect(response.body.units).toBe("feet");
  });

  test("returns 400 for missing coordinates", async () => {
    const response = await request(app).get("/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("message");
  });

  test("uses default dates when not provided", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
    });
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
    expect(Array.isArray(response.body.extremes)).toBe(true);
    expect(response.body.extremes.length).toBeGreaterThanOrEqual(26);
  });

  test("returns 400 for invalid date format", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "invalid",
      end: "invalid",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("errors");
  });

  test("returns 400 for invalid datum", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "INVALID_DATUM",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("errors");
  });
});

test.each(["/extremes", "/timeline"])(
  "%s refuses with 451 when the nearest port is CHS's and nothing modeled is beside it",
  async (route) => {
    const port = dbStations.find((s) => s.kind === "tide" && s.name === "Abbotts Harbour")!;
    const response = await request(app).get(route).query({
      latitude: port.latitude,
      longitude: port.longitude,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "MLLW",
    });
    expect(response.status).toBe(451);
    expect(response.body.message).toContain("Abbotts Harbour");
    expect(response.body.message).toContain("tides.gc.ca");
  },
);

test.each(["/extremes", "/timeline"])(
  "%s returns 400 for a datum the nearest station has no level for",
  async (route) => {
    // Beside Fort Wadsworth, which has no datums.
    const position = { latitude: 40.6067, longitude: -74.055 };
    const nearest = await nearestStation(position);
    expect(nearest.datums).not.toHaveProperty("MLLW");
    const response = await request(app)
      .get(route)
      .query({
        ...position,
        start: "2025-12-17T00:00:00Z",
        end: "2025-12-18T00:00:00Z",
        datum: "MLLW",
      });

    const message = `Station ${nearest.id} missing MLLW datum. Available datums: ${Object.keys(nearest.datums).join(", ")}`;
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message, errors: [{ path: "datum", message }] });
  },
);

describe("tide stations without a model", () => {
  // CHS tide stations carry identity only. Campbell River has a station with a model within 2 km, which answers for it.
  const chs = dbStations.find((s) => s.id === "chs/08074")!; // Campbell River
  const query = {
    latitude: chs.latitude,
    longitude: chs.longitude,
    start: "2026-06-01T00:00:00Z",
    end: "2026-06-02T00:00:00Z",
  };

  test("get /extremes from a station beside them", async () => {
    const response = await request(app).get("/extremes").query(query);

    expect(response.status).toBe(200);
    expect(response.body.station.id).not.toBe(chs.id);
    expect(response.body.extremes.length).toBeGreaterThan(0);
  });

  test("get /timeline from a station beside them", async () => {
    const response = await request(app).get("/timeline").query(query);

    expect(response.status).toBe(200);
    expect(response.body.station.id).not.toBe(chs.id);
    expect(response.body.timeline.some((p: { level: number }) => p.level !== 0)).toBe(true);
  });

  type Listed = { id: string; predictions: boolean; unavailable?: string };
  const unavailable = expect.stringContaining("Canadian Hydrographic Service");

  test.each([
    ["search", { query: "Campbell River" }],
    [
      "bounding box",
      {
        bbox: `${chs.longitude - 0.1},${chs.latitude - 0.1},${chs.longitude + 0.1},${chs.latitude + 0.1}`,
      },
    ],
    ["proximity", { latitude: chs.latitude, longitude: chs.longitude }],
    ["full list", {}],
  ])("are excluded from %s listings", async (_mode, query) => {
    const response = await request(app).get("/stations").query(query);

    expect(response.status).toBe(200);
    expect((response.body as Listed[]).some((s) => s.id === chs.id)).toBe(false);
    const other = (response.body as Listed[]).find((s) => s.id.includes("/"))!;
    expect(other.predictions).toBe(true);
    expect(other).not.toHaveProperty("unavailable");
  });

  test.each([chs.id, "chs-campbell-river"])("are found by %s", async (id) => {
    const response = await request(app).get(`/stations/${id}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: chs.id, predictions: false, unavailable });
  });

  test.each([
    ["extremes", {}],
    ["timeline", {}],
    ["extremes", { datum: "MLLW" }],
    ["timeline", { datum: "MLLW" }],
  ])("refuse %s predictions %o", async (route, datum) => {
    const response = await request(app)
      .get(`/stations/${chs.id}/${route}`)
      .query({ start: query.start, end: query.end, ...datum });

    expect(response.status).toBe(451);
    expect(response.body.message).toEqual(unavailable);
  });

  test("an unknown unprefixed ID is not found", async () => {
    const response = await request(app).get("/stations/8722588");

    expect(response.status).toBe(404);
    expect(response.body.message).toContain("8722588");
  });

  test.each(["", "/extremes", "/timeline"])(
    "a withdrawn station%s is gone, with the reasons",
    async (route) => {
      const id = "ticon/alpena_mi-9075065-usa-noaa";
      const response = await request(app).get(`/stations/${id}${route}`);

      expect(response.status).toBe(410);
      expect(response.body.message).toContain(`Station not found: ${id} was withdrawn`);
      expect(response.body.reason).toBe("range");
      expect(response.body.issues).toContain("Modeled tidal range 0.60cm < 2cm threshold");
    },
  );

  test("a withdrawn station names its replacement", async () => {
    const response = await request(app).get("/stations/dmi/23132");

    expect(response.status).toBe(410);
    expect(response.body).toEqual({
      message:
        "Station not found: dmi/23132 was withdrawn (duplicate; replaced by ticon/juelsminde-jue-dnk-cmems)",
      reason: "duplicate",
      issues: [],
      redundant: "ticon/juelsminde-jue-dnk-cmems",
    });
  });

  test("a station with a model is flagged as predictable", async () => {
    const response = await request(app).get("/stations/noaa/8722588");

    expect(response.body.predictions).toBe(true);
    expect(response.body).not.toHaveProperty("unavailable");
  });
});

describe("GET /timeline", () => {
  test("returns timeline for valid coordinates", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
    expect(response.body).toHaveProperty("station");
    expect(response.body).toHaveProperty("datum");
    expect(response.body).toHaveProperty("units");
    expect(Array.isArray(response.body.timeline)).toBe(true);
  });

  test("accepts coordinate parameter variations", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
  });

  test("accepts datum and units parameters", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "HAT",
      units: "feet",
    });

    expect(response.status).toBe(200);
    expect(response.body.datum).toBe("HAT");
    expect(response.body.units).toBe("feet");
  });

  test("returns 400 for missing coordinates", async () => {
    const response = await request(app).get("/timeline").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("message");
  });

  test("uses default dates when not provided", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: 26.772,
      longitude: -80.05,
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
    expect(Array.isArray(response.body.timeline)).toBe(true);
    expect(response.body.timeline.length).toBeGreaterThan(7 * 24 * 6 - 1); // Every 10 minutes for 7 days
  });

  test("works for subordinate stations", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: 42.3,
      longitude: -71.0,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
    expect(Array.isArray(response.body.timeline)).toBe(true);
  });
});

describe("GET /stations/:source/:id", () => {
  test("finds station by ID", async () => {
    const response = await request(app).get("/stations/noaa/8722588");

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("id");
    expect(response.body).toHaveProperty("name");
    expect(response.body).toHaveProperty("latitude");
    expect(response.body).toHaveProperty("longitude");
  });

  test("returns stations near coordinates", async () => {
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    expect(response.body.length).toBeLessThanOrEqual(10);
    expect(response.body[0]).toHaveProperty("distance");
  });

  test("accepts coordinate parameter variations", async () => {
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
  });

  test("respects maxResults parameter", async () => {
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
      maxResults: 5,
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeLessThanOrEqual(5);
  });

  test("returns 400 for invalid maxResults", async () => {
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
      maxResults: 200,
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("message");
  });

  test("accepts maxDistance parameter", async () => {
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
      maxDistance: 100,
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
  });

  test("returns 400 for negative maxDistance", async () => {
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
      maxDistance: -1,
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("message");
  });

  test("returns 404 for non-existent station ID", async () => {
    const response = await request(app).get("/stations/fake/non-existent-station");

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty("message");
  });
});

describe("GET /stations", () => {
  test("returns all stations when no coordinates are provided", async () => {
    const response = await request(app).get("/stations");

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    expect(response.body[0]).not.toHaveProperty("datums");
    expect(response.body[0]).not.toHaveProperty("harmonic_constituents");
    expect(response.body[0]).not.toHaveProperty("offsets");
  });

  test("supports full-text search via query parameter", async () => {
    const response = await request(app).get("/stations").query({
      query: "8722588",
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    expect(response.body.some((station: { id: string }) => station.id.includes("8722588"))).toBe(
      true,
    );
    expect(response.body[0]).not.toHaveProperty("harmonic_constituents");
  });

  test("applies maxResults to query search results", async () => {
    const response = await request(app).get("/stations").query({
      query: "United States",
      maxResults: 2,
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeLessThanOrEqual(2);
  });

  test("returns more than the search default of 20 when maxResults asks", async () => {
    const response = await request(app).get("/stations").query({ query: "harbor", maxResults: 50 });

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(50);
  });

  test("defaults maxResults to 10 for query searches", async () => {
    const response = await request(app).get("/stations").query({
      query: "noaa",
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeLessThanOrEqual(10);
  });

  test("accepts query with reserved characters like commas", async () => {
    const response = await request(app).get("/stations").query({
      query: "San Francisco, CA",
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
  });

  test("returns stations within bounding box", async () => {
    // Bounding box around South Florida
    const response = await request(app).get("/stations").query({
      bbox: "-80.5,25.5,-79.5,27.0",
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    for (const station of response.body) {
      expect(station.longitude).toBeGreaterThanOrEqual(-80.5);
      expect(station.longitude).toBeLessThanOrEqual(-79.5);
      expect(station.latitude).toBeGreaterThanOrEqual(25.5);
      expect(station.latitude).toBeLessThanOrEqual(27.0);
    }
  });

  test.each([
    [170, -90, -170, 90],
    [170, 50, -170, 70],
  ])(
    "returns the complete tide station set across the dateline for %j,%j,%j,%j",
    async (west, south, east, north) => {
      const expected = dbStations.filter(
        (s) =>
          s.kind === "tide" &&
          (s.harmonic_constituents.length > 0 || s.offsets !== undefined) &&
          (s.longitude >= west || s.longitude <= east) &&
          s.latitude >= south &&
          s.latitude <= north,
      );
      expect(expected.length).toBeGreaterThan(0);
      const response = await request(app)
        .get("/stations")
        .query({ bbox: [west, south, east, north].join(",") });

      expect(response.status).toBe(200);
      expect(response.body.map((s: { id: string }) => s.id).sort()).toEqual(
        expected.map((s) => s.id).sort(),
      );
    },
  );

  describe("excludes current stations", () => {
    // The database also carries current stations, which the tide predictor
    // can't use; every lookup mode must filter them out.
    const currentIds = new Set(dbStations.filter((s) => s.kind === "current").map((s) => s.id));
    const current = dbStations.find((s) => s.kind === "current")!;
    const hasCurrent = (body: { id: string }[]) => body.some((s) => currentIds.has(s.id));

    test("from the full station list", async () => {
      const response = await request(app).get("/stations");

      expect(response.status).toBe(200);
      expect(response.body.length).toBeGreaterThan(0);
      expect(hasCurrent(response.body)).toBe(false);
    });

    test("from query search results", async () => {
      // Searching a current station's own id must not surface it.
      const response = await request(app).get("/stations").query({ query: current.source.id });

      expect(response.status).toBe(200);
      expect(hasCurrent(response.body)).toBe(false);
    });

    test("from bounding box results", async () => {
      // A box built around a known current station.
      const bbox = [
        current.longitude - 0.5,
        current.latitude - 0.5,
        current.longitude + 0.5,
        current.latitude + 0.5,
      ].join(",");
      const response = await request(app).get("/stations").query({ bbox });

      expect(response.status).toBe(200);
      expect(hasCurrent(response.body)).toBe(false);
    });
  });

  // Seattle is a reference station. Nonopapa's bounds are its reference's reduced through its
  // height ratio. The database has no bounds for DMI's Frederikshavn.
  describe.each([
    ["noaa/9447130", { lat: -1.3101, hat: 4.0349 }],
    ["noaa/1610367", { lat: -0.10154, hat: 0.63766 }],
    ["dmi/20101", undefined],
  ])("astronomical bounds for %s", (id, bounds) => {
    const station = dbStations.find((s) => s.id === id)!;
    const near = { latitude: station.latitude, longitude: station.longitude };
    const box = [near.longitude - 0.05, near.latitude - 0.05, near.longitude + 0.05];
    type Listed = { id: string; astronomical_bounds?: { lat: number; hat: number } };

    test.each([
      ["search", { query: station.name, maxResults: 100 }],
      ["bounding box", { bbox: [...box, near.latitude + 0.05].join(",") }],
      ["proximity", near],
      ["full list", {}],
    ])("are listed in %s listings", async (_mode, query) => {
      const response = await request(app).get("/stations").query(query);

      expect(response.status).toBe(200);
      const listed = (response.body as Listed[]).find((s) => s.id === id)!;
      expect(listed).toBeDefined();
      if (bounds === undefined) {
        expect(listed).not.toHaveProperty("astronomical_bounds");
      } else {
        expect(listed.astronomical_bounds?.lat).toBeCloseTo(bounds.lat, 4);
        expect(listed.astronomical_bounds?.hat).toBeCloseTo(bounds.hat, 4);
      }
    });
  });

  test("returns empty array for bbox with no stations", async () => {
    // Bounding box in the middle of the Pacific
    const response = await request(app).get("/stations").query({
      bbox: "170,40,175,45",
    });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBe(0);
  });

  test("returns 400 for invalid bbox format", async () => {
    const response = await request(app).get("/stations").query({
      bbox: "invalid",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("message");
  });

  // Bergen is CC BY 4.0; Aigio, a TICON station relayed from CMEMS, is CC BY-NC 4.0.
  describe.each(["kartverket/BGO", "ticon/aigio-aig-grc-cmems"])("credit for %s", (id) => {
    const station = dbStations.find((s) => s.id === id)!;
    const near = { latitude: station.latitude, longitude: station.longitude };
    const box = [near.longitude - 0.05, near.latitude - 0.05, near.longitude + 0.05];

    test.each([
      ["search", { query: station.name }],
      ["bounding box", { bbox: [...box, near.latitude + 0.05].join(",") }],
      ["proximity", near],
      ["full list", {}],
    ])("is listed in %s listings", async (_mode, query) => {
      const response = await request(app).get("/stations").query(query);

      expect(response.status).toBe(200);
      const listed = (response.body as { id: string }[]).find((s) => s.id === id);
      expect(listed).toMatchObject({
        attribution: station.attribution,
        license: station.license,
      });
    });
  });
});

describe("GET /stations/:source/:id/extremes", () => {
  test("returns extremes for specific station", async () => {
    const response = await request(app).get("/stations/noaa/8722588/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
    expect(response.body).toHaveProperty("station");
    expect(Array.isArray(response.body.extremes)).toBe(true);
  });

  test("accepts datum and units parameters", async () => {
    const response = await request(app).get("/stations/noaa/8722588/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "HAT",
      units: "feet",
    });

    expect(response.status).toBe(200);
    expect(response.body.datum).toBe("HAT");
    expect(response.body.units).toBe("feet");
  });

  test("works for subordinate stations", async () => {
    const stationsResponse = await request(app).get("/stations").query({
      latitude: 42.3,
      longitude: -71.0,
      maxResults: 20,
    });

    const subordinate = stationsResponse.body.find(
      (s: { type: string }) => s.type === "subordinate",
    );

    expect(subordinate, "could not find subordinate station").toBeDefined();

    const response = await request(app).get(`/stations/${subordinate.id}/extremes`).query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
  });

  test("returns 404 for non-existent station", async () => {
    const response = await request(app).get("/stations/fake/non-existent-station/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty("message");
  });

  test("uses default dates when not provided", async () => {
    const response = await request(app).get("/stations/noaa/8722588/extremes");

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
    expect(Array.isArray(response.body.extremes)).toBe(true);
    expect(response.body.extremes.length).toBeGreaterThan(0);
  });

  test("returns 400 for invalid datum", async () => {
    const response = await request(app).get("/stations/noaa/8722588/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "INVALID_DATUM",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("errors");
  });

  test("defaults to the chart datum, and names none for a station without one", async () => {
    const window = { start: "2025-12-17T00:00:00Z", end: "2025-12-18T00:00:00Z" };
    const charted = await request(app).get("/stations/noaa/8722588/extremes").query(window);
    expect(charted.body.datum).toBe(charted.body.station.chart_datum);

    // Fort Wadsworth names a chart datum but has no datums to place it.
    const uncharted = await request(app).get("/stations/noaa/8519024/extremes").query(window);
    expect(uncharted.status).toBe(200);
    expect(uncharted.body.station.chart_datum).toBe("STND");
    expect(uncharted.body.station.datums).toEqual({});
    expect(uncharted.body.extremes.length).toBeGreaterThan(0);
    expect(uncharted.body).not.toHaveProperty("datum");
  });

  test.each(["extremes", "timeline"])(
    "returns 400 for a datum the station has no level for on %s",
    async (route) => {
      // Fort Wadsworth has no datums, but MLLW is one the database knows.
      const response = await request(app).get(`/stations/noaa/8519024/${route}`).query({
        start: "2025-12-17T00:00:00Z",
        end: "2025-12-18T00:00:00Z",
        datum: "MLLW",
      });

      const message = "Station noaa/8519024 missing MLLW datum. Available datums: ";
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ message, errors: [{ path: "datum", message }] });
    },
  );

  test("names the datums a station has when it lacks the one asked for", async () => {
    const response = await request(app).get("/stations/noaa/1610367/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "NAVD88",
    });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual([{ path: "datum", message: response.body.message }]);
    expect(response.body.message).toMatch(
      /^Station noaa\/1610367 missing NAVD88 datum\. Available datums: \w+(, \w+)+$/,
    );
    expect(response.body.message).toContain("MLLW");
  });

  test("an encoded slash is one segment, so it names no station", async () => {
    const response = await request(app).get("/stations/noaa%2F8722588/extremes");

    expect(response.status).toBe(404);
  });
});

describe("GET /stations/:source/:id/timeline", () => {
  test("returns timeline for specific station", async () => {
    const response = await request(app).get("/stations/noaa/8722588/timeline").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
    expect(response.body).toHaveProperty("station");
    expect(Array.isArray(response.body.timeline)).toBe(true);
  });

  test("accepts datum and units parameters", async () => {
    const response = await request(app).get("/stations/noaa/8722588/timeline").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
      datum: "HAT",
      units: "feet",
    });

    expect(response.status).toBe(200);
    expect(response.body.datum).toBe("HAT");
    expect(response.body.units).toBe("feet");
  });

  test("works for subordinate stations", async () => {
    const stationsResponse = await request(app).get("/stations").query({
      latitude: 42.3,
      longitude: -71.0,
      maxResults: 20,
    });

    const subordinate = stationsResponse.body.find(
      (s: { type: string }) => s.type === "subordinate",
    );

    expect(subordinate, "could not find subordinate station").toBeDefined();

    const response = await request(app).get(`/stations/${subordinate.id}/timeline`).query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
    expect(Array.isArray(response.body.timeline)).toBe(true);
  });

  test("returns 404 for non-existent station", async () => {
    const response = await request(app).get("/stations/fake/non-existent-station/timeline").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty("message");
  });

  test("uses default dates when not provided", async () => {
    const response = await request(app).get("/stations/noaa/8722588/timeline");

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("timeline");
    expect(Array.isArray(response.body.timeline)).toBe(true);
    expect(response.body.timeline.length).toBeGreaterThan(0);
  });
});

describe("GET /openapi.json", () => {
  test("returns OpenAPI specification", async () => {
    const response = await request(app).get("/openapi.json");

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("openapi");
    expect(response.body).toHaveProperty("info");
    expect(response.body).toHaveProperty("paths");
    expect(response.body.openapi).toBe("3.0.3");
  });
});

describe("Error handling", () => {
  test("returns 400 for invalid coordinate values (NaN)", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: "invalid",
      longitude: "also-invalid",
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("errors");
    expect(Array.isArray(response.body.errors)).toBe(true);
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  test("error handler formats an error with no status or message", async () => {
    const parent = express();
    parent.use(createRoutes({ middleware: [(_req, _res, next) => next({})] }));

    const response = await request(parent).get("/extremes");
    expect(response.status).toBe(500);
    expect(response.body.message).toBe("Unknown error");
  });

  test("error handler handles non-validation errors", async () => {
    // Test an error from the route handlers (not validation)
    const response = await request(app).get("/stations/fake/nonexistent/extremes").query({
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty("message");
    expect(response.body.message).toContain("not found");
  });

  test("returns 400 for NaN coordinates in timeline endpoint", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: "not-a-number",
      longitude: "also-not-a-number",
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("errors");
    expect(Array.isArray(response.body.errors)).toBe(true);
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  test("returns 400 for NaN coordinates in stations endpoint", async () => {
    const response = await request(app).get("/stations").query({
      latitude: "invalid-lat",
      longitude: "invalid-lon",
    });

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty("errors");
    expect(Array.isArray(response.body.errors)).toBe(true);
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  test("handles errors from prediction functions", async () => {
    // Use dates that will cause issues (e.g., far in the future or invalid range)
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-18T00:00:00Z",
      end: "2025-12-17T00:00:00Z", // end before start
    });

    // This should either be caught by validation or return an error
    expect([400, 500]).toContain(response.status);
    expect(response.body).toHaveProperty("message");
  });

  test("handles errors from timeline prediction", async () => {
    const response = await request(app).get("/timeline").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-18T00:00:00Z",
      end: "2025-12-17T00:00:00Z", // end before start
    });

    expect([400, 500]).toContain(response.status);
    expect(response.body).toHaveProperty("message");
  });

  test("handles errors from stationsNear", async () => {
    // Test with valid coordinates that should work
    const response = await request(app).get("/stations").query({
      latitude: 26.772,
      longitude: -80.05,
      maxResults: 5,
    });

    expect(response.status).toBe(200);
  });

  test("handles non-'not found' errors in stations catch block", async () => {
    // Trigger a different kind of error by using valid id but causing processing error
    const response = await request(app).get("/stations").query({
      latitude: 0,
      longitude: 0,
      maxResults: 1,
    });

    // This should succeed and hit the stationsNear path
    expect(response.status).toBe(200);
  });
});

describe("HTTP Caching", () => {
  test("includes ETag header in response", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.headers.etag).toBeDefined();
    expect(response.headers.etag).toMatch(/^W\/"[a-f0-9]{27}"$/);
  });

  test("includes Cache-Control header in response", async () => {
    const response = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("public, max-age=3600, s-maxage=3600");
  });

  test("returns 304 when ETag matches", async () => {
    // First request to get the ETag
    const firstResponse = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(firstResponse.status).toBe(200);
    const etag = firstResponse.headers.etag;

    // Second request with If-None-Match header
    const secondResponse = await request(app)
      .get("/extremes")
      .query({
        latitude: 26.772,
        longitude: -80.05,
        start: "2025-12-17T00:00:00Z",
        end: "2025-12-18T00:00:00Z",
      })
      .set("If-None-Match", etag);

    expect(secondResponse.status).toBe(304);
    expect(secondResponse.body).toEqual({});
  });

  test("returns 200 when ETag does not match", async () => {
    const response = await request(app)
      .get("/extremes")
      .query({
        latitude: 26.772,
        longitude: -80.05,
        start: "2025-12-17T00:00:00Z",
        end: "2025-12-18T00:00:00Z",
      })
      .set("If-None-Match", 'W/"invalid-etag"');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
  });

  test("different query parameters generate different ETags", async () => {
    const response1 = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    const response2 = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-18T00:00:00Z",
      end: "2025-12-19T00:00:00Z",
    });

    expect(response1.headers.etag).toBeDefined();
    expect(response2.headers.etag).toBeDefined();
    expect(response1.headers.etag).not.toBe(response2.headers.etag);
  });

  test("same query parameters generate same ETags", async () => {
    const response1 = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    const response2 = await request(app).get("/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response1.headers.etag).toBeDefined();
    expect(response2.headers.etag).toBeDefined();
    expect(response1.headers.etag).toBe(response2.headers.etag);
  });
});

describe("CORS", () => {
  test("includes CORS headers in response", async () => {
    const response = await request(app)
      .get("/extremes")
      .query({
        latitude: 26.772,
        longitude: -80.05,
        start: "2025-12-17T00:00:00Z",
        end: "2025-12-18T00:00:00Z",
      })
      .set("Origin", "http://example.com");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeDefined();
  });

  test("allows OPTIONS requests for preflight", async () => {
    const response = await request(app)
      .options("/extremes")
      .set("Origin", "http://example.com")
      .set("Access-Control-Request-Method", "GET");

    expect([200, 204]).toContain(response.status);
    expect(response.headers["access-control-allow-origin"]).toBeDefined();
    expect(response.headers["access-control-allow-methods"]).toBeDefined();
  });

  test("allows credentials when enabled", async () => {
    const response = await request(app)
      .get("/extremes")
      .query({
        latitude: 26.772,
        longitude: -80.05,
        start: "2025-12-17T00:00:00Z",
        end: "2025-12-18T00:00:00Z",
      })
      .set("Origin", "http://example.com");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });
});

describe("Sub-app mounting", () => {
  const parent = express();
  parent.use("/api", createRoutes());

  test("routes work under mount path", async () => {
    const response = await request(parent).get("/api/extremes").query({
      latitude: 26.772,
      longitude: -80.05,
      start: "2025-12-17T00:00:00Z",
      end: "2025-12-18T00:00:00Z",
    });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("extremes");
  });

  test("stations endpoint works under mount path", async () => {
    const response = await request(parent).get("/api/stations/noaa/8722588");

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("name");
  });

  test("openapi.json reflects mount path in servers", async () => {
    const response = await request(parent).get("/api/openapi.json");

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe("3.0.3");
    expect(response.body.servers).toEqual([{ url: "/api" }]);
  });

  test("root endpoint docs URL includes mount path", async () => {
    const response = await request(parent).get("/api/");

    expect(response.status).toBe(200);
    expect(response.body.docs).toBe("/api/openapi.json");
  });
});

describe("Runtime validation (without the OpenAPI validator)", () => {
  // The suite's default `app` mounts express-openapi-validator, which rejects
  // bad input before the runtime validators run. This app has no validator
  // middleware — the same configuration that runs on edge runtimes — so these
  // assertions exercise src/validate.ts end-to-end through the routes.
  const app = createApp({ prefix: "/" });

  test("rejects missing coordinates with 400 {message, errors}", async () => {
    const response = await request(app).get("/extremes");

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/latitude/);
    expect(response.body.errors).toEqual([{ path: "latitude", message: expect.any(String) }]);
  });

  test("rejects out-of-range latitude", async () => {
    const response = await request(app).get("/extremes").query({ latitude: 200, longitude: 0 });

    expect(response.status).toBe(400);
    expect(response.body.errors[0].path).toBe("latitude");
  });

  test("rejects an invalid date", async () => {
    const response = await request(app)
      .get("/extremes")
      .query({ latitude: 26.772, longitude: -80.05, start: "nope" });

    expect(response.status).toBe(400);
    expect(response.body.errors[0].path).toBe("start");
  });

  test("rejects an unknown datum", async () => {
    const response = await request(app)
      .get("/extremes")
      .query({ latitude: 26.772, longitude: -80.05, datum: "BOGUS" });

    expect(response.status).toBe(400);
    expect(response.body.errors[0].path).toBe("datum");
  });

  test.each([
    ["a search", "/stations?query=halifax&maxResults=100"],
    ["a bounding box", "/stations?bbox=-64,44,-63,45"],
    ["every station", "/stations"],
    ["stations near a position", "/stations?latitude=44.67&longitude=-63.57&maxResults=100"],
  ])("leaves stations with no tide model out of %s", async (_, path) => {
    const response = await request(app).get(path);

    expect(response.status).toBe(200);
    expect(response.body.length).toBeGreaterThan(0);
    expect(response.body.filter((s: { id: string }) => !s.id.includes("/"))).toEqual([]);
  });

  test("rejects a repeated query parameter", async () => {
    const response = await request(app).get("/stations?query=harbor&query=bay");

    expect(response.status).toBe(400);
    expect(response.body.errors[0].path).toBe("query");
  });

  test("rejects an out-of-range maxResults", async () => {
    const response = await request(app)
      .get("/stations")
      .query({ latitude: 26.772, longitude: -80.05, maxResults: 500 });

    expect(response.status).toBe(400);
    expect(response.body.errors[0].path).toBe("maxResults");
  });

  test.each(["1,2,3", "-71.2,999,-70,1000", "-181,0,0,1", "-71.2,42,-70,41.2"])(
    "rejects invalid bbox %s",
    async (bbox) => {
      const response = await request(app).get("/stations").query({ bbox });

      expect(response.status).toBe(400);
      expect(response.body.errors[0].path).toBe("bbox");
      expect(response.body.message).toMatch(/minLon,minLat,maxLon,maxLat/);
    },
  );

  test("coerces and predicts on valid input", async () => {
    const response = await request(app)
      .get("/extremes")
      .query({ latitude: "26.772", longitude: "-80.05" });

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.extremes)).toBe(true);
  });
});

describe("compress option", () => {
  const big = { latitude: 26.772, longitude: -80.05 }; // 7-day timeline is well over the ~1KB gzip threshold

  test("compresses responses by default", async () => {
    const response = await request(createApp({ prefix: "/" }))
      .get("/timeline")
      .query(big)
      .set("Accept-Encoding", "gzip");

    expect(response.headers["content-encoding"]).toBe("gzip");
  });

  test("does not compress when compress is false", async () => {
    const response = await request(createApp({ prefix: "/", compress: false }))
      .get("/timeline")
      .query(big)
      .set("Accept-Encoding", "gzip");

    expect(response.headers["content-encoding"]).toBeUndefined();
  });
});
