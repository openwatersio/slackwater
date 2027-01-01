import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient, parseEventDate } from "./iwls.ts";
import { checkReferenceWindow } from "./tide-events.ts";

const client = createClient();
const base = "https://api-sine.dfo-mpo.gc.ca/api/v1/";

export function chsWindow(fast: boolean, now: Date) {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  // Score all seasons against the annual limits. Refresh live data monthly in both modes.
  const rangeStart = fast ? new Date("2027-01-01T00:00:00Z") : month;
  const days = 365;
  const rangeEnd = new Date(rangeStart.getTime() + days * 86_400_000);
  const stamp = month.toISOString().slice(0, 10);
  const start = rangeStart.toISOString().slice(0, 10);
  return {
    rangeStart,
    rangeEnd,
    days,
    stamp,
    seriesStamp: start === stamp ? stamp : `${start}-${stamp}`,
  };
}

export async function readChs<T>(
  path: string,
  key: string,
  stamp: string,
  decode: (data: unknown) => T,
  cacheDir = ".test-cache",
  request = client.get,
) {
  const file = join(cacheDir, `chs-${key}-${stamp}.json`);
  try {
    const cached = decode(JSON.parse(await readFile(file, "utf8")));
    if (!Array.isArray(cached) || cached.length > 0) return cached;
  } catch {
    // Only reuse responses that pass the same check as a fresh IWLS response.
  }
  try {
    const data = await request(new URL(path, base));
    const result = decode(data);
    if (!Array.isArray(result) || result.length > 0) await writeFile(file, JSON.stringify(data));
    return result;
  } catch (cause) {
    throw new Error(
      `CHS ${key} (${path}): ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
}

export function latType(data: unknown): string {
  if (!Array.isArray(data)) throw new Error("Invalid CHS height types");
  const lat = data.find((row) => row?.code === "LAT");
  if (typeof lat?.id !== "string" || !lat.id) throw new Error("CHS height-types has no LAT entry");
  return lat.id;
}

export function stationListing(data: unknown, code: string) {
  if (!Array.isArray(data) || data.length > 1)
    throw new Error(`Invalid CHS station lookup for ${code}`);
  if (!data.length) return undefined;
  const row = data[0];
  if (
    row?.code !== code ||
    typeof row.id !== "string" ||
    !row.id ||
    !Array.isArray(row.timeSeries) ||
    row.timeSeries.some(
      (series: { code?: unknown } | null) => typeof series?.code !== "string" || !series.code,
    )
  )
    throw new Error(`Invalid CHS station or time-series inventory for ${code}`);
  return {
    id: row.id as string,
    hasHiLo: row.timeSeries.some((series: { code: string }) => series.code === "wlp-hilo"),
  };
}

export function latOffset(data: unknown, id: string, type: string): number | undefined {
  if (!data || typeof data !== "object" || !("id" in data) || data.id !== id)
    throw new Error(`Invalid CHS station metadata for ${id}`);
  if (!("heights" in data)) return undefined;
  if (
    !Array.isArray(data.heights) ||
    data.heights.some((row) => typeof row?.heightTypeId !== "string" || !Number.isFinite(row.value))
  )
    throw new Error(`Invalid CHS heights for ${id}`);
  return data.heights.find((height) => height.heightTypeId === type)?.value;
}

export function publishedTurns(data: unknown, start: number, end: number, id: string) {
  if (!Array.isArray(data)) throw new Error(`Invalid CHS hi/lo response for ${id}`);
  let previous = -Infinity;
  const rows = data.map((row) => {
    const t = typeof row?.eventDate === "string" ? parseEventDate(row.eventDate) : undefined;
    if (t === undefined || !Number.isFinite(row.value) || t <= previous)
      throw new Error(`Invalid or unordered CHS hi/lo prediction for ${id}`);
    previous = t;
    return { time: t, level: Number(row.value) };
  });
  if (rows.length) checkReferenceWindow(rows, start, end, "CHS " + id);
  return rows;
}
