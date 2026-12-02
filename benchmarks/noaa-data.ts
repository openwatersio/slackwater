import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import createFetch from "make-fetch-happen";
import { checkReferenceWindow, type Extreme } from "./tide-events.ts";

const fetch = createFetch.defaults({ retry: 10 });
const noData = "No Predictions data was found. Please make sure the Datum input is valid.";

export function checkNoaaStationCoverage(available: number, total: number) {
  if (total === 0 || available < Math.ceil(0.997 * total)) {
    throw new Error(`NOAA station coverage: ${available}/${total} available (minimum 99.7%)`);
  }
}

interface NoaaResponse {
  error?: { message?: string };
  predictions?: { t: string; v: string; type: "H" | "L" }[];
}

export function predictions(data: NoaaResponse | null, pair: string): Extreme[] | undefined {
  if (data?.error?.message === noData && !("predictions" in data)) return undefined;
  if (data?.error || !Array.isArray(data?.predictions) || !data.predictions.length) {
    throw new Error(`NOAA ${pair}: ${data?.error?.message ?? "missing predictions"}`);
  }

  const previous = { H: -Infinity, L: -Infinity };
  const events = data.predictions.map((row) => {
    const stamp = typeof row?.t === "string" ? row.t.replace(" ", "T") : "";
    const time = Date.parse(stamp + ":00Z");
    const level = Number(row?.v);
    if (
      !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 16).replace("T", " ") !== row.t ||
      typeof row?.v !== "string" ||
      !row.v.trim() ||
      !Number.isFinite(level) ||
      (row.type !== "H" && row.type !== "L")
    )
      throw new Error(`NOAA ${pair}: invalid high/low prediction`);
    if (time <= previous[row.type])
      throw new Error(`NOAA ${pair}: ${row.type} timestamps must increase at ${row.t}`);
    previous[row.type] = time;
    return { time, level, type: row.type };
  });
  // NOAA can list a subordinate low before a high with an earlier timestamp.
  // Keep both published turns and use their actual times for the scoring window.
  return events.sort((a, b) => a.time - b.time);
}

export function checkNoaaWindow(events: Extreme[], start: number, end: number, label: string) {
  checkReferenceWindow(events, start, end, label);
  const day = 86_400_000;
  const dates = new Set(events.map(({ time }) => Math.floor(time / day)));
  for (let date = Math.floor(start / day); date < end / day; date++) {
    if (!dates.has(date))
      throw new Error(
        `${label}: no reference turns on ${new Date(date * day).toISOString().slice(0, 10)}`,
      );
  }
}

export async function loadNoaaEvents(
  station: string,
  datum: string,
  days: number,
  end: Date,
  cacheDir = ".test-cache",
  request: (
    url: string,
    options: { signal: AbortSignal; timeout: number },
  ) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<NoaaResponse>;
  }> = fetch,
) {
  const pair = `${station}/${datum}`;
  const stamp = end.toISOString().slice(0, 10);
  const start = end.getTime() - days * 86_400_000;
  const path = join(cacheDir, `${station}-${datum}-${days}d-${stamp}.json`);
  function decode(data: NoaaResponse) {
    const events = predictions(data, pair);
    if (events) checkNoaaWindow(events, start, end.getTime(), "NOAA " + pair);
    return events;
  }
  try {
    const events = decode(JSON.parse(await readFile(path, "utf8")));
    if (events) return events;
  } catch {
    // Older caches also contain API errors. Only reuse valid predictions.
  }

  const url = new URL("https://api.tidesandcurrents.noaa.gov/api/prod/datagetter");
  url.search = new URLSearchParams({
    datum,
    station,
    range: String(days * 24),
    end_date: stamp.replaceAll("-", "") + " 00:00",
    product: "predictions",
    time_zone: "gmt",
    units: "metric",
    format: "json",
    interval: "hilo",
  }).toString();

  async function fetchEvents() {
    const response = await request(url.toString(), {
      signal: AbortSignal.timeout(300_000),
      timeout: 300_000,
    });
    if (!response.ok || response.status !== 200)
      throw new Error(`NOAA ${pair}: HTTP ${response.status}`);
    const data = await response.json();
    const events = decode(data);
    if (events) await writeFile(path, JSON.stringify(data));
    return events;
  }

  const events = await fetchEvents();
  if (events) return events;
  // NOAA can return no data for range + end but serve the same window by date.
  await setTimeout(1000);
  url.searchParams.delete("range");
  url.searchParams.set(
    "begin_date",
    new Date(start).toISOString().slice(0, 10).replaceAll("-", "") + " 00:00",
  );
  return fetchEvents();
}
