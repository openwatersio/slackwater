import type { Request, Response } from "express";
import { loadStations, type Station, type StationDatabase } from "@slackwater/database";
import { nearestStation, findStation, stationsNear, currentStationUnavailableIn } from "slackwater";
import { loadOpenapi } from "./openapi.js";
import * as validate from "./validate.js";
import { createApiRouter, type RouterOptions } from "./router.js";
import { stationsInBounds } from "./bbox.js";

// CHS tide stations carry identity only, since CHS terms forbid re-serving its
// predictions; predicting one would serve a flat zero tide.
type ModelFields = { harmonic_constituents: unknown[]; offsets?: unknown };
const hasTideModel = (station: ModelFields) =>
  station.harmonic_constituents.length > 0 || station.offsets !== undefined;

// The database also carries current stations, which createCurrentRoutes serves.
// A listing only offers stations this API can predict and route to.
const tideOnly = (station: Station) => station.kind === "tide" && hasTideModel(station);

/** Whether these routes can predict the station, and why not when they can't. */
function availability(
  db: StationDatabase,
  station: Parameters<typeof currentStationUnavailableIn>[1] & ModelFields,
) {
  if (hasTideModel(station)) return { predictions: true };
  return { predictions: false, unavailable: currentStationUnavailableIn(db, station)!.message };
}

/** HTTP status for each reason `currentStationUnavailableIn` gives. */
const REFUSAL_STATUS = { redistribution: 451, "no-model": 404 } as const;

/**
 * The station a prediction route names, or undefined once it has answered with
 * the refusal: a station without a model would predict a flat zero tide.
 */
async function predictable(req: Request, res: Response) {
  let station: Awaited<ReturnType<typeof findStation>>;
  try {
    station = await findStation(`${req.params.source}/${req.params.id}`);
  } catch (error) {
    res.status(404).json({ message: (error as Error).message });
    return undefined;
  }
  if (hasTideModel(station)) return station;
  const unavailable = currentStationUnavailableIn(await loadStations(), station)!;
  res.status(REFUSAL_STATUS[unavailable.reason]).json({ message: unavailable.message });
  return undefined;
}

/**
 * Refuses a datum the station has no level for. `validate.datum` accepts any
 * datum some station has; for the rest the engine throws this same message,
 * which would reach the client as a 500 instead of the 400 it is.
 */
function checkStationDatum(station: Pick<Station, "id" | "datums">, datum: string | undefined) {
  if (datum === undefined || datum in station.datums) return;
  const available = Object.keys(station.datums).join(", ");
  const message = `Station ${station.id} missing ${datum} datum. Available datums: ${available}`;
  throw new validate.ValidationError([{ path: "datum", message }]);
}

async function show(id: string, res: Response) {
  try {
    const station = await findStation(id);
    return res.json({ ...station, ...availability(await loadStations(), station) });
  } catch (error) {
    return res.status(404).json({ message: (error as Error).message });
  }
}

/** The tide routes. */
export function createRoutes(options: RouterOptions = {}) {
  return createApiRouter(loadOpenapi, options, (router) => {
    router.get("/extremes", async (req: Request, res: Response) => {
      const options = {
        ...positionOptions(req, { required: true }),
        ...(await predictionOptions(req)),
      };
      const station = await nearestStation(options);
      checkStationDatum(station, options.datum);
      res.json(station.getExtremesPrediction(options));
    });

    router.get("/timeline", async (req: Request, res: Response) => {
      // Validate before the try so bad params surface as 400 {message, errors}
      // via the error handler, not the predictor's plain 400.
      const options = {
        ...positionOptions(req, { required: true }),
        ...(await predictionOptions(req)),
      };
      const station = await nearestStation(options);
      checkStationDatum(station, options.datum);
      try {
        res.json(station.getTimelinePrediction(options));
      } catch (error) {
        res.status(400).json({ message: (error as Error).message });
      }
    });

    router.get("/stations/:id", async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const db = await loadStations();
      // A single segment names a tide station without a source prefix, or a former id the database has renamed.
      const named = db.byId(id);
      if (id.includes("/") || named?.kind !== "tide" || !db.accepted.includes(named))
        return res.status(404).json({ message: `Station not found: ${id}` });
      return show(id, res);
    });

    router.get("/stations/:source/:id", (req: Request, res: Response) =>
      show(`${req.params.source}/${req.params.id}`, res),
    );

    router.get("/stations", async (req: Request, res: Response) => {
      const { latitude, longitude } = positionOptions(req);
      const query = validate.string(req.query, "query");
      const maxResults = validate.number(req.query, "maxResults", {
        integer: true,
        min: 1,
        max: 100,
        default: 10,
      });
      const maxDistance = validate.number(req.query, "maxDistance", { min: 0 });
      const bboxParam = validate.bbox(req.query);
      const db = await loadStations();

      if (query) {
        res.json(
          db
            .search(query, { filter: tideOnly, maxResults })
            .map((station) => summarize(db, station)),
        );
        return;
      }

      if (bboxParam) {
        res.json(
          stationsInBounds(db, bboxParam, tideOnly).map((station) => summarize(db, station)),
        );
        return;
      }

      if (latitude === undefined || longitude === undefined) {
        res.json(db.accepted.filter(tideOnly).map((station) => summarize(db, station)));
        return;
      }

      const nearby = await stationsNear({ latitude, longitude, maxResults, maxDistance });
      res.json(nearby.map((station) => ({ ...station, ...availability(db, station) })));
    });

    router.get("/stations/:source/:id/extremes", async (req: Request, res: Response) => {
      const station = await predictable(req, res);
      if (!station) return;
      const options = await predictionOptions(req);
      checkStationDatum(station, options.datum);
      res.json(station.getExtremesPrediction(options));
    });

    router.get("/stations/:source/:id/timeline", async (req: Request, res: Response) => {
      const station = await predictable(req, res);
      if (!station) return;
      const options = await predictionOptions(req);
      checkStationDatum(station, options.datum);
      res.json(station.getTimelinePrediction(options));
    });
  });
}

function positionOptions(
  req: Request,
  opts: { required: true },
): { latitude: number; longitude: number };
function positionOptions(
  req: Request,
  opts?: { required?: boolean },
): { latitude: number | undefined; longitude: number | undefined };
function positionOptions(req: Request, { required = false } = {}) {
  return {
    latitude: validate.number(req.query, "latitude", { required, min: -90, max: 90 }),
    longitude: validate.number(req.query, "longitude", { required, min: -180, max: 180 }),
  };
}

async function predictionOptions(req: Request) {
  const { datums } = await loadStations();
  const datum = validate.datum(req.query, datums);
  return {
    start: validate.date(req.query, "start", () => new Date()),
    end: validate.date(req.query, "end", () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
    ...(datum && { datum }),
    units: validate.units(req.query),
  };
}

function summarize(db: StationDatabase, station: Station) {
  const { id, name, region, country, continent, latitude, longitude, timezone, type } = station;
  return {
    id,
    name,
    region,
    country,
    continent,
    latitude,
    longitude,
    timezone,
    type,
    attribution: station.attribution,
    license: station.license,
    // How low and high the tide reaches, so a list can rank stations by range.
    astronomical_bounds: station.astronomical_bounds,
    ...availability(db, station),
  };
}
