import { expect } from "vitest";
import {
  checkReferenceWindow,
  checkEventCoverage,
  matchTideEvents,
  type Extreme,
} from "./tide-events.ts";
import { gunzipSync } from "node:zlib";
import { readFile, mkdir } from "fs/promises";
import { checkNoaaStationCoverage, loadNoaaEvents, predictions } from "./noaa-data.ts";
import { createWriteStream } from "fs";
import { join } from "path";
import { findStation } from "slackwater";
import { loadStations } from "@slackwater/database";

const __dirname = new URL(".", import.meta.url).pathname;
const { accepted: db } = await loadStations();
const stations = db
  .filter((station) => station.kind === "tide" && station.source.url.includes("noaa.gov"))
  .map((station) => station.source.id);

// Create a directory for test cache
await mkdir(".test-cache", { recursive: true });

interface Stat {
  station: string;
  scheme: string;
  type: string;
  start_utc: string;
  end_utc: string;
  events_noaa: number;
  events_model: number;
  matched: number;
  missed: number;
  extra: number;
  med_abs_dt_min: number;
  p95_abs_dt_min: number;
  mean_dt_min: number;
  mae_dh_m: number;
  mean_dh_m: number;
  rmse_dh_m: number;
  bias_dh_m: number;
  p95_abs_dh_m: number;
}

const stats: Stat[] = [];
const MATCH_WINDOW = 3 * 60 * 60 * 1000; // 3 hours
const scheme = (process.env.SCHEME ?? "iho") as "iho" | "schureman";
const FAST = !!process.env.FAST;
const RANGE_DAYS = FAST ? 3 : 365;

console.log(
  `Testing tide predictions against ${stations.length} NOAA stations (scheme=${scheme}, days=${RANGE_DAYS})`,
);

// The quick replay uses the last three days of the December 2026 annual NOAA tables.
const quick = FAST
  ? JSON.parse(gunzipSync(await readFile(join(__dirname, "noaa-quick.json.gz"))).toString())
  : undefined;
const now = FAST ? new Date("2026-12-01T00:00:00Z") : new Date();
const endOfRange = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const skipped: string[] = [];
const unavailableQuick = new Set(["8519024-MTL", "TEC2869-MLLW", "TWC0509-MLLW"]);
for (const id of stations) {
  const station = await findStation(["noaa", id].join("/"));
  const datum = station.defaultDatum ?? "MTL";

  const key = id + "-" + datum;
  const rows = quick?.[key];
  if (FAST && !rows && !unavailableQuick.has(key))
    throw new Error(`Missing NOAA quick fixture for ${key}; refresh the pinned panel`);
  const noaaEvents = FAST
    ? rows
      ? predictions({ predictions: rows }, id)
      : undefined
    : await loadNoaaEvents(id, datum, RANGE_DAYS, endOfRange);
  if (FAST && noaaEvents)
    checkReferenceWindow(noaaEvents, endOfRange.getTime() - 3 * 86400000, endOfRange.getTime(), id);
  if (!noaaEvents) {
    const pair = `${id} (${datum})`;
    console.log(`\nNo NOAA predictions for ${pair}.`);
    skipped.push(pair);
    checkNoaaStationCoverage(stations.length - skipped.length, stations.length);
    continue;
  }

  // Get start/end dates to match NOAA data
  const start = new Date(noaaEvents[0].time - MATCH_WINDOW);
  const end = new Date(noaaEvents[noaaEvents.length - 1].time + MATCH_WINDOW);

  const highOffset = (station.offsets?.time?.high ?? 0) * 60_000;
  const lowOffset = (station.offsets?.time?.low ?? 0) * 60_000;
  const slackwaterEvents: Extreme[] = station
    .getExtremesPrediction({
      start: new Date(+start - Math.max(highOffset, lowOffset)),
      end: new Date(+end - Math.min(highOffset, lowOffset)),
      nodeCorrections: scheme,
    })
    .extremes.filter((e) => +e.time >= +start && +e.time <= +end)
    .sort((a, b) => +a.time - +b.time)
    .map((e) => ({
      time: e.time.getTime(),
      level: e.level,
      type: e.high ? "H" : "L",
    }));

  const { matched, missed, extra, dtMinutes, dhMeters } = matchTideEvents(
    noaaEvents,
    slackwaterEvents,
    MATCH_WINDOW,
  );
  const events_noaa = noaaEvents.length;
  const events_model = slackwaterEvents.length;
  checkEventCoverage(id, matched, events_noaa, events_model, 0.5);

  // Timing metrics (minutes)
  const absDt = sort(dtMinutes.map((v) => Math.abs(v)));
  const med_abs_dt_min = ntile(absDt, 0.5);
  const p95_abs_dt_min = ntile(absDt, 0.95);
  const mean_dt_min = mean(dtMinutes);

  // Height metrics (meters) at matched events
  const absDh = dhMeters.map((v) => Math.abs(v));
  const mae_dh_m = mean(absDh);
  const mean_dh_m = mean(dhMeters);
  const rmse_dh_m = Math.sqrt(dhMeters.reduce((a, b) => a + b * b, 0) / dhMeters.length);
  const bias_dh_m = mean(dhMeters);
  const p95_abs_dh_m = ntile(sort(absDh), 0.95);

  stats.push({
    station: station.source.id,
    scheme,
    type: station.type,
    start_utc: start.toISOString(),
    end_utc: end.toISOString(),
    events_noaa,
    events_model,
    matched,
    missed,
    extra,
    med_abs_dt_min,
    p95_abs_dt_min,
    mean_dt_min,
    mae_dh_m,
    mean_dh_m,
    rmse_dh_m,
    bias_dh_m,
    p95_abs_dh_m,
  });
  process.stdout.write(".");
}

console.log(
  `\nScored ${stats.length}/${stations.length} NOAA stations. No predictions: ${skipped.join(", ") || "none"}`,
);

// Write stats to file for later analysis
const summary = createWriteStream(join(__dirname, "noaa.csv"));
summary.write(
  "station,scheme,type,start_utc,end_utc,events_noaa,events_model,matched,missed,extra,med_abs_dt_min,p95_abs_dt_min,mean_dt_min,mae_dh_m,mean_dh_m,rmse_dh_m,bias_dh_m,p95_abs_dh_m\n",
);

stats.forEach((s) => {
  summary.write(
    [
      s.station,
      s.scheme,
      s.type,
      s.start_utc,
      s.end_utc,
      s.events_noaa,
      s.events_model,
      s.matched,
      s.missed,
      s.extra,
      s.med_abs_dt_min.toFixed(2),
      s.p95_abs_dt_min.toFixed(2),
      s.mean_dt_min.toFixed(2),
      s.mae_dh_m.toFixed(4),
      s.mean_dh_m.toFixed(4),
      s.rmse_dh_m.toFixed(4),
      s.bias_dh_m.toFixed(4),
      s.p95_abs_dh_m.toFixed(4),
    ].join(",") + "\n",
  );
});
summary.end();

checkNoaaStationCoverage(stats.length, stations.length);

checkEventCoverage(
  "NOAA",
  stats.reduce((sum, row) => sum + row.matched, 0),
  stats.reduce((sum, row) => sum + row.events_noaa, 0),
  stats.reduce((sum, row) => sum + row.events_model, 0),
  0.98,
);

// Baseline expectations based on current performance. The goal should be to move these toward zero over time.
const maeValues = sort(stats.map((s) => s.mae_dh_m));
const p50MAE = ntile(maeValues, 0.5);
const p90MAE = ntile(maeValues, 0.9);
const p95MAE = ntile(maeValues, 0.95);

const medAbsDtValues = sort(stats.map((s) => s.med_abs_dt_min));
const p95MedAbsDt = ntile(medAbsDtValues, 0.95);

console.log(`\n${scheme}:`, { count: stats.length, p50MAE, p90MAE, p95MAE, p95MedAbsDt });

// Baseline expectations
expect(p50MAE, "MAE p50").toBeLessThan(0.02); // 2 cm
expect(p90MAE, "MAE p90").toBeLessThan(0.025); // 2.5 cm
expect(p95MAE, "MAE p95").toBeLessThan(0.03); // 3 cm
expect(p95MedAbsDt, "Median |dt| p95 across stations").toBeLessThanOrEqual(10);

function sort(data: number[]) {
  return data.sort((a, b) => a - b);
}

function ntile(data: number[], percent: number) {
  return data[Math.floor(data.length * percent)] ?? NaN;
}

function mean(data: number[]) {
  return data.reduce((a, b) => a + b, 0) / data.length;
}
