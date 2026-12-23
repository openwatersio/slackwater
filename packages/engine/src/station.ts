import {
  createTidePredictor,
  type ExtremesInput,
  type TimelineInput,
  type TimeSpan,
  type Extreme,
  type TimelinePoint,
} from "./index.js";
import type { HarmonicConstituent, ExtremeOffsets } from "./harmonics/index.js";
import type { ConstituentDefinition } from "./constituents/types.js";
import type { NodeCorrections } from "./node-corrections/resolve.js";
import {
  createCurrentPredictor,
  createSubordinateCurrentPredictor,
  type CurrentEvent,
  type CurrentPoint,
  type CurrentPredictor,
  type CurrentTimelineInput,
} from "./currents.js";

export type Units = "meters" | "feet";

export type Station = {
  id: string;
  name: string;
  continent: string;
  country: string;
  region?: string;
  timezone: string;
  disclaimers?: string;
  attribution?: string;
  latitude: number;
  longitude: number;

  // Data source information
  source: {
    name: string;
    id: string;
    url: string;
  };

  datums: Record<string, number>;
  chart_datum?: string;
  type: "reference" | "subordinate";
  harmonic_constituents: HarmonicConstituent[];
  /** The constituent definitions used to analyze this station's constants. */
  constituent_definitions?: readonly ConstituentDefinition[];
  /** The corrections used to analyze this station's constants. */
  node_corrections?: NodeCorrections;
  tide_nodal?: "yearly" | null;
  /** Degrees north of the station whose constants use Foreman's corrections. */
  node_corrections_latitude?: number;
  offsets?: { reference?: string } & ExtremeOffsets;
};

export type StationPredictionOptions = {
  /** Datum to return predictions in. Defaults to the station chart datum when available. */
  datum?: string;

  /** Units for returned water levels. Defaults to 'meters'. */
  units?: Units;

  /**
   * Overrides the station's nodal correction formulas. Foreman's take the latitude of the station
   * whose constants are predicted: a subordinate's reference station.
   */
  nodeCorrections?: NodeCorrections;
};

export type StationExtremesOptions = ExtremesInput & StationPredictionOptions;
export type StationTimelineOptions = TimelineInput & StationPredictionOptions;
export type StationWaterLevelOptions = { time: Date } & StationPredictionOptions;

export type StationPrediction = {
  datum: string | undefined;
  units: Units;
  station: Station;
  distance?: number;
};

export type StationExtremesPrediction = StationPrediction & {
  extremes: Extreme[];
};

export type StationTimelinePrediction = StationPrediction & {
  timeline: TimelinePoint[];
};

export type StationWaterLevelPrediction = StationPrediction & TimelinePoint;

export type StationPredictor = Station & {
  distance?: number;
  defaultDatum?: string;
  getExtremesPrediction: (options: StationExtremesOptions) => StationExtremesPrediction;
  getTimelinePrediction: (options: StationTimelineOptions) => StationTimelinePrediction;
  getWaterLevelAtTime: (options: StationWaterLevelOptions) => StationWaterLevelPrediction;
};

export const feetPerMeter = 3.2808399;
const defaultUnits: Units = "meters";

export type UseStationOptions = {
  /**
   * The reference station a subordinate's constants come from, named by `offsets.reference`.
   * Supplies prediction metadata for a subordinate that doesn't already carry it.
   */
  reference?: Station;
};

/** Why a station's levels can't be given in `datum`, or undefined when it has a level for `datum` and for MSL. */
export function datumUnavailable(
  { id, datums }: Pick<Station, "id" | "datums">,
  datum: string,
): string | undefined {
  if (typeof datums?.[datum] !== "number")
    return `Station ${id} missing ${datum} datum. Available datums: ${Object.keys(datums).join(", ")}`;
  if (typeof datums["MSL"] !== "number")
    return `Station ${id} missing MSL datum, so predictions can't be given in ${datum}.`;
  return undefined;
}

export function useStation(
  station: Station,
  distance?: number,
  { reference }: UseStationOptions = {},
): StationPredictor {
  const { datums, harmonic_constituents } = station;
  const referenceId = station.offsets?.reference;
  const modelReference = referenceId == null ? undefined : reference;

  /** The latitude Foreman's corrections take: that of the station the constants belong to. */
  function foremanLatitude(): number {
    if (referenceId == null) return station.node_corrections_latitude ?? station.latitude;
    const latitude =
      station.node_corrections_latitude ??
      modelReference?.node_corrections_latitude ??
      modelReference?.latitude;
    if (latitude === undefined)
      throw new Error(
        `Station ${station.id} is subordinate to ${referenceId}; pass that station as options.reference for Foreman's corrections`,
      );
    return latitude;
  }

  // Use station chart datum as the default datum if available
  const defaultDatum =
    station.chart_datum && station.chart_datum in datums ? station.chart_datum : undefined;

  const hasRatioOffsets = station.offsets?.height && station.offsets.height.type !== "fixed";

  /** The offset that moves the MSL-relative harmonic sum into `datum`. */
  function mslAbove(datum: string): number {
    const unavailable = datumUnavailable(station, datum);
    if (unavailable) throw new Error(unavailable);
    return datums["MSL"] - datums[datum];
  }

  function getPredictor({ datum = defaultDatum, nodeCorrections }: StationPredictionOptions = {}) {
    if (modelReference && modelReference.id !== referenceId)
      throw new Error(
        `Station ${station.id} is subordinate to ${referenceId}, not ${modelReference.id}`,
      );
    const hasMetadata =
      station.node_corrections != null ||
      station.constituent_definitions != null ||
      station.node_corrections_latitude != null;
    const metadata = hasMetadata ? station : (modelReference ?? station);
    const corrections = nodeCorrections === undefined ? metadata.node_corrections : nodeCorrections;
    const offset = datum ? mslAbove(datum) : 0;

    // NOAA ratio offsets multiply the height above chart datum, so shift to `datum` after them.
    let base = offset;
    if (hasRatioOffsets) {
      if (!defaultDatum) {
        throw new Error(
          `Station ${station.id} missing chart datum, which its ratio height offsets apply to.`,
        );
      }
      base = mslAbove(defaultDatum);
    }

    return {
      predictor: createTidePredictor(harmonic_constituents, {
        offset: base,
        nodeCorrections: corrections,
        nodal: station.tide_nodal ?? modelReference?.tide_nodal ?? undefined,
        latitude: corrections === "foreman" ? foremanLatitude() : undefined,
        definitions: metadata.constituent_definitions,
      }),
      shift: offset - base,
    };
  }

  return {
    ...station,
    distance,
    defaultDatum,
    getExtremesPrediction({
      datum = defaultDatum,
      units = defaultUnits,
      nodeCorrections,
      ...options
    }: StationExtremesOptions) {
      const { predictor, shift } = getPredictor({ datum, nodeCorrections });
      const extremes = predictor
        .getExtremesPrediction({ ...options, offsets: station.offsets })
        .map((e) => toPreferredUnits(e, units, shift));

      return { datum, units, station, distance, extremes };
    },

    getTimelinePrediction({
      datum = defaultDatum,
      units = defaultUnits,
      nodeCorrections,
      ...options
    }: StationTimelineOptions) {
      const { predictor, shift } = getPredictor({ datum, nodeCorrections });
      const timeline = predictor
        .getTimelinePrediction({ ...options, offsets: station.offsets })
        .map((e) => toPreferredUnits(e, units, shift));

      return { datum, units, station, distance, timeline };
    },

    getWaterLevelAtTime({
      time,
      datum = defaultDatum,
      units = defaultUnits,
      nodeCorrections,
    }: StationWaterLevelOptions) {
      const { predictor, shift } = getPredictor({ datum, nodeCorrections });
      const prediction = toPreferredUnits(
        predictor.getWaterLevelAtTime({ time, offsets: station.offsets }),
        units,
        shift,
      );

      return { datum, units, station, distance, ...prediction };
    },
  };
}

/**
 * A current station's `current` block, mirroring @slackwater/database
 * `CurrentData`. Subordinate offset times are in minutes, as NOAA publishes
 * them; speeds are knots throughout.
 */
export type CurrentStationData = {
  /** Major-axis flood direction, degrees true. */
  flood_direction?: number;
  /** Ebb direction, degrees true. */
  ebb_direction?: number;
  /** Knots; the constant term added to the harmonic sum. */
  mean_flow?: number;
  /** Minor-axis harmonics in knots with Greenwich phases in degrees. */
  minor_constituents?: HarmonicConstituent[];
  /** Minor-axis constant flow in knots. */
  minor_mean_flow?: number;
  /** Major-axis azimuth in degrees true; defaults to flood_direction. */
  azimuth?: number;
  /** Subordinate currents only. Times in minutes, ratios dimensionless. */
  offsets?: {
    reference: string;
    slack_before_flood?: number;
    slack_before_ebb?: number;
    flood_time?: number;
    ebb_time?: number;
    flood_speed_ratio?: number;
    ebb_speed_ratio?: number;
  };
};

export type CurrentStation = Station & {
  kind: "current";
  current?: CurrentStationData;
};

export type CurrentStationPredictionOptions = {
  /**
   * Overrides the station's nodal correction formulas. Foreman's take the latitude of the
   * station whose constants are predicted: a subordinate's reference station.
   */
  nodeCorrections?: NodeCorrections;
};

export type CurrentStationEventsOptions = TimeSpan & CurrentStationPredictionOptions;
export type CurrentStationTimelineOptions = CurrentTimelineInput & CurrentStationPredictionOptions;

export type CurrentStationPrediction = {
  station: CurrentStation;
  distance?: number;
};

export type CurrentStationEventsPrediction = CurrentStationPrediction & {
  events: CurrentEvent[];
};

export type CurrentStationTimelinePrediction = CurrentStationPrediction & {
  timeline: CurrentPoint[];
};

export type CurrentStationPredictor = CurrentStation & {
  distance?: number;
  getEventsPrediction: (options: CurrentStationEventsOptions) => CurrentStationEventsPrediction;
  /** Major-axis events for subordinate reduction, including crossings that are not true slack. */
  getAxisEventsForReduction: (
    options: CurrentStationEventsOptions,
  ) => CurrentStationEventsPrediction;
  getTimelinePrediction: (
    options: CurrentStationTimelineOptions,
  ) => CurrentStationTimelinePrediction;
};

export type UseCurrentStationOptions = {
  /**
   * The resolved reference station for a subordinate — the station named by
   * `current.offsets.reference`. Station lookup is outside the engine, so the
   * caller resolves the id.
   */
  reference?: CurrentStation;
  distance?: number;
};

/**
 * Wrap a database current station in a predictor. Speeds are signed knots
 * along the flood axis — no datums and no unit conversion. A station with its
 * own harmonic constituents is predicted harmonically even when it also lists
 * offsets; the subordinate reduction applies only when the constituents are
 * empty.
 */
export function useCurrentStation(
  station: CurrentStation,
  { reference, distance }: UseCurrentStationOptions = {},
): CurrentStationPredictor {
  function harmonic(s: CurrentStation, nodeCorrections = s.node_corrections) {
    if (s.harmonic_constituents.length === 0) return undefined;
    return createCurrentPredictor(s.harmonic_constituents, {
      floodDirection: s.current?.flood_direction,
      ebbDirection: s.current?.ebb_direction,
      meanFlow: s.current?.mean_flow ?? 0,
      minorConstituents: s.current?.minor_constituents ?? undefined,
      minorMeanFlow: s.current?.minor_mean_flow ?? 0,
      azimuth: s.current?.azimuth ?? undefined,
      nodeCorrections,
      latitude:
        nodeCorrections === "foreman" ? (s.node_corrections_latitude ?? s.latitude) : undefined,
      definitions: s.constituent_definitions,
    });
  }

  function getPredictor(nodeCorrections?: NodeCorrections): CurrentPredictor {
    const own = harmonic(station, nodeCorrections);
    if (own) return own;

    const offsets = station.current?.offsets;
    if (!offsets) {
      throw new Error(
        `Current station ${station.id} has neither harmonic constituents nor subordinate offsets`,
      );
    }
    if (!reference) {
      throw new Error(
        `Current station ${station.id} is subordinate to ${offsets.reference}; pass that station as options.reference`,
      );
    }
    if (reference.id !== offsets.reference)
      throw new Error(
        `Current station ${station.id} is subordinate to ${offsets.reference}, not ${reference.id}`,
      );
    const ref = harmonic(reference, nodeCorrections);
    if (!ref) {
      throw new Error(`Reference station ${reference.id} has no harmonic constituents`);
    }

    // Database offset times are minutes; the predictor takes seconds.
    return createSubordinateCurrentPredictor(ref, {
      slackBeforeFloodOffset: (offsets.slack_before_flood ?? 0) * 60,
      slackBeforeEbbOffset: (offsets.slack_before_ebb ?? 0) * 60,
      floodTimeOffset: (offsets.flood_time ?? 0) * 60,
      ebbTimeOffset: (offsets.ebb_time ?? 0) * 60,
      floodSpeedRatio: offsets.flood_speed_ratio ?? 1,
      ebbSpeedRatio: offsets.ebb_speed_ratio ?? 1,
      floodDirection: station.current?.flood_direction,
      ebbDirection: station.current?.ebb_direction,
    });
  }

  return {
    ...station,
    distance,

    getEventsPrediction({ nodeCorrections, ...options }: CurrentStationEventsOptions) {
      const events = getPredictor(nodeCorrections).getEventsPrediction(options);
      return { station, distance, events };
    },

    getAxisEventsForReduction({ nodeCorrections, ...options }: CurrentStationEventsOptions) {
      const predictor = getPredictor(nodeCorrections);
      const events = (predictor.getAxisEventsForReduction ?? predictor.getEventsPrediction).call(
        predictor,
        options,
      );
      return { station, distance, events };
    },

    getTimelinePrediction({ nodeCorrections, ...options }: CurrentStationTimelineOptions) {
      const timeline = getPredictor(nodeCorrections).getTimelinePrediction(options);
      return { station, distance, timeline };
    },
  };
}

function toPreferredUnits<T extends { level: number }>(
  prediction: T,
  units: Units,
  shift: number,
): T {
  let level = prediction.level + shift;
  if (units === "feet") level *= feetPerMeter;
  else if (units !== "meters") throw new Error(`Unsupported units: ${units}`);
  return { ...prediction, level };
}
