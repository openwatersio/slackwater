# Slackwater for Swift

The open, offline tide & current engine behind **Slackwater** — *Offline Tides & Currents*.

Tide prediction is deterministic astronomy, not a live feed. Given a station's harmonic
constituents you can compute heights and the high/low turns for any minute, years ahead,
with **zero network**. The `SlackwaterKit` product is a pure-Swift harmonic engine that does exactly that.

The separate [`SlackwaterIWLS`](Sources/SlackwaterIWLS) product fetches CHS inputs directly on a user's device. It follows the shared [fetching contract](../docs/iwls-fetch.md) and has no dependency on the prediction engine. Pass `try IwlsSampleGrid(sampleMinutes: ChsTideFit.sampleMinutes)` (or `ChsCurrentFit.sampleMinutes` for currents) to the client's `series` call. Supported steps are 1, 3, 5, 15, and 60 minutes; the default is 15. `IwlsChunkCacheEntry` validates full-week endpoints and grid identity, allows interior gaps, and expires successfully empty weeks after 24 hours. Weeks with both endpoints and valid samples can be reused indefinitely. Configure `IwlsChunkCache(directory:)` on the client for persistent fetch-through caching; the module owns storage, migration, synchronization, and backup exclusion. The application chooses the directory and requests station cleanup or reset.

**It's all open — the engine MIT, the app GPL v3.** If you sail somewhere our numbers are
off, read the code, check it against your home waters, and send a fix.

## Status

- **Tides** — validated against the Slackwater reference (floating-point agreement across every
  layer) and NOAA's own published predictions (**Friday Harbor: max 1.3 min / 0.8 cm**).
  Subordinate stations reduce from their reference within **1.0 min / 0.2 cm** of NOAA
  (Nurse Channel, ratio; Kamalo Harbor, fixed). See [Physical accuracy](../docs/CONTRACT.md#physical-accuracy) in the engine contract for the current maxima.
- **Currents** — US NOAA current stations (harmonic + subordinate), constituents sourced
  straight from NOAA CO-OPS, computed offline. Validated against NOAA's own current
  predictions: **PUG1741 (Bellingham Channel) 3.2 min / 0.036 kn**, subordinate reduction
  **1.4 min / 0.020 kn**, and the Salish Sea passes (Deception Pass, Rosario, San Juan
  Channel, Turn Point, Admiralty, Race Rocks) directly. See
  [Physical accuracy](../docs/CONTRACT.md#physical-accuracy) in the engine contract for the current maxima.

## Use

### Tides

```swift
import SlackwaterKit

let station = Station(
    constituents: [HarmonicConstituent(name: "M2", amplitude: 0.96, phase: 128) /* … */],
    offset: 1.387  // datum offset (e.g. MSL → MLLW), optional
)
let heights  = station.heights(from: start, to: end, step: 600)   // [TidePoint]
let extremes = station.extremes(from: start, to: end)             // [TideExtreme] high/low

// A subordinate station has no constituents: NOAA time and height corrections
// against a reference's highs and lows, with a half-cosine curve between.
let sub = SubordinateTideStation(
    reference: station,
    highTimeOffset: 0, lowTimeOffset: 10 * 60,       // seconds
    height: .ratio(high: 0.79, low: 1.11)            // or .fixed(high:low:) in metres
)
sub.heights(from: start, to: end); sub.extremes(from: start, to: end); sub.rates(from: start, to: end)
let curve = try sub.curve(from: start, to: end)
let height = try curve.height(at: selected)
```

Subordinate heights and rates run between the tides around the window, however short it is, and draw the reference's turns under 1 cm only between tides more than 36 hours apart. Prepare the curve once per loaded window for repeated height readings in metres. The height matches the first point of a one-second `heights` request starting at `selected`, which floors the sample time to a whole second. Prepare the curve with the first and last plotted sample times if the chart uses a snapped timeline. Both endpoints are included. An invalid window or a selection outside it throws `SubordinateTideCurveError`. Preparation searches the entire window synchronously. Timeline methods return an empty series when the step is invalid or the time grid is unrepresentable.

Harmonic constants come from public sources — NOAA (public domain, bundled) and, online,
CHS/IWLS for Canadian waters.

Clients can construct `TidePoint(time:height:)`, `TideRatePoint(time:rate:)`, and `TideExtreme(time:height:kind:)` from downloaded predictions for their own sampled-data views. Heights are in meters and rates are in meters per hour; interpolation, event detection, and coverage checks belong to the client.

### Currents

Signed major-axis velocity (knots), plus slack / max-flood / max-ebb / min-flood / min-ebb events. The engine
carries no station catalog — supply the constants and build a station:

```swift
import SlackwaterKit

let dp = CurrentStation(
    constituents: [HarmonicConstituent(name: "M2", amplitude: 5.21, phase: 241.2) /* … */],
    floodDirection: 92.9,   // NOAA `azi`
    ebbDirection: 272.9,
    offset: -0.62           // NOAA `majorMeanSpeed` (mean flow), optional
)
let speeds = dp.speeds(from: start, to: end)   // [CurrentPoint], signed knots (+flood / -ebb)
let slacks = dp.slacks(from: start, to: end)   // slack water (velocity value-zeros)
let maxima = dp.maxima(from: start, to: end)   // true maximum flood / maximum ebb speeds
```

`CurrentPoint.speed` is signed major-axis velocity. Every point also has `magnitude` in knots and optional `direction` in degrees true, normalized to `[0, 360)`. For vector predictions, supply `minorConstituents`, `minorMeanFlow` (default 0), and `azimuth` (default `floodDirection`) to `CurrentStation`. Minor amplitudes are knots and phases are NOAA `minorPhaseGMT` degrees; positive minor flow is 90 degrees clockwise from the major axis. A nonzero minor mean flow enables vector prediction even without minor harmonics.

```swift
let rotary = CurrentStation(constituents: major, floodDirection: 20, ebbDirection: 205,
    minorConstituents: minor, minorMeanFlow: -0.15, azimuth: 350)
let vectors = rotary.speeds(from: start, to: end)
```

`CurrentStation` and `SubordinateStation` accept optional flood and ebb bearings. Pass `nil` for unknown bearings instead of substituting zero. Their existing `floodDirection` and `ebbDirection` properties remain `Double` with a zero placeholder when missing; use the optional timeline `direction` to display a bearing. Empty or ineffective minor constituents without mean cross-flow use the one-axis fallback. Without minor-axis data, magnitude is `abs(speed)` and direction is the published flood or ebb bearing. A zero vector has no direction. At a rotary current’s major-axis crossing, slack requires a minor-axis speed below 1e-7 kn in magnitude. Extrema use the major axis; windows use full current speed. `CurrentPoint(time:speed:)` defaults to absolute speed and no direction for caller-synthesized series. For an independently measured full speed with an unknown direction, pass `magnitudeIsKnown: true` to avoid substituting a phase bearing or inventing slack.

`maxima(from:to:)` returns true flood and ebb maxima only. `events(from:to:)` also retains `.minFlood` and `.minEbb`, lulls that do not reverse, as curve knots. Use `kind.isMaximum` to select peaks and `maxSpeeds` to rank only maxima. `events(from:to:)` and `slacks(from:to:)` return the `eventsByDay(from:to:)` events inside the window, widened to whole 10-minute steps, so an event's time does not depend on the window asked for. Each UTC day's slacks are searched from its own midnight, so a slack at midnight is listed once, and a current that barely reverses keeps both of its slacks, unless its speed turns more than once between two of the search's sample points ([#362](https://github.com/openwatersio/slackwater/issues/362)).

Subordinate stations (`SubordinateStation`) warp a reference station's events by NOAA's
two-slack / speed-ratio offsets. `speeds(from:to:step:)` draws a half-cosine through those
events, on the same timeline as a harmonic station's — NOAA publishes no curve for a
subordinate, so it is a drawing of the table, not a prediction between its rows.

Subordinate timeline points use absolute speed for magnitude and the subordinate's own flood or ebb direction. When sharing a reference event scan across subordinate reductions, use `axisEventsForReduction(from:to:)`; its axis crossings are reduction inputs and must not be presented as slack events at the reference station. Search past the end of your window, to at least the first maximum after its last slack: a slack with no later maximum in the list takes the slack-before-flood offset, which is wrong if ebb follows. To sample a speed with `SubordinateStation.speed(at:along:)`, hold events on both sides of the instant: neighbours can be over 14 hours apart, and past the last one held the speed stays flat.

Before adopting timeline directions, callers that used `metadata.floodDirection ?? 0` or `metadata.ebbDirection ?? 0` must pass the optional metadata values directly to the station initializer. Zero is a valid north bearing, so the engine cannot identify a substituted zero as missing data.

### Readings

A reading names what the water is doing at one instant, from a series and its events. They port the readings in [`@slackwater/engine`](../packages/engine), and `fixtures/readings.json` holds TypeScript, Swift and Kotlin to the same answers.

```swift
let speeds = dp.speeds(from: start, to: end)
let events = dp.events(from: start, to: end)
if let now = readCurrent(at: Date(), timeline: speeds, events: events, flood: 92.9, ebb: 272.9) {
    print(now.state, now.speed, now.magnitude, now.direction.map(compassPoint) ?? "no set")
}
let runs = slackRuns(speeds, events: events, threshold: defaultSlackThreshold)  // [SlackWindow], merged
```

`readCurrent` reads `.slack` within one second of a slack event and `.maxFlood`, `.maxEbb`, `.minFlood` or `.minEbb` within one second of an extremum; otherwise the sign of the speed gives `.flooding` or `.ebbing`. `speeds.vector(at:flood:ebb:)` interpolates the full vector through bearings, so a set turning through north stays north and opposing flows cancel. A zero vector has no direction. A point with no `direction` whose `magnitude` is `abs(speed)`, as `CurrentPoint(time:speed:)` builds, is a one-axis sample unless `magnitudeIsKnown` is true: it takes the `flood` or `ebb` bearing for its sign, and the two need not be reciprocal. `slackWindow(_:around:threshold:)` returns the full-speed window containing a time, and `slackRuns` merges touching windows. Pass both samples and events to `currentWindows` for low-speed windows and their `slackTimes`. Scalar samples alone can miss a reversal between samples. A slack without a measured window remains a zero-width run; minima do not become slack events. A threshold at or below zero produces only zero-width slack runs.

```swift
let heights = station.heights(from: start, to: end)
let rates = heights.rates()                               // sampled central difference, metres per hour
let extremes = station.extremes(from: start, to: end)
if let tide = readTide(at: Date(), heights: heights, rates: rates, extremes: extremes) {
    print(tide.state, tide.height, tide.rising, tide.rate)
}
let peaks = flowPeaks(rates, floor: 0.6)                  // each rise and fall's fastest sample
let swings = extremes.swingHeights()                      // each rise and fall's height
let rank = swings.percentileRank(of: swings.last ?? 0)
```

`readTide` reads `.high` or `.low` at the turn's own height within one second of an extreme, otherwise `.rising` or `.falling` toward the next extreme, and by the sign of the rate after the last one. `[TidePoint].rates()` is a sampled difference over the heights you pass; `Station.rates(from:to:step:)` is the analytic derivative. Readings return `nil` outside the series. Floors and thresholds are yours to choose; only `defaultSlackThreshold` (0.5 kn) ships as a default.

### Harmonic fitting

`fit(samples:constituents:)` fits an offset and a fixed list of constituents to heights or signed current velocities. Available on macOS 13, iOS 16, and watchOS 9.

```swift
let fitted = try fit(samples: samples, constituents: ["M2", "S2", "K1", "O1"])
let station = Station(constituents: fitted.constituents, offset: fitted.offset)
```

Samples are `HarmonicSample(time:value:)`, finite and ordered by time, with at least `max(2, 1 + 2 * constituents.count)` entries spanning a positive duration. Repeated timestamps retain their weight, including overlapping fetch boundaries. Unknown names, duplicate aliases, and rank-deficient bases throw `HarmonicFitError`. The fit uses Accelerate QR least squares with equilibrium arguments and IHO nodal corrections evaluated at every sample. `rms` measures training residuals; `unseparable` reports Rayleigh pairs without dropping them. Callers choose the basis and validate on held-out samples. CHS tide ports use `ChsTideFit`: `ChsTideFit.days` of samples on a `ChsTideFit.sampleMinutes` grid, fitted with `ChsTideFit.basis`, the same recipe `@slackwater/engine` and the Kotlin engine export. [CHS tide fit validation](../docs/validation/chs-tides.md) records how it scores. CHS current gates use `ChsCurrentFit`: `ChsCurrentFit.project(speeds:directions:floodDirection:)` turns `wcsp1` speed and `wcdp1` direction into signed flood-axis velocity, fitted with `ChsCurrentFit.basis` over one of `ChsCurrentFit.days`. `ChsCurrentFit.stamp` identifies the recipe and is checked against `fixtures/chs-current-golden.json`. It changes when a basis line's nodal corrections move by 1e-4 in amplitude factor or 0.01° in phase, or when a change moves the golden gate's predicted velocity by 1e-4 kn or more, a slack or peak by 30 seconds or more, or a peak's speed by 0.001 kn or more; store it with each fitted model. [CHS current fit validation](../docs/validation/chs-currents.md) records how it scores.

The synthetic inputs in `fixtures/harmonic-fit.json` cover 60- and 210-day windows and retain the frozen CHS fitter outputs for historical comparison. The current shared oracle is `fixtures/harmonic-fit-parity.json`, generated independently with SVD and per-sample astronomy by `node fixtures/generate/gen-fit.mjs`. Swift, [`@slackwater/engine`](../packages/engine#harmonic-fitting) and the [Kotlin engine](../kotlin/README.md#fit) check coefficients, offset, RMS, Rayleigh warnings, and the same invalid-input fixtures. No CHS observations are included.

### Constituent definitions

A harmonic constant only means something under the definition it was analyzed with. To predict or fit a line the catalog doesn't have, or defines differently, pass `ConstituentDefinition`s to `Station(constituents:offset:definitions:)`, `CurrentStation(constituents:…:definitions:)` or `fit(samples:constituents:definitions:)`. See the [catalog definition fields](../packages/engine/README.md#catalog-definitions). Swift treats canonically equivalent Unicode names such as `K1` (Latin K, U+004B) and `K1` (Kelvin sign, U+212A) as the same key.

```swift
let station = try Station(
    constituents: [HarmonicConstituent(name: "SA_X", amplitude: 0.12, phase: 210)],
    definitions: [ConstituentDefinition(name: "SA_X", speed: 0.0410686, coefficients: [0, 0, 1, 0, 0, 0, -1])])
```

A definition that shares a name or alias with a catalog entry replaces that entry under all of the entry's names, and catalog compounds keep their own members. An invalid set throws `ConstituentDefinitionError`. `fixtures/constituent-definitions.json`, generated from the TypeScript engine by `node fixtures/generate/gen-definitions.mjs`, holds predictions, a fit and rejected definitions that all three engines check.

### Nodal corrections

Stations predict with IHO's nodal corrections by default. Pass `.schureman` for constants analyzed with Schureman's formulas. Constants fitted with t_tide or UTide, such as Kartverket's, predict with Foreman's satellite corrections at the site's latitude in degrees north, as [`@slackwater/engine`](../packages/engine/README.md#tide-prediction-object) does:

```swift
let station = try Station(constituents: kartverket, nodeCorrections: .foreman(latitude: 59.9))
```

Foreman changes the nodal corrections only. Before predicting with imported t_tide or UTide phases, add 180° to O2. For M7, add the difference between [Slackwater’s and the source’s equilibrium arguments](../packages/engine/docs/nodal-corrections.md#nodal-corrections) at the reference time used to fit the source phase. It can be 0° or 180° because the source wraps M2 to one turn before multiplying by 3.5. If the reference time is unknown or the source evaluated the argument at each sample, refit M7 with Slackwater. Kartverket records in `@slackwater/database` contain neither line.

For NOAA tide constants, initialize `Station` with `nodeCorrections: .schureman, nodal: .yearly`. Each UTC calendar year uses its January 1 equilibrium arguments and July 2 corrections. A subordinate uses its harmonic reference's timing.

`CurrentStation(constituents:…:nodeCorrections:)` takes the same set for both axes, and a `SubordinateTideStation` or current `SubordinateStation` predicts with its reference's. A latitude outside -90 to 90 throws `NodeCorrectionsError.invalidLatitude`. The catalog's Sa, S1 and OQ2, by any of their names, and t_tide's H1 and H2 throw `NodeCorrectionsError.notForemanLine`, since t_tide's lines by those names are SA_KV, S1_KV, OQ2_KV, alpha2 and M(KS)2. The same arguments are refused when provided under aliases, as equivalent compounds or with a phase offset of whole turns. A source definition with a distinct argument keeps its own line. A definition under H1 or H2 takes the corrections of alpha2 or M(KS)2. The fitter takes IHO's corrections only. `fixtures/foreman-utide.json` holds UTide's own f and u and `fixtures/prediction-foreman.json` the TypeScript engine's predictions, which all three engines check.

## Develop

```sh
mise install swift
mise exec swift -- swift test -c release    # golden + NOAA-oracle validation
npm run fixtures:check                      # regenerate in memory and fail on drift
node fixtures/generate/gen-golden.mjs       # regenerate tide golden fixtures from workspace source
node fixtures/generate/gen-catalog.mjs      # regenerate the bundled tide constituent catalog
node fixtures/generate/gen-realworld.mjs    # refresh the NOAA tide real-world fixture
```

> **Current-station data is not extracted here.** The extractor, the schema, and the
> NOAA API's undocumented behaviour live in
> [noaa-current-stations](https://github.com/openwatersio/noaa-current-stations) — shared with
> the SignalK plugin so the `currbin` / per-bin-reference / type-S traps stay solved in
> one place. This engine consumes station constants a caller supplies and stays offline.
>
> ```sh
> npx --package=@openwaters/noaa-current-stations@0.4.0 noaa-current-stations golden <out.json> --station ID --bin N --start ISO --end ISO
> ```
> captures the harmonic constants and published event rows for one station and bin.
> The checked-in event fixtures use NOAA’s UTC `Time` and signed `Velocity_Major` in knots for every row, including slack. The CLI calls this field `velocityMajor`. Map `flood` to `maxFlood`, `ebb` to `maxEbb`, and keep `slack`. For a subordinate, request `currents_predictions` with its own station ID and bin, `interval=max_slack`, `units=english`, and `time_zone=gmt`. The reference bin supplies the harmonic constants.

## Layout

`Package.swift` sits at the repository root because SwiftPM resolves only a root manifest — it has no subdirectory-package support. The targets reach into `swift/` with explicit paths:

```swift
.target(name: "SlackwaterKit", path: "swift/Sources/SlackwaterKit"),
.testTarget(name: "SlackwaterKitTests", dependencies: ["SlackwaterKit"], path: "swift/Tests/SlackwaterKitTests"),
```

Both the Swift and TypeScript suites read the shared `fixtures/` corpus directly, with no copying and no test resources: TypeScript resolves it relative to `import.meta.url`, Swift relative to `#filePath`. That one trick is what makes a single corpus serve two languages.

The module is named `SlackwaterKit` — not `Slackwater` — because the iOS app's own module owns that name, and two modules with one name cannot coexist in the same build.

## Releases

Swift and Kotlin share [release notes](../native/CHANGELOG.md) and Git tags. The original `v1.0.0` shipped as `Neaps`. In SwiftPM, omit the tag’s `v` prefix. Use this range to accept compatible 2.x updates. To pin one release instead, replace `from: "2.0.0"` with `exact: "2.0.0"`.

```swift
.package(url: "https://github.com/openwatersio/slackwater.git", from: "2.0.0")
```

Select `.product(name: "SlackwaterKit", package: "slackwater")` and replace `import Neaps` with `import SlackwaterKit`. Add `SlackwaterIWLS` from the same package if you fetch CHS inputs. Check the native notes for saved models to refit. Later native version numbers can differ from npm package versions.

For changes to either Swift product, run `npm run changeset` at the repository root and select `@slackwater/native` alongside any affected npm packages. The [release workflow](../CONTRIBUTING.md#swift-and-kotlin-releases) tests both Swift products and the Kotlin consumer before publishing the GitHub release.

## Credit & licence

The harmonic algorithm is a faithful Swift port of
[openwatersio/slackwater](https://github.com/openwatersio/slackwater), and station data
comes from [`@slackwater/database`](https://github.com/openwatersio/slackwater-database). Huge
thanks to that project.

MIT — see [LICENSE](LICENSE).

> **Not for navigation.** Predictions are astronomical estimates and do not account for
> weather, surge, or local effects. Carry official tables and charts.
