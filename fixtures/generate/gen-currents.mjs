// Generate the currents parity fixture from the Slackwater JS reference
// (@slackwater/engine). Slackwater is the oracle: the Swift engine can gate
// against these values with the tide-parity tolerances in docs/CONTRACT.md.
// Constituents come from the NOAA golden fixtures so the parity set exercises
// a real station (PUG1741 harmonic; PCT0236's reduction off SFB1201), except
// the long-gap case, whose station comes from @slackwater/database.
// Usage: node fixtures/generate/gen-currents.mjs [--check]
import { loadStations } from "@slackwater/database";
import { createCurrentPredictor, createSubordinateCurrentPredictor } from "@slackwater/engine";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { writeJSON } from "./write.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => JSON.parse(readFileSync(join(FIX, name), "utf8"));
const iso = (d) => d.toISOString();

const start = new Date("2026-06-01T00:00:00Z");
const end = new Date("2026-06-03T00:00:00Z");
const span = { start, end };

const harmonic = read("currents-golden-harmonic.json");
const station = createCurrentPredictor(harmonic.constituents, {
  floodDirection: harmonic.floodDirection,
  ebbDirection: harmonic.ebbDirection,
  meanFlow: harmonic.offset,
});

const subordinate = read("currents-golden-subordinate.json");
const reference = createCurrentPredictor(subordinate.refConstituents, {
  floodDirection: subordinate.refFloodDirection,
  ebbDirection: subordinate.refEbbDirection,
  meanFlow: subordinate.refOffset,
});
const offsets = {
  slackBeforeFloodOffset: subordinate.slackBeforeFloodOffset,
  slackBeforeEbbOffset: subordinate.slackBeforeEbbOffset,
  floodTimeOffset: subordinate.floodTimeOffset,
  ebbTimeOffset: subordinate.ebbTimeOffset,
  floodSpeedRatio: subordinate.floodSpeedRatio,
  ebbSpeedRatio: subordinate.ebbSpeedRatio,
  floodDirection: subordinate.floodDirection,
  ebbDirection: subordinate.ebbDirection,
};
const reduced = createSubordinateCurrentPredictor(reference, offsets);

const timeline = (predictor) =>
  predictor
    .getTimelinePrediction(span)
    .map(({ time, speed }) => ({ time: iso(time), speed }));
const events = (predictor) =>
  predictor
    .getEventsPrediction(span)
    .map(({ time, speed, kind }) => ({ time: iso(time), speed, kind }));

writeJSON(join(FIX, "currents-parity.json"), {
  note: "Slackwater (TS) current predictions. Timeline 48h @ 600s, signed knots along the flood axis; events per UTC day. Subordinate offsets in seconds.",
  start: iso(start),
  end: iso(end),
  harmonic: {
    station: harmonic.station,
    floodDirection: harmonic.floodDirection,
    ebbDirection: harmonic.ebbDirection,
    offset: harmonic.offset,
    constituents: harmonic.constituents,
    timeline: timeline(station),
    events: events(station),
  },
  subordinate: {
    sub: subordinate.sub,
    reference: {
      floodDirection: subordinate.refFloodDirection,
      ebbDirection: subordinate.refEbbDirection,
      offset: subordinate.refOffset,
      constituents: subordinate.refConstituents,
    },
    ...offsets,
    timeline: timeline(reduced),
    events: events(reduced),
  },
});

const vectorInputs = {
  constituents: harmonic.constituents,
  minorConstituents: [
    { name: "M2", amplitude: 0.7, phase: 90 },
    { name: "K1", amplitude: 0.2, phase: 210 },
  ],
  meanFlow: 0.3,
  minorMeanFlow: -0.15,
  floodDirection: 20,
  ebbDirection: 205,
  azimuth: 350,
};
const { floodDirection: _flood, ebbDirection: _ebb, azimuth: _azimuth, ...unknownInputs } = vectorInputs;
const vectorSpan = { start, end: new Date("2026-06-04T00:00:00Z"), timeFidelity: 10800 };
writeJSON(join(FIX, "currents-vector.json"), {
  note: "Synthetic minor-axis constants with PUG1741 major harmonics; TS parity over three days, not NOAA vector predictions. Positive minor flow is 90 degrees clockwise from azimuth.",
  start: iso(vectorSpan.start),
  end: iso(vectorSpan.end),
  timeFidelity: vectorSpan.timeFidelity,
  ...vectorInputs,
  timeline: createCurrentPredictor(vectorInputs.constituents, vectorInputs)
    .getTimelinePrediction(vectorSpan)
    .map(({ time, speed, magnitude, direction }) => ({ time: iso(time), speed, magnitude, direction })),
  unknownTimeline: createCurrentPredictor(unknownInputs.constituents, unknownInputs)
    .getTimelinePrediction(vectorSpan)
    .map(({ time, speed, magnitude, direction, magnitudeIsKnown }) => ({ time: iso(time), speed, magnitude, direction, magnitudeIsKnown }))
});

// Caillou Boca, Louisiana: its events can be more than 14 hours apart, so a short
// request has to search a long way for the events its curve runs between.
const { accepted } = await loadStations();
const gulf = accepted.find((s) => s.id === "noaa/ACT8811");
if (!gulf) throw new Error("noaa/ACT8811 is not in the station database");
const gulfReference = accepted.find((s) => s.id === gulf.current.offsets.reference);
// The database stores 32-bit floats; keep the precision NOAA publishes.
const round = (value) => Number(value.toPrecision(6));
const gulfConstituents = gulfReference.harmonic_constituents
  .filter((c) => c.amplitude !== 0)
  .map((c) => ({ name: c.name, amplitude: round(c.amplitude), phase: round(c.phase) }));
const gulfOffsets = {
  slackBeforeFloodOffset: gulf.current.offsets.slack_before_flood * 60,
  slackBeforeEbbOffset: gulf.current.offsets.slack_before_ebb * 60,
  floodTimeOffset: gulf.current.offsets.flood_time * 60,
  ebbTimeOffset: gulf.current.offsets.ebb_time * 60,
  floodSpeedRatio: round(gulf.current.offsets.flood_speed_ratio),
  ebbSpeedRatio: round(gulf.current.offsets.ebb_speed_ratio),
  floodDirection: gulf.current.flood_direction,
  ebbDirection: gulf.current.ebb_direction,
};
const gulfMean = round(gulfReference.current.mean_flow);
const long = { start: new Date("2026-12-18T00:00:00Z"), end: new Date("2026-12-25T00:00:00Z") };
const gulfStation = createSubordinateCurrentPredictor(
  createCurrentPredictor(gulfConstituents, { meanFlow: gulfMean }),
  gulfOffsets,
);
const gulfTimes = gulfStation.getEventsPrediction(long).map((e) => e.time.getTime());
const longestGap = Math.max(...gulfTimes.slice(1).map((t, i) => t - gulfTimes[i]));
if (longestGap < 14 * 3600_000)
  throw new Error("This week at noaa/ACT8811 no longer has a 14-hour gap; choose one that does");
writeJSON(join(FIX, "currents-long-gap.json"), {
  note: "Signed speeds in knots, hourly, from one 7-day TS request at a subordinate whose events can be over 14 hours apart. A shortWindow-second request starting at any of these times must give the same speed. Offsets in seconds.",
  station: gulf.id,
  start: iso(long.start),
  end: iso(long.end),
  timeFidelity: 3600,
  shortWindow: 1800,
  reference: {
    station: gulfReference.id,
    floodDirection: gulfReference.current.flood_direction,
    ebbDirection: gulfReference.current.ebb_direction,
    offset: gulfMean,
    constituents: gulfConstituents,
  },
  ...gulfOffsets,
  timeline: gulfStation
    .getTimelinePrediction({ ...long, timeFidelity: 3600 })
    .map(({ time, speed }) => ({ time: iso(time), speed })),
});
