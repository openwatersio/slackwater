import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, test, vi } from "vitest";
import { createClient, Pacer } from "./iwls.ts";
import { latType, stationListing, latOffset, publishedTurns, readChs } from "./chs-data.ts";

test("only recognizes missing stations, datums and events in valid responses", () => {
  const error = { error: "service unavailable" };
  expect(() => latType(error)).toThrow();
  expect(() => stationListing(error, "07260")).toThrow();
  expect(() => latOffset(error, "station", "LAT")).toThrow();
  expect(() => publishedTurns(error, 0, 3 * 86_400_000, "station")).toThrow();
  expect(stationListing([], "07260")).toBeUndefined();
  expect(latOffset({ id: "station", heights: [] }, "station", "LAT")).toBeUndefined();
  expect(publishedTurns([], 0, 3 * 86_400_000, "station")).toEqual([]);
});

test("requires the right station, a finite LAT and a complete ordered time series", () => {
  expect(() => stationListing([{ id: "other", code: "07100" }], "07260")).toThrow();
  expect(() =>
    latOffset({ id: "station", heights: [{ heightTypeId: "LAT", value: "0" }] }, "station", "LAT"),
  ).toThrow();
  const rows = [
    { eventDate: "1970-01-01T01:00:00Z", value: 0 },
    { eventDate: "1970-01-02T01:00:00Z", value: 1 },
    { eventDate: "1970-01-03T12:00:00Z", value: 0 },
  ];
  expect(publishedTurns(rows, 0, 3 * 86_400_000, "station")).toHaveLength(3);
  expect(() => publishedTurns(rows.slice(0, 1), 0, 3 * 86_400_000, "station")).toThrow();
  expect(() => publishedTurns(rows.toReversed(), 0, 3 * 86_400_000, "station")).toThrow();
});

const stamp = "2026-12-01";

test("replaces a cached error and rejects a non-200 station list before caching it", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chs-benchmark-"));
  try {
    const check = (data: unknown) => stationListing(data, "07260");
    const ok = vi.fn(async () => [
      { id: "station", code: "07260", timeSeries: [{ code: "wlp-hilo" }] },
    ]);
    await writeFile(
      join(dir, "chs-test-2026-12-01.json"),
      JSON.stringify({ error: "unavailable" }),
    );
    expect(await readChs("stations?code=07260", "test", stamp, check, dir, ok)).toEqual({
      id: "station",
      hasHiLo: true,
    });
    expect(await readChs("stations?code=07260", "test", stamp, check, dir, ok)).toEqual({
      id: "station",
      hasHiLo: true,
    });
    expect(ok).toHaveBeenCalledTimes(1);
    const client = createClient({
      fetch: async () => Response.json([], { status: 400 }),
      pacer: new Pacer(0),
    });
    await expect(
      readChs("stations?code=07260", "bad", stamp, check, dir, client.get),
    ).rejects.toThrow(/CHS .*07260.*HTTP 400/);
    expect(await readdir(dir)).toEqual(["chs-test-2026-12-01.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an explicit product inventory distinguishes missing hi/lo predictions from an invalid response", () => {
  const station = { code: "09756", id: "lyell" };
  expect(stationListing([{ ...station, timeSeries: [] }], "09756")).toEqual({
    id: "lyell",
    hasHiLo: false,
  });
  expect(stationListing([{ ...station, timeSeries: [{ code: "wlp" }] }], "09756")?.hasHiLo).toBe(
    false,
  );
  expect(
    stationListing([{ ...station, timeSeries: [{ code: "wlp-hilo" }] }], "09756")?.hasHiLo,
  ).toBe(true);
  for (const series of [undefined, {}, [{}], [{ code: "" }]]) {
    expect(() => stationListing([{ ...station, timeSeries: series }], "09756")).toThrow("09756");
  }
});

test("an advertised hi/lo series returning 404 fails with the station code and IWLS id", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chs-benchmark-"));
  try {
    const client = createClient({
      fetch: async () => Response.json({ message: "Not Found" }, { status: 404 }),
      pacer: new Pacer(0),
    });
    const path = "stations/iwls-id/data?time-series-code=wlp-hilo";
    await expect(
      readChs(path, "hilo-09756", stamp, (data) => data, dir, client.get),
    ).rejects.toThrow(/CHS hilo-09756 .*stations\/iwls-id\/data.*HTTP 404/);
    expect(await readdir(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a new benchmark month rechecks a station that previously had no published hi/lo product", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chs-month-"));
  try {
    const station = { id: "lyell", code: "09756" };
    const request = vi
      .fn()
      .mockResolvedValueOnce([{ ...station, timeSeries: [] }])
      .mockResolvedValueOnce([{ ...station, timeSeries: [{ code: "wlp-hilo" }] }]);
    const read = (month: string) =>
      readChs(
        "stations?code=09756",
        "station-09756",
        month,
        (data) => stationListing(data, "09756"),
        dir,
        request,
      );
    expect((await read(stamp))?.hasHiLo).toBe(false);
    expect((await read(stamp))?.hasHiLo).toBe(false);
    expect((await read("2027-01-01"))?.hasHiLo).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("does not retain an empty advertised series across attempts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chs-benchmark-"));
  try {
    const request = vi.fn(async () => []);
    const decode = (rows: unknown) => publishedTurns(rows, 0, 3 * 86_400_000, "station");
    const options = ["stations/iwls-id/data", "empty", stamp, decode, dir, request] as const;
    await writeFile(join(dir, "chs-empty-2026-12-01.json"), "[]");
    expect(await readChs(...options)).toEqual([]);
    expect(await readChs(...options)).toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(await readdir(dir)).toEqual(["chs-empty-2026-12-01.json"]);
    await expect(
      readChs("stations/iwls-id/data", "uncached", stamp, decode, dir, request),
    ).resolves.toEqual([]);
    expect(await readdir(dir)).toEqual(["chs-empty-2026-12-01.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
