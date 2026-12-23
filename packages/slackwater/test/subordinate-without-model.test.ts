import { expect, test, vi } from "vitest";
import type { NearestOptions, NearOptions } from "@slackwater/database";

// The database fills a subordinate's constituents in from its reference, so a
// reference without any leaves the subordinate with offsets and no constituents.
vi.mock("@slackwater/database", async (importOriginal) => {
  const original = await importOriginal<typeof import("@slackwater/database")>();
  const db = await original.loadStations();
  const subordinate = db.accepted.find((s) => s.kind === "tide" && s.offsets)!;
  const bare = { ...subordinate, id: "test/bare", harmonic_constituents: [] };
  return {
    ...original,
    loadStations: async () => ({
      ...db,
      accepted: [...db.accepted, bare],
      byId: (id: string) => (id === bare.id ? bare : db.byId(id)),
      nearest: (options: NearestOptions) =>
        options.filter?.(bare) ? [bare, 0] : db.nearest(options),
      near: (options: NearOptions) => [
        ...(options.filter?.(bare) ? [[bare, 0]] : []),
        ...db.near(options),
      ],
    }),
  };
});

import { findStation, nearestStation, stationsNear } from "../src/index.js";

test("findStation's subordinate without constituents refuses to predict", async () => {
  const station = await findStation("test/bare");
  const start = new Date("2026-06-01T00:00:00Z");
  const end = new Date("2026-06-02T00:00:00Z");
  const reason = `${station.name} is subordinate to ${station.offsets?.reference}, which has no harmonic constituents to predict from`;

  expect(station.offsets).toBeDefined();
  expect(() => station.getExtremesPrediction({ start, end })).toThrow(reason);
  expect(() => station.getTimelinePrediction({ start, end })).toThrow(reason);
  expect(() => station.getWaterLevelAtTime({ time: start })).toThrow(reason);
});

test("location lookups skip a subordinate without constituents", async () => {
  const { latitude, longitude } = await findStation("test/bare");

  expect((await nearestStation({ latitude, longitude })).id).not.toBe("test/bare");
  const nearby = await stationsNear({ latitude, longitude, maxResults: 5 });
  expect(nearby.length).toBeGreaterThan(0);
  expect(nearby.map((s) => s.id)).not.toContain("test/bare");
});
