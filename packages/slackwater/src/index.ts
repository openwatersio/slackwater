import {
  loadStations,
  type Filter,
  type NearOptions,
  type NearestOptions,
  type Station as DatabaseStation,
  type StationDatabase,
} from "@slackwater/database";
import {
  useStation,
  useCurrentStation,
  type Station,
  type StationPredictor,
  type StationExtremesOptions,
  type StationTimelineOptions,
  type StationWaterLevelOptions,
  type CurrentStation,
  type CurrentStationPredictor,
  type CurrentStationEventsOptions,
  type CurrentStationTimelineOptions,
} from "@slackwater/engine";

export {
  datumUnavailable,
  slackWindows,
  interpolate,
  bandCrossing,
  peakRank,
  COMPASS_POINTS,
  SPOKEN_COMPASS_POINTS,
  DEFAULT_SLACK_THRESHOLD,
  compassIndex,
  compass16,
  speedAt,
  vectorAt,
  readCurrent,
  currentWindows,
  maxSpeeds,
  slackWindowAround,
  slackRuns,
  tideRates,
  levelAt,
  rateAt,
  flowPeaks,
  levelRange,
  readTide,
  swingRanges,
  swingHeights,
  type CurrentSample,
  type Directions,
  type CurrentState,
  type CurrentVector,
  type CurrentReading,
  type CurrentWindow,
  type TidePoint,
  type TurnPoint,
  type RatePoint,
  type TideState,
  type TideReading,
  type Swing,
} from "@slackwater/engine";

// The database carries both tide and current stations; each prediction kind
// only works with its own. Derived on first use, so importing reads no data.
let tideStations: DatabaseStation[] | undefined;
let currentStations: DatabaseStation[] | undefined;
const kindFilter =
  (kind: "tide" | "current", filter?: Filter): Filter =>
  (station) =>
    station.kind === kind && (filter?.(station) ?? true);

/**
 * Whether a tide station can be predicted. CHS stations carry identity only,
 * since CHS terms forbid re-serving its predictions. The database fills in a
 * subordinate's constituents from its reference, so without any there is
 * nothing to predict from, and the tide would come out flat at zero.
 */
export const hasTideModel = (station: { harmonic_constituents: unknown[] }) =>
  station.harmonic_constituents.length > 0;

/**
 * Tide stations that can be predicted, the only ones `stationsNear` lists. The
 * rest are still found by id, and `nearestStation` can return one to refuse.
 */
const tideFilter = (filter?: Filter) =>
  kindFilter("tide", (station) => hasTideModel(station) && (filter?.(station) ?? true));

/**
 * Location lookups only pick a station's primary bin, and only stations that
 * can be predicted. Secondary bins and unpredictable stations are still found
 * by id.
 */
const currentFilter = (db: StationReferences, filter?: Filter) =>
  kindFilter(
    "current",
    (station) =>
      parseCurrentBin(station.id).bin === undefined &&
      currentStationUnavailableIn(db, station) === undefined &&
      (filter?.(station) ?? true),
  );

/**
 * Split a current station id into its station and depth bin. NOAA stations
 * with several depth bins list each one as its own station: `noaa/EPT0003@11`
 * is bin 11 of `noaa/EPT0003`, and the bare id is the station's primary bin.
 */
export function parseCurrentBin(id: string): { base: string; bin?: number } {
  const match = /^(.*)@(0|[1-9]\d*)$/.exec(id);
  return match ? { base: match[1], bin: Number(match[2]) } : { base: id };
}

/** Why a current station can't be predicted. */
export type CurrentStationUnavailable = {
  /**
   * `redistribution`: the source's terms forbid re-serving its predictions.
   * `no-model`: the station has no constituents or subordinate offsets.
   */
  reason: "redistribution" | "no-model";
  message: string;
};

const CHS = "Canadian Hydrographic Service";

/** The station fields `currentStationUnavailable` reads. */
type CurrentStationFields = Pick<DatabaseStation, "name" | "harmonic_constituents" | "current"> & {
  source: Pick<DatabaseStation["source"], "name">;
};

/** The database lookup that resolves a subordinate's reference station. */
type StationReferences = Pick<StationDatabase, "byId">;

/**
 * Why predictions for this current station can't be made, or undefined when
 * they can. CHS terms forbid redistributing its predictions, so its records
 * carry identity only and clients fetch predictions from CHS directly.
 */
export async function currentStationUnavailable(
  station: CurrentStationFields,
): Promise<CurrentStationUnavailable | undefined> {
  return currentStationUnavailableIn(await loadStations(), station);
}

/**
 * `currentStationUnavailable` against an already loaded database, for the
 * synchronous filter callbacks that database lookups take.
 */
export function currentStationUnavailableIn(
  db: StationReferences,
  station: CurrentStationFields,
): CurrentStationUnavailable | undefined {
  if (station.source.name === CHS) {
    return {
      reason: "redistribution",
      message: `Predictions for ${station.name} are published by the ${CHS}, whose terms do not allow them to be redistributed. Get them from https://tides.gc.ca/en/tides-currents-and-water-levels`,
    };
  }
  if (station.harmonic_constituents.length > 0) return undefined;
  const referenceId = station.current?.offsets?.reference;
  if (referenceId === undefined) {
    return {
      reason: "no-model",
      message: `${station.name} has no harmonic constituents or subordinate offsets to predict from`,
    };
  }
  if (!db.byId(referenceId)?.harmonic_constituents.length) {
    return {
      reason: "no-model",
      message: `${station.name} is subordinate to ${referenceId}, which has no harmonic constituents to predict from`,
    };
  }
  return undefined;
}

/**
 * Wrap a database tide station in an engine predictor, with the reference station a
 * subordinate's constants come from, whose latitude Foreman's corrections take.
 * A station without a model keeps its record, and its prediction methods throw
 * the reason rather than predict a flat zero tide.
 */
function useTideStation(
  db: StationReferences,
  station: Station,
  distance?: number,
): StationPredictor {
  const referenceId = station.offsets?.reference;
  const reference = referenceId ? (db.byId(referenceId) as Station | undefined) : undefined;
  const predictor = useStation(station, distance, { reference });

  if (hasTideModel(station)) return predictor;
  const unavailable = currentStationUnavailableIn(db, station)!;
  const message =
    unavailable.reason === "no-model" && referenceId
      ? `${station.name} has no harmonic constituents to predict from (reference: ${referenceId})`
      : unavailable.message;
  const refuse = () => {
    throw new Error(message);
  };
  return {
    ...predictor,
    getExtremesPrediction: refuse,
    getTimelinePrediction: refuse,
    getWaterLevelAtTime: refuse,
  };
}

/**
 * Wrap a database current station in an engine predictor, resolving the
 * reference station a subordinate reduces from. A station that can't be
 * predicted keeps its record, and its prediction methods throw why.
 */
function useCurrent(
  db: StationReferences,
  station: DatabaseStation,
  distance?: number,
): CurrentStationPredictor {
  const current = station as CurrentStation;
  const referenceId = current.current?.offsets?.reference;
  const reference = referenceId ? (db.byId(referenceId) as CurrentStation | undefined) : undefined;
  const predictor = useCurrentStation(current, { reference, distance });

  const unavailable = currentStationUnavailableIn(db, station);
  if (!unavailable) return predictor;
  const refuse = () => {
    throw new Error(unavailable.message);
  };
  return { ...predictor, getEventsPrediction: refuse, getTimelinePrediction: refuse };
}

/**
 * Get extremes prediction using the nearest station to the given position.
 *
 * @example
 * ```ts
 * import { getExtremesPrediction } from 'slackwater'
 *
 * const prediction = await getExtremesPrediction({
 *   latitude: 26.7, // or `lat`
 *   longitude: -80.05, // or `lng` or `lon`
 *   start: new Date('2025-12-17'),
 *   end: new Date('2025-12-18'),
 *   datum: 'MLLW', // optional, defaults to station's datum
 * })
 */
export async function getExtremesPrediction(options: NearestOptions & StationExtremesOptions) {
  return (await nearestStation(options)).getExtremesPrediction(options);
}

/**
 * Get timeline prediction using the nearest station to the given position.
 */
export async function getTimelinePrediction(options: NearestOptions & StationTimelineOptions) {
  return (await nearestStation(options)).getTimelinePrediction(options);
}

/**
 * Get water level at a specific time using the nearest station to the given position.
 */
export async function getWaterLevelAtTime(options: NearestOptions & StationWaterLevelOptions) {
  return (await nearestStation(options)).getWaterLevelAtTime(options);
}

/**
 * How far from a port that can't be predicted, in kilometers, a station with a
 * model may be and still answer for it. A chosen limit, not a published one:
 * it covers a second gauge in the same harbor, such as Halifax or Victoria.
 */
const SAME_HARBOR_KM = 2;

/**
 * Find the nearest station to the given position.
 *
 * Where the nearest port is one whose terms forbid re-serving its predictions,
 * such as a CHS port, this returns the nearest of the stations with a model
 * within 2 km of the port. With none, it returns the port itself, and its
 * prediction methods throw the reason, so a prediction is never made for a
 * different place. `hasTideModel` tells the two apart. Stations that merely
 * lack constituents are data gaps and are skipped, and so is a port that
 * `filter` leaves out.
 */
export async function nearestStation(options: NearestOptions) {
  const db = await loadStations();
  const nearest = db.nearest({
    ...options,
    filter: kindFilter(
      "tide",
      (station) =>
        (hasTideModel(station) ||
          currentStationUnavailableIn(db, station)?.reason === "redistribution") &&
        (options.filter?.(station) ?? true),
    ),
  });
  if (!nearest) throw new Error(`No stations found with options: ${JSON.stringify(options)}`);
  const [port] = nearest;
  if (hasTideModel(port)) return useTideStation(db, ...nearest);

  const beside = db.near({
    latitude: port.latitude,
    longitude: port.longitude,
    maxDistance: SAME_HARBOR_KM,
    maxResults: Infinity,
    includeAll: options.includeAll,
    filter: tideFilter(options.filter),
  });
  const ids = new Set(beside.map(([station]) => station.id));
  // Searched again from the caller's position, for its distance and maxDistance.
  const modeled = ids.size > 0 && db.nearest({ ...options, filter: ({ id }) => ids.has(id) });
  return useTideStation(db, ...(modeled || nearest));
}

/**
 * Find stations near the given position.
 * @param limit Maximum number of stations to return (default: 10)
 */
export async function stationsNear(options: NearOptions) {
  const db = await loadStations();
  return db
    .near({ ...options, filter: tideFilter(options.filter) })
    .map(([station, distance]) => useTideStation(db, station, distance));
}

/**
 * Thrown for a station the database still holds but has withdrawn, so its
 * predictions aren't offered any more. The message starts like the one for an
 * unknown station, which callers match on.
 */
export class StationWithdrawnError extends Error {
  /** The withdrawn record's ID. */
  id: string;
  /** The database's category for the withdrawal, such as `duplicate` or `range`. */
  reason?: string;
  /** The database's findings about the record. */
  issues: string[];
  /** ID of the station that replaces this one, if any, whatever its license or model. */
  redundant?: string;

  constructor({ id, kind, quality }: Pick<DatabaseStation, "id" | "kind" | "quality">) {
    const { reason, issues = [], redundant } = quality ?? {};
    const why = [reason, redundant && `replaced by ${redundant}`, ...issues].filter(Boolean);
    const notFound = kind === "current" ? "Current station not found" : "Station not found";
    super(`${notFound}: ${id} was withdrawn${why.length > 0 ? ` (${why.join("; ")})` : ""}`);
    this.name = "StationWithdrawnError";
    this.id = id;
    this.reason = reason;
    this.issues = [...issues];
    this.redundant = redundant;
  }
}

/** The record of a station `accepted` leaves out, by its ID, a former ID or its source ID. */
function withdrawnStation(db: StationDatabase, kind: DatabaseStation["kind"], query: string) {
  const station = db.byId(query) ?? db.all.find((s) => s.kind === kind && s.source.id === query);
  return station?.kind === kind && station.quality?.accepted === false ? station : undefined;
}

/**
 * The station a former id now names, among `stations`. The database keeps a
 * renamed record's earlier id (CHS's `chs-active-pass` before `chs/07527`) and
 * `byId` resolves it.
 */
function renamed<S extends DatabaseStation>(
  db: StationReferences,
  stations: S[],
  query: string,
): S | undefined {
  const id = db.byId(query)?.id;
  return id === undefined || id === query ? undefined : stations.find((s) => s.id === id);
}

/**
 * Find a specific station by its ID, source ID, or an ID the database has
 * since renamed. A station without a model, such as a CHS port, is still
 * found, and its prediction methods throw the reason. A station the database
 * has withdrawn throws a `StationWithdrawnError`.
 */
export async function findStation(query: string): Promise<StationPredictor> {
  const db = await loadStations();
  const { accepted } = db;
  tideStations ??= accepted.filter((station) => station.kind === "tide");
  const searches = [(s: Station) => s.id === query, (s: Station) => s.source.id === query];

  let found: Station | undefined = undefined;

  for (const search of searches) {
    found = tideStations.find(search);
    if (found) break;
  }

  if (!found) found = renamed(db, tideStations, query);

  if (!found) {
    const former = db.byId(query) ?? db.all.find((s) => s.kind === "tide" && s.source.id === query);
    const replacement = former?.kind === "tide" ? former.quality?.redundant : undefined;
    if (replacement)
      found = tideStations.find(
        (s) =>
          s.id === replacement &&
          hasTideModel(s) &&
          (former?.license.commercial_use !== true || s.license.commercial_use === true),
      );
  }
  if (!found) {
    const withdrawn = withdrawnStation(db, "tide", query);
    if (withdrawn) throw new StationWithdrawnError(withdrawn);
  }
  if (!found) throw new Error(`Station not found: ${query}`);
  return useTideStation(db, found);
}

/**
 * Get current events (slack and flood/ebb maxima and minima) using the nearest current
 * station to the given position. Speeds are signed knots along the flood axis.
 *
 * @example
 * ```ts
 * import { getCurrentEventsPrediction } from 'slackwater'
 *
 * const prediction = await getCurrentEventsPrediction({
 *   latitude: 48.4, // or `lat`
 *   longitude: -122.64, // or `lng` or `lon`
 *   start: new Date('2025-12-17'),
 *   end: new Date('2025-12-18'),
 * })
 * ```
 */
export async function getCurrentEventsPrediction(
  options: NearestOptions & CurrentStationEventsOptions,
) {
  return (await nearestCurrentStation(options)).getEventsPrediction(options);
}

/**
 * Get a signed current speed timeline (knots) using the nearest current
 * station to the given position.
 */
export async function getCurrentTimelinePrediction(
  options: NearestOptions & CurrentStationTimelineOptions,
) {
  return (await nearestCurrentStation(options)).getTimelinePrediction(options);
}

/**
 * Find the nearest current station to the given position that can be
 * predicted, skipping secondary depth bins.
 */
export async function nearestCurrentStation(options: NearestOptions) {
  const db = await loadStations();
  const data = db.nearest({ ...options, filter: currentFilter(db, options.filter) });
  if (!data) throw new Error(`No current stations found with options: ${JSON.stringify(options)}`);
  return useCurrent(db, ...data);
}

/**
 * Find current stations near the given position that can be predicted,
 * skipping secondary depth bins.
 * @param limit Maximum number of stations to return (default: 10)
 */
export async function currentStationsNear(options: NearOptions) {
  const db = await loadStations();
  return db
    .near({ ...options, filter: currentFilter(db, options.filter) })
    .map(([station, distance]) => useCurrent(db, station, distance));
}

/**
 * Find a specific current station by its ID, source ID, or an ID the database
 * has since renamed, including secondary depth bins (`noaa/EPT0003@11`). A station that can't be predicted is still
 * found; its prediction methods throw the reason `currentStationUnavailable`
 * gives. A station the database has withdrawn throws a `StationWithdrawnError`.
 */
export async function findCurrentStation(query: string): Promise<CurrentStationPredictor> {
  const db = await loadStations();
  currentStations ??= db.accepted.filter((station) => station.kind === "current");
  const found =
    currentStations.find((s) => s.id === query) ??
    currentStations.find((s) => s.source.id === query) ??
    renamed(db, currentStations, query);

  if (!found) {
    const withdrawn = withdrawnStation(db, "current", query);
    if (withdrawn) throw new StationWithdrawnError(withdrawn);
    throw new Error(`Current station not found: ${query}`);
  }
  return useCurrent(db, found);
}
