# Engine contract

The TypeScript, Swift and Kotlin engines implement the same harmonic tide model. The fixtures in `fixtures/` define their shared numerical contract. Each language may expose an idiomatic API, but changes to the model, conventions, or shared results must update this document and the fixtures in the same pull request.

## Time

- Inputs and outputs are absolute instants. TypeScript uses `Date`; Swift uses `Foundation.Date`; Kotlin uses `java.time.Instant`.
- Fixture timestamps are ISO 8601 UTC strings ending in `Z`. Engines must not apply a local time zone during prediction.
- Constituent phase is relative to GMT. Current constituents use NOAA `majorPhaseGMT`.
- Timeline sampling floors the start and ceils the end to the requested step, including both resulting timestamps. Event searches return detected roots inside the search window; roots exactly on a bracket boundary are not guaranteed. A tide extreme or current maximum that two days' parameters put on opposite sides of midnight UTC is found once, at midnight. All three engines search each UTC day's slacks from its own midnight with that day's parameters, opening on the previous day's speed at midnight, so a slack the two days put on opposite sides of midnight is found once, at midnight; where the speed turns toward zero inside a bracket without changing sign at its ends, they also find the turn and both crossings when the turn passes zero, though not where a bracket holds more than one turn ([#362](https://github.com/openwatersio/slackwater/issues/362)) or the reversal lasts only a second or two. A harmonic station's tide extremes and current maxima do not depend on the window: once windows are widened to whole 10-minute steps, the extremes of any window are exactly those of a longer window that fall inside it ([packages/engine/docs/extremes.md](../packages/engine/docs/extremes.md)). TypeScript searches the reference window adjusted for a subordinate's time offsets, then returns the shifted turns in chronological order inside the requested window. All three engines draw a subordinate's curve between retained extremes, and use the reference's raw turning points only where those are too far apart. TypeScript's timeline decides that for the whole window, and its prepared curve for each instant, when the retained extremes within 36 hours in reference time do not surround it. Swift and Kotlin decide it for each gap over 36 hours. Timeline steps are seconds in Swift, and TypeScript uses the same unit for `timeFidelity`. TypeScript's `getWaterLevelAtTime` and prepared subordinate curve evaluate the requested instant. Swift and Kotlin's prepared subordinate curves match the first point of a one-second timeline starting at the requested instant, so the sample time is floored to a whole second.
- Swift timeline methods return an empty series when the step is invalid or the time grid is unrepresentable.
- Node corrections are recalculated through long prediction windows. Results at the fixture timestamps remain the compatibility boundary even if each port organizes that calculation differently.

## Values and coordinates

- Tide heights, tide amplitudes, fixed subordinate height offsets, and `Station.offset` are metres.
- Tide rates are metres per hour.
- Current amplitudes, mean-flow offsets, and results are knots. Positive current is flood and negative current is ebb.
- Angles, constituent phases, and current directions are degrees. Angles wrap at 360 degrees.
- Station lookup is outside the harmonic engine. The TypeScript database accepts decimal latitude and longitude, with north and east positive. The Swift and Kotlin engines accept station constants directly and have no coordinate API.

## Datums

The harmonic sum is relative to mean sea level. All low-level engines accept a bare additive offset supplied by the caller; no low-level engine resolves a named datum.

The TypeScript `useStation` wrapper resolves a requested datum as `MSL - datum` and then applies that offset to the prediction. It defaults to the station's chart datum when available and can convert the final height from metres to feet. Swift and Kotlin callers perform the same lookup and unit conversion before constructing `Station`. Swift `Station.offset` and Kotlin `Station.offsetMetres` are therefore additive values in metres, not a datum identifier.

Subordinate tide height corrections are either a ratio applied to the reference height above chart datum or a fixed value in metres. For a ratio subordinate, `useStation` predicts in the chart datum and adds `chart datum - datum` after applying the ratio, and throws if the chart datum is missing from the station's datums. Swift and Kotlin callers construct the reference `Station` with its chart-datum offset and add the same difference to the subordinate's results. TypeScript subordinate time offsets are minutes in `ExtremeOffsets`; Swift initializer offsets are `TimeInterval` values in seconds.

Subordinate current time adjustments are seconds in all low-level engines (`SubordinateCurrentOptions` and the Swift initializer). NOAA and the station database publish them in minutes; the TypeScript station layer converts. A TypeScript event's per-day search covers whole UTC days, each from its own midnight, so an event list never depends on the requested window.

The TypeScript station helpers read the database's `node_corrections`, `node_corrections_latitude` and `constituent_definitions` when available. Swift and Kotlin clients pass the same values from their database readers when constructing harmonic tide and current predictors. A subordinate's model follows the station that supplies the harmonic constants. Foreman's corrections use that station's latitude.

For yearly tide prediction, TypeScript reads `tide_nodal: "yearly"` and Swift and Kotlin pass the yearly mode when they construct the harmonic station. A subordinate’s database record carries the harmonic reference’s timing. With manually supplied TypeScript records, `useStation` takes the timing from the station first, then from its harmonic reference. Null or missing station metadata is treated as absent.

## Public API correspondence

| Capability                   | TypeScript                                                         | Swift                                                                                | Kotlin                                                          |
| ---------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Harmonic tide station        | `createTidePredictor` or `useStation`                              | `Station`                                                                            | `Station`                                                       |
| Timeline heights             | `getTimelinePrediction`                                            | `Station.heights(from:to:step:)`                                                     | `Station.heights`                                               |
| Height at one instant        | `getWaterLevelAtTime`                                              | —                                                                                    | —                                                               |
| High and low waters          | `getExtremesPrediction`                                            | `Station.extremes(from:to:)`                                                         | `Station.extremes`                                              |
| Tide rate, analytic          | —                                                                  | `Station.rates(from:to:step:)`                                                       | `Station.rates`                                                 |
| Tide rate, sampled           | `tideRates`                                                        | `[TidePoint].rates()`                                                                | `List<TidePoint>.sampledRates`                                  |
| Reading at one instant       | `readCurrent`, `readTide`                                          | `readCurrent(at:timeline:events:flood:ebb:)`, `readTide(at:heights:rates:extremes:)` | `readCurrent`, `readTide`                                       |
| Slack window around an event | `slackWindowAround`, `slackRuns`                                   | `slackWindow(_:around:threshold:)`, `slackRuns(_:events:threshold:)`                 | `slackWindowAround`, `slackRuns`                                |
| Subordinate tide station     | `ExtremeOffsets` passed to prediction                              | `SubordinateTideStation`                                                             | `SubordinateTideStation`                                        |
| Prepared subordinate heights | `subordinateCurve`, then `height`                                  | `SubordinateTideStation.curve(from:to:)`, then `height(at:)`                         | `SubordinateTideStation.curve`, then `height`                   |
| Harmonic current station     | `createCurrentPredictor` or `useCurrentStation`                    | `CurrentStation`                                                                     | `CurrentStation`                                                |
| Current speed and events     | `CurrentPredictor.getTimelinePrediction` and `getEventsPrediction` | `CurrentStation.speeds`, `slacks`, `maxima`, and `events`                            | `CurrentStation.speeds`, `slacks`, `maxima`, `events`           |
| Subordinate current station  | `createSubordinateCurrentPredictor`                                | `SubordinateStation`                                                                 | `SubordinateCurrentStation`                                     |
| Extreme ranking              | `swingRanges`, `swingHeights`, `peakRank`                          | `[TideExtreme].ranges()`, `swingHeights()`, `[Double].percentileRank(of:)`           | `List<TideExtreme>.swingHeights`, `List<Double>.percentileRank` |
| Tide-derived slack           | —                                                                  | `DerivedSlackStation`                                                                | —                                                               |

API names and return shapes do not need to match across languages. Units, signs, event kinds, and numerical results do.

Kotlin time offsets and steps are seconds. Kotlin current events crop covering UTC-day results to the requested bounds; Swift `events(from:to:)` and `slacks(from:to:)` crop them to the requested bounds widened to whole 10-minute steps; TypeScript returns the whole covering days. The harmonic current parity fixture includes events beyond its nominal end, so Kotlin compares the fixture's full event span. Kotlin harmonic tide extrema retain Swift's outward 600-second search grid. Kotlin uses TypeScript's Illinois derivative root refinement for curve parity; Swift's bisection can shift times by a fraction of a second within the shared tolerance. Kotlin current event directions are optional and present only at maxima with a published direction. Timeline points in all three engines include magnitude and optional direction; they can also carry a flag for independently known magnitude; signed major-axis speed drives extrema; full current speed drives slack windows and true-zero slack events.

Subordinate current curves in all three engines expand their event context until corrected events bracket both timeline boundaries, so a speed doesn't depend on the window requested while such events exist within the search limit. All three check `fixtures/currents-long-gap.json`, which includes two neighbouring events more than 14 hours apart. TypeScript and Swift look up to 366 days either side, then hold the nearest event's speed, or zero when there are no events. Kotlin current curves are bounded by the longest active constituent period instead; an unresolved curve from an oscillating reference fails explicitly. Non-oscillating empty event tables retain their zero curves. When a subordinate slack's next maximum is past the search, all three engines search further for it. Kotlin looks up to the longest active constituent period ahead and fails explicitly if the required phase remains unavailable. TypeScript and Swift look up to 366 days ahead and then use the slack-before-flood offset, as their standalone reductions do for a slack with no later maximum.

Subordinate tide curves in Swift and Kotlin run between the corrected retained extremes around the timeline, so a height or rate doesn't depend on the window requested. They look 15 hours either side, then 36. In the year from 2026-12-20, the longest gap between neighbouring tides at any subordinate in the station database is 21.2 hours, at `noaa/TEC4769`. Turns under the 1 cm threshold must not stand in for a tide further out, because unequal high and low corrections can turn such a pair into a large false swing. Where neighbouring retained extremes are more than 36 hours apart, as at a micro-tidal reference, both also draw the reference's raw turning points between them. Unequal corrections can still make large swings of those turns, which affects only references a caller builds with tides that far apart. Each gap is decided by its own length, and the search for raw turns widens until they surround the timeline. Swift looks up to 366 days either side, then holds the nearest turn's height. Kotlin looks up to the longest active constituent period past the 36 hours, then fails explicitly if the reference oscillates. Both check `fixtures/subordinate-tides-long-gap.json`.

## Shared edge cases

- Unknown constituent names and zero-amplitude constituents contribute nothing to the harmonic sum.
- Constituent aliases such as NOAA `NU2` resolve to the same canonical constituent as their Slackwater name.
- Angular comparisons use circular distance so values on opposite sides of 0/360 degrees can agree.
- High water is a local maximum and low water is a local minimum. Current events retain both the sign and the turning direction: a positive local high is `maxFlood`, a negative local low is `maxEbb`, a positive local low is `minFlood`, and a negative local high is `minEbb`. Minima retain their nonzero speed and do not establish slack. Readings name both minima within one second of their event, while rankings and next-maximum selection exclude them.
- Fixed subordinate corrections add to height; ratio corrections multiply height. Unequal high and low time corrections may reorder events, so results are returned in time order.
- A subordinate current reduction uses the reference's major-axis crossings, even when cross-flow means the reference has no true slack. It uses the offset for the phase of the next maximum following each crossing: slack-before-flood or slack-before-ebb. Minima keep their kind and use the time adjustment and speed ratio for their signed direction, as maxima do.
- Some current stations publish no flood or ebb direction. TypeScript takes directions as optional and leaves `direction` off events for a phase without one, because 0 would read as due north. Swift current events carry no direction. The Swift `CurrentStation` and `SubordinateStation` direction parameters are optional; callers pass nil for an unpublished bearing. Their numeric phase properties retain a zero placeholder for source compatibility, while timeline calculations preserve the missing value. Timeline points omit direction when the vector is zero or the bearing is unknown.
- Every published slack row must meet its station’s timing and speed tolerances. The six home-pass stations use a 0.75 kn minimum for their extrema checks.
- Readings reach events within one second: a slack, maximum or turn event within one second of the instant decides the state.
- A reading is undefined, nil or null when the timeline, or the rates it was given, do not cover the instant, in all three engines.
- A zero vector (magnitude at or below 1e-9) has no direction.
- In Swift and Kotlin, a nonzero point with no direction and a magnitude equal to its absolute speed is treated as one-axis unless `magnitudeIsKnown` is true. Set that flag when the full speed is known independently; predictors also set it for rotary currents with no known bearing; readings retain that speed without inventing a bearing, slack, or a comfort window from a signed-axis crossing. A zero sample with no direction is a zero vector. TypeScript treats a sample with no `magnitude` as one-axis; at an exact sample, an explicit magnitude without direction has no phase bearing.
- Percentile rank: Swift and Kotlin return nil/null only for an empty list, so a one-value list still ranks: values at or above its member rank 1.0 and values below it 0.0. TypeScript's `peakRank` is undefined with fewer than two values.
- The sampled tide rate (`tideRates`, `[TidePoint].rates()`, `sampledRates`) is a central difference over the samples given, one-sided at the ends; Swift and Kotlin also offer the analytic `Station.rates`. The two are different capabilities and are listed as such.
- Low-speed windows use full current speed and include same-direction lulls; slack events require the full vector to reach zero. Event-based runs include sampled low-speed intervals and measured extrema. An extremum at an axial sample with a bearing uses the event's speed and the sample's bearing when their speeds are nonzero and have the same sign. A conflicting sign, zero speed, repeated value, or independently known full speed keeps the original sample. A differing extremum in a locally axial segment can still supply a measured knot. `slackWindows` (TypeScript only) and the event-centred `slackWindowAround` family both interpolate the signed speed at a band crossing, so their edges agree on a sample step that holds both the reversal and the band edge.

## Cross-port parity

These gates compare Swift and Kotlin results with fixtures generated from the TypeScript workspace package.

| Area             | Comparison                              | Tolerance                                                                                                     |
| ---------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Astronomy        | Mean longitudes and node angles         | `< 1e-6°` circular difference                                                                                 |
| Node corrections | IHO `f` and `u`                         | `< 1e-6` for `f`; `< 1e-6°` for `u`                                                                           |
| Constituents     | `V0`, compound `f`, and `u`             | `< 1e-6`                                                                                                      |
| Tide timeline    | Timestamp and height                    | `< 0.5 s`; maximum height error `< 1e-6 m`                                                                    |
| Current timeline | Timestamp and signed speed              | `< 0.5 s`; maximum speed error `< 1e-6 kn`                                                                    |
| Current vector   | Magnitude and direction                 | `< 1e-6 kn`; `< 1e-5°` circular difference                                                                    |
| Current events   | Count, kind, time, and speed            | Count and kind exact; `< 60 s`; `< 0.02 kn`                                                                   |
| Tide extremes    | Count, kind, time, and height           | Count and kind exact; `< 60 s`; `< 0.02 m`                                                                    |
| Readings         | `fixtures/readings.json`                | Times `< 0.5 s`; speeds, heights, and rates `< 1e-6`; directions `< 1e-5°` circular                           |
| Definitions      | `fixtures/constituent-definitions.json` | Heights and speeds `< 1e-6`; fitted amplitudes `< 1e-6`, phases `< 1e-3°`; rejected definitions by error code |
| Foreman          | `fixtures/prediction-foreman.json`      | Heights `< 1e-6 m`; extremes count and kind exact, `< 1 s`, `< 1e-6 m`; refused names by error and line       |

## Physical accuracy

Swift and Kotlin compare tides with checked-in NOAA CO-OPS predictions. TypeScript, Swift and Kotlin compare currents with the same NOAA event tables.

| Area                           | Stations                                        | Tolerance                | Swift observed maximum |
| ------------------------------ | ----------------------------------------------- | ------------------------ | ---------------------- |
| Harmonic tides                 | Friday Harbor 9449880                           | `< 15 min`; `< 0.15 m`   | `1.3 min`; `0.008 m`   |
| Yearly harmonic tide heights   | Friday Harbor 9449880 and Boston 8443970        | `< 0.002 m` at each hour | `0.0011 m`             |
| Subordinate tides              | Nurse Channel TEC4635 and Kamalo Harbor 1613077 | `< 15 min`; `< 0.15 m`   | `1.0 min`; `0.002 m`   |
| Harmonic currents              | PUG1741                                         | `< 20 min`; `< 0.30 kn`  | `3.2 min`; `0.036 kn`  |
| Significant home-pass currents | Six Salish Sea stations, events `>= 0.75 kn`    | `< 20 min`; `< 0.35 kn`  | `2.9 min`; `0.072 kn`  |
| Subordinate currents           | PCT0236 and nine-station batch                  | `< 30 min`; `< 0.40 kn`  | `1.4 min`; `0.020 kn`  |

The current rows in the table give maximum errors for extrema. The three ports also check every published slack row in these fixtures, including those at the six home passes. Each row must match one modeled event within the station's existing time and speed tolerances. The checks reject extra modeled reversals between the first and last published events. Across 16 stations the fixtures contain 166 distinct slack rows. The three ports check station IDs, bins, event counts, and slack counts against `fixtures/currents-noaa-coverage.json`, recorded from the same NOAA tables. A true reversal matches a modeled slack. When the published peaks on both sides have the same phase, the row matches a near-zero modeled minimum of that phase. At Admiralty Inlet on June 2 at 11:24 UTC, NOAA labels a −0.10 kn ebb lull as slack. The fixtures preserve NOAA’s signed major-axis velocity in knots for every event. [NOAA CO-OPS event table for PUG1616, bin 31](https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=20260602&end_date=20260602&station=PUG1616&bin=31&product=currents_predictions&interval=max_slack&units=english&time_zone=gmt&format=json)

TypeScript also checks `fixtures/currents-vector-noaa.json` against NOAA CO-OPS `vel_type=speed_dir` output for PUG1741 bin 27 over 48 hourly samples. The gate is `< 0.15 kn` magnitude error and `< 5°` circular direction error when NOAA magnitude is at least 0.75 kn. The fixture records both NOAA source URLs; it is independent of Slackwater-generated parity values.

## What a ranking window can claim

`percentileRank` will rank anything handed to it. What the result _means_ depends on the window, and the two kinds of claim a window supports do not have the same requirement.

**A claim about level** — "the lowest low of the year", or any distance to LAT or HAT — needs the seasonal terms. Sa and Ssa raise and lower mean sea level across the year, so without them a year-long window returns two confident numbers that do not mean what the sentence would claim. Gate those on a non-zero `Sa` or `Ssa`, never on the data source.

**A claim about range** — "when does the water here run widest", "is this swing beyond normal" — does not inherently require Sa/Ssa. For a monthly span, the seasonal offset is often nearly common to the month's extrema, while the seasonal pattern primarily comes from the solar and declinational structure present in the fitted basis.

Measured over `@slackwater/database`'s NOAA harmonic sets, monthly span (highest high − lowest low) across 2026:

| Station       | has LAT/HAT | max/min span |
| ------------- | ----------- | ------------ |
| Friday Harbor | yes         | 1.43×        |
| Chignik       | **no**      | **1.24×**    |
| Portland ME   | yes         | 1.16×        |
| Winterport    | **no**      | 1.15×        |

All four peak near the solstices and trough in September, and the stations without the annual constituent are not the weaker signal. The same holds for currents, which matters more there: only 5 of 855 NOAA current reference stations carry a non-zero `Sa` or `Ssa`, but their 25-term sets carry the declination, so a seasonal _range_ question is answerable at all of them.

A consumer that gates a range claim on the annual constituent will hide it at every station fitted from a short series — every CHS on-device fit, and about a fifth of NOAA's harmonic references. slackwater-ios shipped that mistake and reverted it (openwatersio/slackwater-ios#640, #641).

## Intentional asymmetry

| Area                                                | TypeScript | Swift | Kotlin |
| --------------------------------------------------- | ---------- | ----- | ------ |
| Harmonic prediction, extremes, and node corrections | yes        | yes   | yes    |
| Foreman's node corrections in prediction            | yes        | yes   | yes    |
| Schureman's node corrections in prediction          | yes        | yes   | yes    |
| Fitting with Schureman's or Foreman's corrections   | yes        | —     | —      |
| Subordinate tide stations                           | yes        | yes   | yes    |
| Currents, including subordinate reduction           | yes        | yes   | yes    |
| Extreme ranking against a station's history         | yes        | yes   | yes    |
| Slack derived from a tide reference's lag           | —          | yes   | —      |

Asymmetric features remain outside the parity gates. They enter the shared contract when participating ports implement them and a common fixture can exercise them. `fixtures/currents-parity.json` is generated from the TypeScript engine and carries the signed current timeline and events for the Kotlin parity gate; Swift doesn't read it. `fixtures/currents-long-gap.json` carries a week of hourly speeds at a subordinate with distant events for all three: Kotlin matches it within `1e-6 kn` and Swift within `1e-4 kn`, because of the root refinement difference above, and each engine's short requests must match. `fixtures/subordinate-tides-long-gap.json` does the same for two subordinate tide stations, with heights drawn on a half-cosine between the TypeScript engine's corrected tides: Kotlin matches it within `1e-6 m` and Swift within `1e-4 m`. TypeScript doesn't read it, because its timeline follows the reference curve's shape instead. `fixtures/currents-vector.json` carries three-day magnitude and direction parity values with synthetic minor-axis constants. `fixtures/readings.json` is generated from the TypeScript readings and carries current and tide readings, slack windows and runs, flow peaks and swing ranks for the Swift and Kotlin parity gates. All three ports already share the NOAA golden current fixtures and their physical-accuracy tolerances above.
