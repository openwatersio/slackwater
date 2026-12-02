import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkNoaaStationCoverage, loadNoaaEvents } from "./noaa-data.ts";
import {
  checkEventCoverage,
  checkReferenceWindow,
  matchTideEvents,
  type Extreme,
} from "./tide-events.ts";

const minute = 60_000;
const high = (time: number, level = 1): Extreme => ({
  time: time * minute,
  level,
  type: "H",
});
const low = (time: number, level = 0): Extreme => ({
  time: time * minute,
  level,
  type: "L",
});

test("a closer second high leaves the first high extra, even with a low between them", () => {
  expect(
    matchTideEvents([high(15), low(20)], [high(10), low(14, -1), high(16, 2)], 10 * minute),
  ).toEqual({
    matched: 2,
    extra: 1,
    missed: 0,
    dtMinutes: [1, -6],
    dhMeters: [1, -1],
  });
});

test("each turn matches once, within the window, and ties use the earlier turn", () => {
  expect(
    matchTideEvents(
      [high(0), high(10), high(11), high(12), low(100)],
      [high(-4), high(8), high(12), high(30), low(102)],
      2 * minute,
    ),
  ).toEqual({
    matched: 3,
    missed: 2,
    extra: 2,
    dtMinutes: [-2, 1, 2],
    dhMeters: [0, 0, 0],
  });
});

const end = new Date("2026-12-01T00:00:00Z");
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "noaa-test-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const path = () => join(dir, "8447386-MLLW-3d-2026-12-01.json");
const load = (request: Parameters<typeof loadNoaaEvents>[5]) =>
  loadNoaaEvents("8447386", "MLLW", 3, end, dir, request);
const good = {
  predictions: ["2026-11-28 04:17", "2026-11-29 04:17", "2026-11-30 14:17"].map((t) => ({
    t,
    v: "1.402",
    type: "H" as const,
  })),
};
const noData = {
  error: {
    message: "No Predictions data was found. Please make sure the Datum input is valid.",
  },
};
const unavailable = {
  error: { message: "Service is temporarily unavailable." },
};

test.each([noData, unavailable])(
  "refetches old error bodies and caches verified predictions",
  async (old) => {
    await writeFile(path(), JSON.stringify(old));
    const request = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => good,
    }));
    const events = good.predictions.map((p) => ({
      type: "H",
      time: Date.parse(p.t.replace(" ", "T") + ":00Z"),
      level: 1.402,
    }));
    expect(await load(request)).toEqual(events);
    expect(JSON.parse(await readFile(path(), "utf8"))).toEqual(good);
    expect(await load(request)).toEqual(events);
    expect(request).toHaveBeenCalledTimes(1);
  },
);

test("retries a NOAA no-predictions message using the same explicit UTC bounds", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => noData })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => good });
  expect(await load(request)).toHaveLength(3);
  expect(await load(request)).toHaveLength(3);
  expect(request).toHaveBeenCalledTimes(2);
  const [range, bounds] = request.mock.calls.map(([url]) => new URL(url).searchParams);
  expect(range.get("range")).toBe("72");
  expect(bounds.get("begin_date")).toBe("20261128 00:00");
  expect(bounds.get("end_date")).toBe("20261201 00:00");
  expect(bounds.has("range")).toBe(false);
  range.delete("range");
  bounds.delete("begin_date");
  expect([...bounds]).toEqual([...range]);
});

test("repeat no-predictions responses omit this window and are rechecked on the next run", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => noData })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => noData })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => good });
  expect(await load(request)).toBeUndefined();
  expect(await readdir(dir)).toEqual([]);
  expect(await load(request)).toHaveLength(3);
  expect(request).toHaveBeenCalledTimes(3);
});

test("the NOAA census floor rejects outages and empty catalogs", () => {
  expect(() => checkNoaaStationCoverage(3470, 3479)).not.toThrow();
  expect(() => checkNoaaStationCoverage(3469, 3479)).not.toThrow();
  expect(() => checkNoaaStationCoverage(3468, 3479)).toThrow("3468/3479");
  expect(() => checkNoaaStationCoverage(223, 3479)).toThrow();
  expect(() => checkNoaaStationCoverage(0, 0)).toThrow();
});

test.each(["2026-11-29T04:17", "2026-11-29 4:17", "2026-02-30 04:17", "2026-11-29 24:00", "0"])(
  "rejects a noncanonical NOAA UTC minute %s",
  async (t) => {
    const body = { predictions: [{ ...good.predictions[0], t }] };
    await expect(
      load(async () => ({ ok: true, status: 200, json: async () => body })),
    ).rejects.toThrow("invalid high/low");
    expect(await readdir(dir)).toEqual([]);
  },
);

test("preserves both turns when NOAA lists a Shark River low before an earlier high", async () => {
  const predictions = [
    { t: "2026-07-22 20:03", v: "0.179", type: "L" as const },
    { t: "2026-07-23 02:21", v: "0.838", type: "H" as const },
    { t: "2026-07-23 04:03", v: "0.574", type: "L" as const },
    { t: "2026-07-23 03:57", v: "0.838", type: "H" as const },
    { t: "2026-07-24 08:51", v: "0.553", type: "L" as const },
    { t: "2026-07-24 22:03", v: "0.087", type: "L" as const },
  ];
  const events = await loadNoaaEvents(
    "8724769",
    "MLLW",
    3,
    new Date("2026-07-25T00:00Z"),
    dir,
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({ predictions }),
    }),
  );
  expect(
    events?.map((row) => [new Date(row.time).toISOString().slice(0, 16), row.type, row.level]),
  ).toEqual(
    [0, 1, 3, 2, 4, 5].map((i) => [
      predictions[i].t.replace(" ", "T"),
      predictions[i].type,
      Number(predictions[i].v),
    ]),
  );
});

test.each(["2026-11-30 14:17", "2026-11-30 14:16"])(
  "rejects duplicate or out-of-order NOAA turns of the same kind at %s",
  async (t) => {
    const body = {
      predictions: [...good.predictions, { ...good.predictions[0], t }],
    };
    await expect(
      load(async () => ({ ok: true, status: 200, json: async () => body })),
    ).rejects.toThrow("timestamps must increase");
    expect(await readdir(dir)).toEqual([]);
  },
);

test.each([
  { status: 200, body: { ...noData, predictions: [] }, error: noData.error.message },
  { status: 429, body: noData, error: "HTTP 429" },
  { status: 503, body: good, error: "HTTP 503" },
  { status: 200, body: unavailable, error: unavailable.error.message },
  { status: 200, body: {}, error: "missing predictions" },
  { status: 200, body: { predictions: [] }, error: "missing predictions" },
  {
    status: 200,
    body: { predictions: [{ ...good.predictions[0], v: "" }] },
    error: "invalid high/low",
  },
  {
    status: 200,
    body: { predictions: [{ ...good.predictions[0], v: "2m" }] },
    error: "invalid high/low",
  },
  {
    status: 200,
    body: { predictions: [{ ...good.predictions[0], t: "unknown" }] },
    error: "invalid high/low",
  },
])("rejects $status $body without caching it", async ({ status, body, error }) => {
  await expect(
    load(async () => ({
      ok: status === 200,
      status,
      json: async () => body,
    })),
  ).rejects.toThrow("NOAA 8447386/MLLW: " + error);
  expect(await readdir(dir)).toEqual([]);
});

test("reference windows reject truncated and stale inputs in both modes", () => {
  const day = 86_400_000;
  expect(() => checkReferenceWindow([{ time: day }], 0, 365 * day, "year")).toThrow();
  expect(() => checkReferenceWindow([{ time: day }], 0, 3 * day, "quick")).toThrow();
  expect(() =>
    checkReferenceWindow([{ time: -day }, { time: day }, { time: 2 * day }], 0, 3 * day, "quick"),
  ).toThrow();
  expect(() =>
    checkReferenceWindow(
      [{ time: day }, { time: day + 60_000 }, { time: day + 120_000 }],
      0,
      3 * day,
      "quick",
    ),
  ).toThrow();
});
test("rejects a reference window with a missing interior day", () => {
  const hour = 3_600_000;
  const rows = [1, 5, 9, 13, 18, 60, 64, 68, 71].map((time) => ({ time: time * hour }));
  expect(() => checkReferenceWindow(rows, 0, 72 * hour, "NOAA")).toThrow("do not cover");
});
test("event coverage enforces both missed and extra turns, at station and provider level", () => {
  expect(() => checkEventCoverage("station", 1, 1460, 1, 0.5)).toThrow();
  expect(() => checkEventCoverage("station", 1, 1, 1460, 0.5)).toThrow();
  expect(() => checkEventCoverage("station", 1, 2, 2, 0.5)).not.toThrow();
  expect(() => checkEventCoverage("provider", 97, 100, 100, 0.98)).toThrow();
  expect(() => checkEventCoverage("provider", 98, 100, 100, 0.98)).not.toThrow();
});
test("the NOAA transport receives a deadline that covers the body", async () => {
  const abort = new AbortController();
  const timer = vi.spyOn(AbortSignal, "timeout").mockReturnValue(abort.signal);
  try {
    await expect(
      load(async (_url, { signal, timeout }) => {
        expect(timeout).toBe(300_000);
        return {
          ok: true,
          status: 200,
          json: async () => {
            abort.abort(new Error("body timed out"));
            signal.throwIfAborted();
            return good;
          },
        };
      }),
    ).rejects.toThrow("body timed out");
    expect(timer).toHaveBeenCalledWith(300_000);
    expect(await readdir(dir)).toEqual([]);
  } finally {
    timer.mockRestore();
  }
});
