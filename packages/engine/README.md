# @slackwater/engine

The harmonic engine behind [Slackwater](https://openwaters.io/tides/slackwater/), written in TypeScript. It predicts and fits from harmonic constituents with no station data attached; for station lookup, use [`slackwater`](https://www.npmjs.com/package/slackwater).

<!-- START DOCS -->

> [!WARNING]
> **Not for navigational use**
>
> Do not use calculations from this project for navigation, or depend on them in any situation where inaccuracies could result in harm to a person or property. Tide predictions are only as good as the harmonics data available, and these can be inconsistent and vary widely based on the accuracy of the source data and local conditions. The tide predictions do not factor events such as storm surge, wind waves, uplift, tsunamis, or sadly, climate change. 😢

# Installation

```sh
npm install @slackwater/engine
```

# Usage

`@slackwater/engine` requires that you [provide your own tidal harmonics information](#constituent-object) to generate a prediction. For a complete tide prediction solution, including finding nearby stations and their harmonics, check out the [`slackwater` package](https://github.com/openwatersio/slackwater).

```typescript
import { createTidePredictor } from "@slackwater/engine";

const constituents = [
  {
    phase: 98.7,
    amplitude: 2.687,
    name: "M2",
    speed: 28.984104,
  },
  //....there are usually many, read the docs
];

const highLowTides = createTidePredictor(constituents).getExtremesPrediction({
  start: new Date("2019-01-01"),
  end: new Date("2019-01-10"),
});
```

Note that all times internally are evaluated as UTC, so be sure to specify a timezone offset when constructing dates if you want to work in a local time. For example, to get tides for January 1st, 2019 in New York (UTC-5), create a date `new Date('2019-01-01T00:00:00-05:00')`

## Tide prediction object

Calling `createTidePredictor` will generate a new tide prediction object. It accepts the following arguments:

- `constituents` - An array of [constituent objects](#constituent-object)
- `options` - An object with one of:
  - `offset` - A value to add to **all** values predicted. This is useful if you want to, for example, offset tides by mean high water, etc.
  - `nodeCorrections` - The nodal correction convention: `"iho"` (default), `"schureman"` or `"foreman"`.
  - `nodal` - Use `"yearly"` for NOAA tide constants. The predictor starts each UTC year with January 1 equilibrium arguments and evaluates nodal corrections on July 2. Heights can step at New Year. Omit this option for the default prediction method. Other values throw `invalidNodal`. `useStation` reads this setting from `tide_nodal` on the station or its harmonic reference.
  - `latitude` - The site's latitude in degrees north, for `"foreman"` only.
  - `definitions` - An array of [catalog definitions](#catalog-definitions) to predict alongside the built-in catalog. A definition that shares a name or alias with a catalog entry replaces that entry under all of the entry's names.

Use `"iho"` unless the harmonic constants were derived with another convention. Keep the convention consistent between fitting and prediction; switching conventions can change some nodal amplitude factors. IHO's and Schureman's sets agree within 0.4% for Mf, O1, K1, J1, M2 and K2, but differ by up to about 9% for Mm and 12% for M1. Foreman's set leaves Mf and Mm uncorrected. Slackwater's harmonic fitter uses IHO corrections unless told otherwise.

Use `"foreman"` for constants fitted with t_tide or UTide, such as Kartverket's, with the site's `latitude`. Like [`fit`](#harmonic-fitting), the predictor throws a `RangeError` beginning with `invalidLatitude` when Foreman's set has no latitude from -90 to 90, or another set has a latitude, `notForemanLine` for the catalog's Sa, S1 or OQ2 (also `SA` and `OO2`), whose lines t_tide names SA_KV, S1_KV and OQ2_KV, and for t_tide's H1 and H2, the catalog's alpha2 and M(KS)2, and `invalidNodeCorrections` for any other set name. Prediction, fitting and selection also refuse equivalent arguments under those names or aliases, including a compound on the same argument or a whole-turn phase offset. A source definition with a distinct argument keeps its own line. A definition under H1 or H2 takes the corrections of alpha2 or M(KS)2. `foremanLines` maps each of Foreman's names that differs from the catalog's to the catalog line he means. `useStation` and `useCurrentStation` read the station’s `node_corrections`, `node_corrections_latitude` and `constituent_definitions`. Pass `nodeCorrections` on a prediction request to override the formulas while retaining the definitions. A tide subordinate can carry its reference’s prediction metadata in the database record or get it from `options.reference`. A current subordinate predicts from its resolved reference. Records without a declared scheme use IHO by default.

Foreman's set changes `f` and `u` only. The engine's `fit` and predictors share the catalog's equilibrium arguments. For imported t_tide or UTide phases, add 180° to O2. For M7, compare the arguments at the source fit’s reference time and add the difference (0° or 180°). If that time is unknown or the source used per-sample arguments, refit M7. Kartverket's published constants use neither.

### Tide prediction methods

The returned tide prediction object has various methods. All of these return regular JavaScript objects.

#### High and low tide - `getExtremesPrediction`

Returns the predicted high and low tides between a start and end date.

```typescript
const startDate = new Date();
const endDate = new Date(startDate.getTime() + 3 * 24 * 60 * 60 * 1000);
const tides = createTidePredictor(constituents).getExtremesPrediction({
  start: startDate,
  end: endDate,
  labels: {
    //optional human-readable labels
    high: "High tide",
    low: "Low tide",
  },
});
```

If you want predictions for a subordinate station, use the reference station's constituents and pass the [subordinate station offsets](#subordinate-station) to the `getExtremesPrediction` method:

```typescript
const tides = createTidePredictor(constituents).getExtremesPrediction({
  start: startDate,
  end: endDate,
  offsets: {
    height: {
      high: 1.1,
      low: 0.9,
      type: "ratio", // or "fixed" for additive offsets
    },
    time: {
      high: 15, // minutes
      low: 20,
    },
  },
});
```

##### Options

The `getExtremesPrediction` accepts a single object with options:

- `start` - **Required ** - The date & time to start looking for high and low tides
- `end` - **Required ** - The date & time to stop looking for high and low tides
- `labels` - An object to define the human-readable labels for the tides
  - `high` - The human-readable label for high tides
  - `low` - The human-readable label for low tides
- `offsets` - The offset values if these predictions are for a [subordinate station](#subordinate-station)

##### Return values

High and low tides are returned as arrays of objects:

- `time` - A Javascript Date object of the time
- `level` - The water level
- `high` - **true** if this is a high tide, **false** if not
- `low` - **true** if this is a low tide, **false** if not
- `label` - The human-readable label (by default, 'High' or 'Low')

#### Timeline - `getTimelinePrediction`

Returns water level predictions at regular intervals between a start and end date.

```typescript
const timeline = createTidePredictor(constituents).getTimelinePrediction({
  start: new Date("2019-01-01"),
  end: new Date("2019-01-02"),
  timeFidelity: 600, // seconds between points (default: 600 = 10 minutes)
});
```

##### Options

- `start` - **Required** - The start date & time
- `end` - **Required** - The end date & time
- `timeFidelity` - Seconds between data points (default: 600)
- `offsets` - The offset values if these predictions are for a [subordinate station](#subordinate-station)

##### Return values

An array of objects:

- `time` - A JavaScript Date object
- `level` - The predicted water level
- `hour` - Hours since the requested `start` time (number)

#### Repeated subordinate heights

For a tide scrubber or other interactive chart, prepare the window once and call `height` as the selected time moves. The returned height in metres equals `getWaterLevelAtTime({ time, offsets }).level`. A plotted timeline can use different turning points or nodal corrections across the span. Prepare the curve with the first and last plotted sample times if the chart uses a snapped timeline. Both endpoints are included. A reading outside the window throws `RangeError`. For ratio corrections, construct the reference in chart datum and apply any requested datum shift to the returned height. Preparation searches the entire window synchronously. For long histories, prepare the visible portion of the chart or do the work off the UI thread.

```typescript
const predictor = createTidePredictor(referenceConstituents, {
  offset: referenceDatums.MSL - referenceDatums[chartDatum],
});
const curve = predictor.subordinateCurve({ start, end, offsets });
const height = curve.height(selected);
```

#### Water level at time - `getWaterLevelAtTime`

Gives you the predicted water level at a specific time.

```typescript
const waterLevel = createTidePredictor(constituents).getWaterLevelAtTime({
  time: new Date(),
});
```

##### Options

The `getWaterLevelAtTime` accepts a single object of options:

- `time` - A Javascript date object of the time for the prediction

##### Return values

A single object is returned with:

- `time` - The requested time
- `level` - The predicted water level at that time

## Current prediction

A tidal current station is the same sum of cosines as a tide station, read as signed velocity along the flood axis in knots: positive is flood and negative is ebb. Slack requires the full current vector to reach zero. Constituent amplitudes are NOAA major-axis amplitudes in knots and phases are `majorPhaseGMT` in degrees.

```ts
import { createCurrentPredictor } from "@slackwater/engine";

const predictor = createCurrentPredictor(constituents, {
  floodDirection: 31.2, // degrees true
  ebbDirection: 211.2,
  meanFlow: -0.377, // knots, added as a constant term
});

// Samples: { time, hour, speed, magnitude, direction?, magnitudeIsKnown? }
predictor.getTimelinePrediction({ start, end, timeFidelity: 600 });

// Slack and flood/ebb maxima and minima in time order:
// { time, speed, kind: "slack" | "maxFlood" | "maxEbb" | "minFlood" | "minEbb", direction? }
predictor.getEventsPrediction({ start, end });
```

Max flood is a positive local high and max ebb a negative local low. Same-sign lulls are `minFlood` (positive local low) or `minEbb` (negative local high). Slack requires a velocity zero crossing, regardless of rounded speed. Minima remain events and curve knots; only `maxFlood` and `maxEbb` belong in peak rankings. Both directions are optional: leave one out when the station doesn't publish it, and events for that phase carry no `direction`. Events are extracted per UTC day, each searched from its own midnight, so an event list never depends on the requested window.

For two-dimensional predictions, pass `minorConstituents` (NOAA `minorAmplitude` and `minorPhaseGMT`), `minorMeanFlow` (NOAA `minorMeanSpeed`, default 0), and `azimuth` (NOAA `azi`, default `floodDirection`). Both axes use the selected nodal corrections. `speed` remains the signed major-axis component; `magnitude` is `hypot(u, v)` in knots and `direction` is the vector bearing in degrees true, normalized to `[0, 360)`. The positive minor axis is [90 degrees clockwise from the major axis](https://tidesandcurrents.noaa.gov/publications/techrpt21.pdf). A nonzero minor mean flow also enables vector prediction without minor harmonics.

`createCurrentPredictor` also takes `nodeCorrections` and `definitions`, as `createTidePredictor` does.

Empty minor arrays, unknown constituent names, and zero minor amplitudes without mean cross-flow use the one-axis fallback. Without minor-axis data, every timeline point has `magnitude: abs(speed)` and the published flood or ebb direction for its sign. Subordinates use their own phase directions. A zero vector has no direction; a vector whose azimuth is unknown also has no direction. In a rotary current, a major-axis crossing can have nonzero magnitude and direction, so it is not a slack event. Extrema describe the major axis; slack windows use full speed. The `CurrentPoint` type permits caller-synthesized points without `magnitude`; engine timelines always supply it. For a measured full speed with an unknown direction, set `magnitudeIsKnown: true` so readings preserve the measured speed and do not invent slack at a signed-axis crossing.

```ts
const rotary = createCurrentPredictor(constituents, {
  minorConstituents,
  minorMeanFlow: -0.15,
  azimuth: 350,
});
const vectors = rotary.getTimelinePrediction({ start, end });
```

Subordinate current stations have no constituents of their own; their events are a reference station's events shifted and scaled by NOAA Current-Tables offsets. Time adjustments are seconds here (NOAA publishes minutes — multiply by 60), minima use their signed phase’s flood/ebb time and speed adjustments, and a slack takes the offset of the next true maximum’s phase:

```ts
import { createSubordinateCurrentPredictor } from "@slackwater/engine";

const subordinate = createSubordinateCurrentPredictor(reference, {
  slackBeforeFloodOffset: -4080,
  slackBeforeEbbOffset: -5280,
  floodTimeOffset: -3840,
  ebbTimeOffset: -5100,
  floodSpeedRatio: 0.3,
  ebbSpeedRatio: 0.5,
  floodDirection: 104,
  ebbDirection: 229,
});
```

A subordinate's timeline is a half-cosine drawn through its event knots — a drawing of the table, not a prediction of the water between its rows. `reduceCurrentEvents(refEvents, offsets)` exposes the reduction for callers that already hold the reference's axis events (obtain these with `getAxisEventsForReduction`; its axis crossings are not necessarily true slack). Search past the end of your window, to at least the first maximum after its last slack: a slack with no later maximum in the list takes the slack-before-flood offset, which is wrong if ebb follows. `currentSpeedAt(events, time)` samples the same half-cosine at one instant. Hold events on both sides of `time`: neighbours are usually 3 to 6 hours apart but can be over 14, and past the last one held the speed stays flat.

`useCurrentStation(station, { reference })` wraps a `@slackwater/database` current station (`kind: "current"`), predicting harmonically when the station has its own constituents and reducing the given reference station otherwise — the database's offset minutes are converted internally.

Database and caller-supplied station records can include `current.minor_constituents`, `current.minor_mean_flow`, and `current.azimuth`. NOAA harmonic records supply published minor-axis data for vector timelines. Records without effective minor data and subordinate stations use the one-axis fallback.

`slackWindows(timeline, threshold)` returns runs where full current speed stays below `threshold` knots, including same-direction lulls, with interpolated crossings. A window still open at the frame edge is kept and ends at the edge. A lull is not a zero-current slack event.

`slackRuns(timeline, events, threshold)` finds windows from sampled speed and predicted events. `currentWindows(timeline, events, threshold)` also returns each window’s contained `slackTimes`. A slack is retained even when no window can be measured; a qualifying minimum is inserted into the sampled series so a narrow lull between samples is retained. `slackWindows` needs no events and reports sampled low-speed runs. Both families interpolate the signed speed at a band crossing, so their edges agree on a sample step that holds both the reversal and the band edge.

## Readings

The readings are the calculations the Slackwater apps run to say what the water is doing at one instant. They take a prediction's timeline, events or extremes and a `Date`, and return `undefined` for an instant outside the timeline, and a tide reading is also `undefined` when the rates given do not cover the instant. They have no framework dependency.

### Current

`readCurrent(time, timeline, events, directions)` returns the phase, the signed major-axis `speed`, and the vector `magnitude` and `direction`. `directions` is the station's published `{ flood, ebb }` bearing in degrees true, used when the timeline has no vector of its own.

```ts
import { readCurrent, compass16 } from "@slackwater/engine";

const currentTimeline = currentStation.getTimelinePrediction({
  start,
  end,
  timeFidelity: 600,
}).timeline;
const currentEvents = currentStation.getEventsPrediction({ start, end }).events;

const now = readCurrent(new Date(), currentTimeline, currentEvents, {
  flood: currentStation.current?.flood_direction,
  ebb: currentStation.current?.ebb_direction,
});
// { state: "Flooding", speed: 1.8, magnitude: 1.9, direction: 31 }
if (now?.direction !== undefined) console.log(now.state, compass16(now.direction));
```

`state` is `"Slack"`, `"Max flood"`, `"Max ebb"`, `"Minimum flood"`, or `"Minimum ebb"` when an event falls within one second of the instant, and `"Flooding"` or `"Ebbing"` otherwise. A zero vector has no direction, so `direction` is absent at exact slack and when the bearing is unknown. `speedAt(timeline, time)` and `vectorAt(timeline, time, directions)` give the speed and the vector alone, interpolating vectors rather than bearings so a swing through north stays physical. `compass16` and `compassIndex` name a bearing as a 16-point compass abbreviation, and `COMPASS_POINTS` and `SPOKEN_COMPASS_POINTS` list the names.

### Tide

`readTide(time, timeline, rates, extremes)` returns `"High"`, `"Low"`, `"Rising"` or `"Falling"`, the height, whether the water is `up`, and the rate. A turn within one second of the instant reads as that high or low at its own height.

```ts
import { readTide, tideRates } from "@slackwater/engine";

const { timeline: tideTimeline, units } = tideStation.getTimelinePrediction({ start, end });
const { extremes } = tideStation.getExtremesPrediction({ start, end });

const rates = tideRates(tideTimeline, units); // meters per hour, positive rising
const reading = readTide(new Date(), tideTimeline, rates, extremes);
// { state: "Rising", level: 1.2, up: true, rate: 0.4 }
```

`tideRates` is a central difference over the timeline's samples, one-sided at its ends, so a finer `timeFidelity` gives a closer rate. Swift and Kotlin also offer an analytic rate from the constituents; the TypeScript readings use the sampled one. Rates are always meters per hour, whatever the timeline's units. `levelAt(timeline, time)` and `rateAt(rates, time)` interpolate one value, and `levelRange(timeline, from, to)` gives the lowest and highest sample in a span.

`flowPeaks(rates, floor)` returns the fastest sample of each rising or falling run whose rate reaches `floor` meters per hour. The floor is the caller's choice; it keeps the slow runs of a weak tide out of the list.

```ts
import { flowPeaks } from "@slackwater/engine";

const peaks = flowPeaks(rates, 0.3); // [{ time, rate }, ...]
```

### Slack runs

`slackRuns(timeline, events, threshold)` merges the windows around slack events and qualifying minima into runs, so slacks whose windows touch read as one stretch of quiet water. The threshold is in knots, and `DEFAULT_SLACK_THRESHOLD` is 0.5.

```ts
import { slackRuns } from "@slackwater/engine";

const runs = slackRuns(currentTimeline, currentEvents, 0.3); // [{ start, end }, ...]
```

### Ranking against the rest

`peakRank(value, values)` places a value among others from 0 to 1, with ties counting as below, and is `undefined` when fewer than two values are given to rank against. `swingHeights(extremes)` lists the height of each rise or fall between adjacent opposite turns, and `swingRanges(extremes)` keeps the time of each. `maxSpeeds(events, kind)` lists one direction's maxima as unsigned speeds, so floods rank against floods and ebbs against ebbs.

```ts
import { peakRank, swingHeights, maxSpeeds } from "@slackwater/engine";

// How big is the latest swing, among the span's swings?
const tide = peakRank(swingHeights(extremes).at(-1)!, swingHeights(extremes));

// How strong is a flood, among the span's floods?
const flood = maxSpeeds(currentEvents, "maxFlood");
const strength = peakRank(flood[0], flood);
```

## Harmonic fitting

Fit tidal heights or signed current velocities to a caller-selected harmonic basis.

```ts
import { fit, createTidePredictor } from "@slackwater/engine";

const result = fit(samples, ["M2", "S2", "K1", "O1"]);
const predictor = createTidePredictor(result.constituents, { offset: result.offset });
```

Each sample is `{ time: Date, value: number }`. Values and times must be finite, ordered by time, and span a positive duration. At least `max(2, 1 + 2 * names.length)` samples are required. Repeated timestamps keep their weight. Names and aliases follow the predictor catalog; unknown names and duplicate aliases are rejected, not silently dropped. `fit(samples, names, { definitions })` also resolves names against [catalog definitions](#catalog-definitions) the caller supplies, so a fit can use lines the catalog doesn't have.

The result contains unrounded `constituents` (amplitude in input units, Greenwich phase in degrees), `offset`, training residual `rms`, `unseparable` Rayleigh warnings, and `dropped`. It also reports `conditionNumber`, the singular-value condition number of the final weighted design matrix **X** (not **XᵀX**), and `maxCoefficientCorrelation`, the largest absolute covariance correlation between a cosine or sine coefficient of one estimated constituent and one of another, with the constituent pair. These diagnostics come from the same design and final solver as the constants: actual sample times and weights, the selected nodal corrections, and final robust weights. The offset is not a constituent pair; an offset-only or one-constituent fit has no `maxCoefficientCorrelation`. Warnings do not remove constituents. An empty basis fits only the offset. No trend, rounding, parsing, or database-specific frequency filtering is applied.

The least-squares fit evaluates equilibrium arguments and nodal corrections at every sample, so one fit can span many years and gaps. A fit whose samples weighted above zero, times its columns squared, reach 2²⁴ solves the normal equations by Cholesky, accumulated in blocks of rows, with less than half the arithmetic of the QR, and measures its residual from the samples. A tidal record's columns are close to orthogonal, so the normal equations lose few digits. The fit takes the QR instead wherever another column explains one so well that its variance is inflated more than 10⁴ times (on records near that limit the two differed by about 10⁻¹⁵ of the values' scale times the inflation), where a column is within 10⁴ times the QR's own threshold for a dependent one, where the largest weighted value is outside 10⁻¹⁰⁰ to 10¹⁰⁰, and where the residual is under 10⁻¹⁰ of the largest value's scale, as for exact data, which the QR fits exactly. Smaller fits, and those, run a Householder QR in bounded batches, retaining only a reduced matrix between batches, and take the residual from those reductions; the QR's own workspace does not grow with the observation count, though the rows a fit keeps (`rowCacheBytes`) do. A fit reads each sample's rows again from what it keeps of them (`rowCacheBytes`), so each sample's astronomy is evaluated once where the QR solves the fit in one pass or every row fits there, and again for each pass over the rows that don't. Rank-deficient fits are rejected unless `dropDependent` is set, and underdetermined fits always are; this is not a minimum-norm SVD API.

These options are TypeScript only; the Swift and Kotlin fitters take none of them:

- `weights`: a nonnegative weight per sample, in sample order. These are reliability weights: in an ordinary fit a weight of 2 counts a sample twice relative to one weighted 1 in the estimates, though not in the degrees of freedom or in `robust` reweighting, and 0 leaves it out, including from the sample count the fit needs and the record's span. The fitter normalizes their square roots by the largest square root before numerical work, preserving even extremely small positive relative weights, so a common factor does not change a fit. `rms` is then the weighted RMS, and with `robust` it includes the robust weights, so it understates the plain RMS of a record with outliers.
- `robust: true`: iteratively reweighted least squares with UTide's Cauchy weights (tuning constant 2.385, scale from the median absolute deviation), stopping when the weighted mean square improves by less than 0.1% or after 50 iterations ([Codiga 2011](https://www.po.gso.uri.edu/~codiga/utide/2011Codiga-UTide-Report.pdf), §II.B.1). Each iteration reads the samples twice, and the fit keeps their design rows between passes up to `rowCacheBytes`. UTide also scales each residual by its leverage, which this leaves out: for a tidal record leverage is about the number of parameters over the number of samples.
- `nodeCorrections`: `"iho"` (default), `"schureman"` or `"foreman"`, as described in [nodal corrections](docs/nodal-corrections.md#nodal-corrections). Foreman's also take the site's `latitude`, in degrees north. `fit` throws `invalidLatitude` when Foreman's set has no numeric latitude or another set has one, and `invalidNodeCorrections` for any other name.
- `nodal: "yearly"`: for each UTC calendar year, take each argument at January 1 and advance it at the constituent's speed, and take f and u at July 2, as NOAA analyzes one year of observations ([Parker 2007](https://tidesandcurrents.noaa.gov/publications/Tidal_Analysis_and_Predictions.pdf), pp. 41 and 94). NOAA averages such one-year fits as vectors to publish a station's constants, so fit each year on its own to reproduce them. f and u come from July 2 whatever part of the year the record covers, so a record of part of a year takes them up to half a year from its middle. The default, `"exact"`, evaluates both at every sample. Any other value throws `invalidNodal`.
- `dropDependent: true`: leave out a constituent the record can't separate from the names before it, list it in `dropped`, and fit the rest, instead of throwing `rankDeficient`. Pass names in priority order so the weaker of a pair is the one dropped.
- `rowCacheBytes`: the most a fit keeps of its design rows between passes, so later passes don't compute them again; 256 MiB by default, and 0 keeps none. A fit keeps rows where it reads them more than once: with `robust` or `confidence`, or solved by the normal equations. A row is 8 bytes per column, so 19 years of hourly samples with 300 constituents would take about 800 MB; rows past the limit are computed on each pass. The memory is outside JavaScript's heap, so a heap limit doesn't cover it, and it is freed when the fit returns, where the runtime has `ArrayBuffer.prototype.transfer`. A runtime that throws a `RangeError` on the allocation leaves the fit keeping none; one that ends the process instead, as a container at its memory limit can, needs a smaller value. With 0, a fit by the normal equations computes each row twice, so a long fit of few columns can take longer than the QR alone: 2.1 seconds against 1.5 for 19 years of hourly samples with `chsTideFit`'s 23 constituents, which take 1.1 seconds and 214 MB with the default. Any value that isn't a nonnegative number throws `invalidRowCacheBytes`.
- `confidence: true`: add `amplitudeInterval` and `phaseInterval`, the half-widths of 95% confidence intervals, and `snr`, amplitude squared over its variance, to each constituent. The least-squares covariance of each constituent's cosine and sine coefficients is scaled by the residual's Hann-windowed periodogram, averaged over the constituent's band with UTide's band edges, relative to white noise of the same variance, as T_TIDE and UTide do for colored noise ([Pawlowicz, Beardsley and Lentz 2002](<https://doi.org/10.1016/S0098-3004(02)00013-4>)). White residuals give the ordinary least-squares interval. The intervals are linearized, so they're only reliable where SNR is well above 1. They need more weighted samples than fitted parameters; otherwise `fit` throws `invalidSamples`.

Constants fitted with Foreman's set predict with it: pass the predictor the same `nodeCorrections` and `latitude`. The yearly mode is for comparing a fit with constants NOAA published that way. Use `nodal: "yearly"` in the tide predictor to use the same yearly timing during prediction. M1 is the exception: a yearly fit takes NOAA's M1 convention, so on data the predictors make it returns M1's phase about 20° later, p's advance over half a year.

`selectConstituents` with `robust: true` on 19 years of hourly samples takes about 7 seconds on an Apple M-series Mac, and peaks near 700 MB with the default `rowCacheBytes`; with `rowCacheBytes: 0` it takes about 24 seconds in 220 MB.

`fitVersion` is the version of what `fit` and `selectConstituents` return, and of the levels and extremes the predictors give from fitted constants, which a consumer stores scores and datums from: a release raises it when it moves a fit's constants, offset, RMS, intervals, SNR or dropped names, a selection's verdicts, or a prediction's levels or extremes, past the tolerances in [`fixtures/fit-version.json`](../../fixtures/fit-version.json) on its cases, or when it is meant to change fits elsewhere, and not otherwise. A consumer that stores fits can compare it, not the package's version, to tell when they need refitting. The fixture holds every catalog line's columns under each set of nodal corrections, levels and extremes predicted from a set of constants under each, and fits that take each of the solver's paths, and the engine's tests fail when they move without a raise. A change within the tolerances can still flip a decision made at a threshold, such as an SNR at the cut or a robust fit's stopping test, for a fit within rounding of it. Version 1 covers 1.0.0-beta.16, which has no `fitVersion` export, and later releases until it is raised, so a consumer can count those fits as version 1. In the repository, `node fixtures/generate/check-fit-version.mjs <path/to/dist/index.js>` checks a build against the **current** fixture and cases; it is not a checker for builds from an earlier fit version.

Invalid input throws `RangeError` with a message beginning with `invalidSamples`, `invalidWeights`, `unknownConstituent`, `duplicateConstituent`, `rankDeficient`, `invalidNodeCorrections`, `invalidLatitude`, `invalidNodal`, `invalidRowCacheBytes`, `invalidMaxCoefficientCorrelation` or `notForemanLine`. `notForemanLine` is the catalog's Sa, S1 or OQ2 with Foreman's set: t_tide's lines by those names are the catalog's SA_KV and S1_KV, whose arguments carry the perihelion, and OQ2_KV. A source definition with a distinct argument under one of those names is fitted as given. `invalidSamples`, `unknownConstituent`, `duplicateConstituent` and `rankDeficient` correspond to the [Swift fitter's](../../swift/README.md#harmonic-fitting) errors. Swift uses Accelerate QR on Apple platforms; TypeScript works on Linux and in browsers.

### Constituent selection

`selectConstituents(samples, options)` chooses constituents for a record and fits them, after Foreman's IOS method ([Foreman 1977](https://waves-vagues.dfo-mpo.gc.ca/Library/54866.pdf), §2.1.2):

```typescript
import { selectConstituents } from "@slackwater/engine";

const { fit, selection } = selectConstituents(samples, { robust: true });
// selection: [{ name: "N2", kept: false, reason: "rayleigh", conflict: "M2" }, …]
```

A candidate stays if the catalog knows it (`unknown` otherwise), if it is below the Nyquist frequency of the record's median sampling interval (`nyquist`), if the record's span separates it from its Rayleigh comparison constituent by at least `rayleigh` cycles (default 1; `rayleigh`, with the `conflict`), if the fit can tell it from the candidates before it (`rankDeficient`), and if its SNR in that fit reaches `minSnr` (default 2, UTide's; `snr`). A caller may also pass `maxCoefficientCorrelation`: after Rayleigh selection, the engine repeatedly fits the actual design and removes the lower-priority member of its worst pair while the largest absolute coefficient correlation exceeds that explicit bound (`correlation`, with the `conflict`). There is no default correlation threshold: the acceptable bound is product policy. SNR and correlation removal alternate until the returned refit satisfies both bounds. The engine conditions the basis by candidate priority before applying SNR, because on an unresolved basis inflated confidence intervals can make real lines look insignificant and an absent line can absorb a correlated real line and look significant. Candidate order is therefore the caller's product policy: the higher-priority member of an unresolved pair wins even when either line alone could explain the signal. Either refit can change robust weights and therefore the other measurement. If a correlation verdict's conflict later leaves the fit, the removed candidate is tested again on the new basis and re-enters when it satisfies both bounds. Only estimated constituent coefficients enter the correlation test; the offset and any constants a caller keeps outside the fitted `candidates` do not. The kept constituents are returned with confidence intervals as `fit`, whose `dropped` lists the `rankDeficient` candidates. `selection` lists every candidate in order with its SNR: from the returned fit for a kept constituent, and from the fit that cut it for one cut by `snr`. A correlation-cut candidate has no SNR because it is removed before SNR is tested on the conditioned basis. If a refit's robust weights leave a kept constituent dependent, it is reported `rankDeficient` and listed in `dropped` too. A record whose span passes more candidates than its samples can fit, with a degree of freedom to spare, throws `invalidSamples`. Other options pass to `fit`.

`foremanCandidates`, the default, is Foreman's standard list of 45 astronomical and 24 shallow-water constituents with his comparison pairs, under the catalog's names, less Z0, which is the fit's offset, and OQ2. OQ2 is left out because the catalog's OQ2 is the O1 + Q1 compound on another line, and the catalog has no H1 or H2, so they come back `unknown` unless `definitions` supplies them. A comparison the catalog lacks passes to its own comparison, so gamma2 is compared with M2 through H1. With `nodeCorrections: "foreman"` the default list takes the lines t_tide fits instead (`foremanLines`): Foreman's Sa and S1 carry the perihelion, so they are the catalog's SA_KV and S1_KV, his H1 and H2 are the catalog's alpha2 and M(KS)2, and his OQ2, which joins the list, is the catalog's OQ2_KV. A source definition with a distinct argument under one of those names or aliases keeps its place. H1 and H2 take t_tide's correction for that line. A distinct Sa, S1 or OQ2 definition takes its own members' correction, or unity if it has no members. Both maps are exported: `foremanLines` for these names, and `foreman(latitude)` for the corrections themselves. Under Foreman's set, any candidate on the catalog's Sa, S1 or OQ2 argument throws `notForemanLine`, even if selection would otherwise drop it. Callers can pass their own `candidates` in priority order. A candidate without a `comparison` is compared with every candidate kept before it.

The TypeScript, Swift and Kotlin implementations consume the same noisy 60- and 210-day inputs, independent SVD expected coefficients, and invalid-input fixtures. Parity tolerances are `1e-7` for offset/RMS, `1e-6` for amplitudes, and `1e-3` degrees for circular phase differences. Run `npm run coverage`, `mise exec swift -- swift test -c release`, and `./gradlew test` from `kotlin/`. Regenerate the SVD oracle with `node fixtures/generate/gen-fit.mjs` after building the predictor; `npm run fixtures:check` checks for drift.

Callers choose a resolvable basis and validate predictions on held-out observations. Training RMS is not a forecast accuracy guarantee. Not for navigation.

### CHS tide ports

`chsTideFit` is the recipe every Slackwater client uses to fit a Canadian Hydrographic Service tide port from IWLS `wlp` predictions: `chsTideFit.days` of samples on a `chsTideFit.sampleMinutes` grid, fitted with `fit(samples, chsTideFit.basis)`. Swift's and Kotlin's `ChsTideFit` carry the same values, checked against `fixtures/chs-tide-fit.json`. `benchmarks/chs-fit.ts` scores the recipe against CHS's own predictions on held-out weeks, and [CHS tide fit validation](../../docs/validation/chs-tides.md) records the bar and the results.

### CHS current gates

`chsCurrentFit` is the recipe for a Canadian Hydrographic Service current gate. Fetch IWLS `chsCurrentFit.speedSeries` (`wcsp1`) and `chsCurrentFit.directionSeries` (`wcdp1`) on a `chsCurrentFit.sampleMinutes` grid, combine them into signed flood-axis velocity with `projectChsCurrent(speeds, directions, floodDirection)`, using the flood direction from the station's IWLS metadata (a station without flood and ebb directions there cannot be fitted), and fit with `fit(samples, chsCurrentFit.basis)`. Predict with `createCurrentPredictor(result.constituents, { floodDirection, ebbDirection, meanFlow: result.offset })`.

Each gate fits over one of `chsCurrentFit.days`, chosen per gate from validation; that choice is curated gate data, not part of the engine. A 210-day gate can show the fit of its trailing 60 days first as a provisional answer, when that fit matched every slack and its measured worst slack error, rounded up to 5 minutes, is at most `chsCurrentFit.provisionalSlackMaxMinutes`. Swift's and Kotlin's `ChsCurrentFit` carry the same recipe, checked against `fixtures/chs-current-fit.json`. `chsCurrentFit.stamp` identifies the recipe. `fixtures/chs-current-golden.json` records what the recipe predicts for a fixed synthetic gate, and the stamp changes when a change to the recipe, `projectChsCurrent`, `fit` or `createCurrentPredictor` moves the golden gate's predicted velocity by 1e-4 kn or more, a slack or peak by 30 seconds or more, or a peak's speed by 0.001 kn or more, or a basis line's speed, argument or nodal members change, or its nodal corrections move by 1e-4 in amplitude factor or 0.01° in phase in the catalog. Store it with each fitted model and each validation result, and treat a model fitted on another stamp as unfitted. `benchmarks/chs-current-fit.ts` scores every window against CHS's published `wcp1-events` on a year-round grid, and [CHS current fit validation](../../docs/validation/chs-currents.md) records the method and the bar.

## Data definitions

### <a name="constituent-object"></a>Constituent definition

Tidal constituents should be an array of objects with at least:

- `name` - **string** - The NOAA constituent name, all upper-case.
- `amplitude` - **float** - The constituent amplitude
- `phase` - **float** - The phase of the constituent.

```json
[
  {
    "name": "[constituent name]",
    "amplitude": 1.3,
    "phase": 1.33
  },
  {
    "name": "[constituent name 2]",
    "amplitude": 1.3,
    "phase": 1.33
  }
]
```

### <a name="catalog-definitions"></a>Catalog definitions

The engine's catalog defines each constituent name: its speed, its astronomical argument, and its nodal correction. A harmonic constant only means something under the definition it was analyzed with, so a caller whose constants use a line the catalog doesn't have, or defines differently, passes its own definitions. They have the same shape as the entries in [data.json](src/constituents/data.json):

- `name` - **string** - The name the station's constants use.
- `speed` - **float** - Degrees per hour. It has to match the rate of the argument the coefficients or members give, to within 1e-5 °/h, so that extremes, which restart the argument each midnight, stay on the timeline.
- `coefficients` - **int[7] | null** - Doodson numbers for τ, s, h, p, N′ and p′, then the multiple of 90° in the phase, with τ from noon, the convention of Schureman's equilibrium arguments, which NOAA's published phases use. Catalog entries follow Schureman except for 17 lines whose phase is unsettled ([#241](https://github.com/openwatersio/slackwater/issues/241)). `null` for a compound whose argument is the sum of its members' arguments.
- `aliases` - **string[]** - Optional other names.
- `members` - **[string, number][]** - Optional constituents whose nodal corrections combine into this one's, with factors. A member can be another definition or a catalog constituent, but members can't form a cycle. A definition whose name or alias has its own node-correction formula (M2, K1, O1 and the others in the selected set) takes that formula and ignores its members. A definition that replaces a catalog entry takes on all of that entry's names, so one named `MF` replaces `Mf` and keeps Mf's formula. M1's formulas follow the definition's argument: an M1 defined without p, at 14.492052 °/h, keeps the formula's u as it is. Otherwise, leave `members` out for no nodal correction.

```ts
import { createTidePredictor } from "@slackwater/engine";

const predictor = createTidePredictor([{ name: "SA_X", amplitude: 0.12, phase: 210 }], {
  definitions: [{ name: "SA_X", speed: 0.0410686, coefficients: [0, 0, 1, 0, 0, 0, -1] }],
});
```

`defineConstituents(definitions, base?)` builds the same models the predictors use, keyed by name and alias, with members resolved against `definitions` and then `base`. Catalog compounds keep their own members, so replacing `M2` doesn't change `MS4`. The station helpers pass through the definitions stored on their station records. The Swift and Kotlin engines take the same definitions, checked against `fixtures/constituent-definitions.json`. Invalid definitions throw a `RangeError` beginning with `invalidDefinition` (a malformed field, a negative speed or one that doesn't match the argument, names that belong to two catalog entries, or a replacement for `Z0`, which carries datum offsets and mean flows), `duplicateConstituent` (a name defined twice, or two definitions for one catalog entry), `unknownConstituent` (an unresolved member) or `cyclicConstituent`.

### <a name="subordinate-station"></a>Subordinate station definitions

Some stations do not have defined harmonic data, but do have published offsets and a reference station. These include the offsets in time or amplitude of the high and low tides. Subordinate station offset objects include:

- `height` - **object** - Height offsets
  - `high` - **number** - Adjustment for high tide
  - `low` - **number** - Adjustment for low tide
  - `type` - **string** - `"ratio"` (multiplicative, default) or `"fixed"` (additive)
- `time` - **object** - Time offsets in minutes
  - `high` - **number** - Minutes to add to high tide times (can be negative)
  - `low` - **number** - Minutes to add to low tide times (can be negative)

Ratio offsets multiply the reference height above chart datum. Set the predictor's `offset` to the reference's MSL above its chart datum, then add the difference to any other datum to the results. `useStation` does both.

```typescript
{
  height: {
    high: 1.1,
    low: 0.9,
    type: "ratio",
  },
  time: {
    high: 15,
    low: 20,
  },
}
```

# Architecture Internals

Detailed notes on the internal constituent and node correction systems. For high-level project context, see [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Tidal Constituent System

Constituents are loaded from [src/constituents/data.json](src/constituents/data.json), derived from the [IHO TWCWG Constituent List](../../docs/TWCWG_Constituent_list.md). Each entry is a [catalog definition](#catalog-definitions): `name`, `speed`, `coefficients`, `aliases` and `members`.

The IHO list encodes each constituent as an extended Doodson number and a letter code for its nodal correction, and leaves some compounds to be decomposed from their names (Annex B). `data.json` stores the result instead: Doodson coefficients and every compound's members. What the engine predicts is what the file says, and a change to any constituent shows up as a change to its entry.

### How constituents are built

[src/constituents/index.ts](src/constituents/index.ts) passes `data.json` to `defineConstituents()` in [definition.ts](src/constituents/definition.ts), which for each entry:

1. Attaches a `value()` function that computes V₀, the dot product of `coefficients` with `[τ, s, h, p, −N, p', 90°]`, or the factor-weighted sum of its members' V₀ when `coefficients` is null
2. Attaches a `correction()` function that computes nodal corrections (f, u): from the node-correction formulas when its name or one of its aliases has one there, otherwise u = Σ factor × u and f = Π f^|factor| over its members
3. Registers the constituent under its canonical name and all aliases
4. Resolves `members` by name, once every entry is registered

### Node corrections

The IHO, Schureman and Foreman systems compute the same two values per constituent (`f` amplitude factor, `u` phase correction in degrees) but use different math:

- [src/node-corrections/types.ts](src/node-corrections/types.ts) — `NodalCorrection` type (`f` and `u`), `CorrectionFn`, and `Fundamentals` type
- [src/node-corrections/iho.ts](src/node-corrections/iho.ts) — IHO TWCWG Annex A simplified Fourier series formulas (uses only N, p, p' from astro data). **This is the default.**
- [src/node-corrections/schureman.ts](src/node-corrections/schureman.ts) — Schureman (1940) exact spherical geometry formulas (uses I, ξ, ν, ν', ν'' from astro data). Kept for backward compatibility.
- [src/node-corrections/foreman.ts](src/node-corrections/foreman.ts) — Foreman's satellite corrections, as t_tide and UTide use them, built for a latitude by `foreman(latitude)` from [foreman.json](src/node-corrections/foreman.json), which [scripts/gen-foreman.py](scripts/gen-foreman.py) generates. [fixtures/foreman-utide.json](../../fixtures/foreman-utide.json) holds UTide's own f and u, which the TypeScript, Swift and Kotlin engines are each checked against.
- [src/node-corrections/resolve.ts](src/node-corrections/resolve.ts) — `correctionsFor` picks the set for `fit` and the predictors and checks its latitude, and `checkForemanLine` refuses the catalog lines t_tide names differently
- [src/node-corrections/index.ts](src/node-corrections/index.ts) — `resolveFundamentals(name?)` selects IHO (default) or Schureman by name

## Design notes

The sources, judgment calls and validation behind the engine's behaviour, for both the TypeScript and Swift ports, are in [docs/](docs/README.md).

# Shout out

- @kevee for his work on the original version of this project.
- [Xtide](https://flaterco.com/xtide)
- [pytides](https://github.com/sam-cox/pytides).
