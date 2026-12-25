# @slackwater/engine

## 2.0.0

### Major Changes

- Breaking change for code that imports the catalog's types or calls methods on the `constituents` map: `DefineConstituentOptions` is now `ConstituentDefinition`, with Doodson `coefficients` in place of `xdo` and explicit `members` in place of `nodalCorrection`, and the `XDO` and `NodalCorrectionCode` types are gone. The exported `constituents` map has no prototype, so use `Object.hasOwn(constituents, name)` rather than `constituents.hasOwnProperty(name)`. Predictions are unchanged. ([#531](https://github.com/openwatersio/slackwater/pull/531))
- Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum. ([#527](https://github.com/openwatersio/slackwater/pull/527))

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))
- Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains. ([#549](https://github.com/openwatersio/slackwater/pull/549))
- Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`. ([#339](https://github.com/openwatersio/slackwater/pull/339))

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and uses the `--sw-*` palette in place of `--neaps-*`.

### Minor Changes

- Add `chsCurrentFit` and `projectChsCurrent`, the recipe every Slackwater client uses to fit a Canadian Hydrographic Service current gate: IWLS `wcsp1` speed and `wcdp1` direction projected onto the gate's flood axis, fitted with `fit(samples, chsCurrentFit.basis)` over one of `chsCurrentFit.days`. SlackwaterKit and the Kotlin engine export the same as `ChsCurrentFit`, and the Kotlin engine adds `HarmonicSample`. ([#435](https://github.com/openwatersio/slackwater/pull/435))
- Add `chsCurrentFit.stamp`, which identifies the CHS current gate recipe. It changes whenever the recipe or the fitting and prediction code would move a fixed synthetic gate's predicted velocity by 1e-4 kn or more, a slack or peak by 30 seconds or more, or a peak's speed by 0.001 kn or more, so a fitted model and a validation result can record which recipe they came from. SlackwaterKit and the Kotlin engine export the same value as `ChsCurrentFit.stamp` and `ChsCurrentFit.STAMP`. ([#466](https://github.com/openwatersio/slackwater/pull/466))
- Add `chsTideFit`, the recipe every Slackwater client uses to fit a Canadian Hydrographic Service tide port: `fit(samples, chsTideFit.basis)` over `chsTideFit.days` of IWLS `wlp` predictions on a `chsTideFit.sampleMinutes` grid. SlackwaterKit and the Kotlin engine export the same values as `ChsTideFit`. ([#429](https://github.com/openwatersio/slackwater/pull/429))
- Predict and fit constituents the catalog doesn't have, or defines differently. `createTidePredictor`, `createCurrentPredictor` and `fit` take a `definitions` option with each constituent's speed, Doodson coefficients and nodal-correction members, and `defineConstituents` builds the same models directly. ([#531](https://github.com/openwatersio/slackwater/pull/531))
- `selectConstituents` chooses which constituents a record can resolve, from Foreman's standard list by the Rayleigh criterion and a signal-to-noise cut, fits them, and says why each candidate was left out. ([#532](https://github.com/openwatersio/slackwater/pull/532))
- Add tidal current prediction: harmonic current stations (`createCurrentPredictor`, `useCurrentStation`), NOAA subordinate reductions (`createSubordinateCurrentPredictor`), slack events, flood/ebb maxima and minima, signed speed timelines in knots, and the `slackWindows` helper. The `slackwater` package gains `getCurrentEventsPrediction`, `getCurrentTimelinePrediction`, `nearestCurrentStation`, `currentStationsNear`, `findCurrentStation`, `currentStationUnavailable`, and `parseCurrentBin`. Location lookups skip secondary depth bins and stations that can't be predicted, such as Canadian Hydrographic Service stations. Flood and ebb directions are optional, and events leave out a direction the station doesn't publish. ([#347](https://github.com/openwatersio/slackwater/pull/347))
- Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood and ebb extrema use signed major-axis speed. A slack event requires the full current vector to reach zero. ([#502](https://github.com/openwatersio/slackwater/pull/502))
- Read the water at an instant from a timeline and its events: current state, speed, full vector speed and Set; tide state, height and rate; low-speed windows around slack and same-direction lulls; sampled tide rates and flow peaks; swing ranges and percentile ranks. These are the calculations the Slackwater apps use, with no framework dependency. ([#513](https://github.com/openwatersio/slackwater/pull/513))
- `datumUnavailable(station, datum)` gives the reason a station's levels can't be given in a datum, the same message the prediction methods throw, or `undefined` when the station has a level for that datum and for MSL. ([#647](https://github.com/openwatersio/slackwater/pull/647))
- A harmonic station's tide extremes and current maxima no longer depend on the window asked for: once windows are widened to whole 10-minute steps, the extremes of any window are exactly the extremes of a longer window that fall inside it. Each UTC day is searched from its own midnight, and each extreme is kept by its persistence, judged from the turning points around it (up to 32 days away at micro-tidal stations) rather than from the window's edges. Highs and lows now alternate at every station in the database over 2025–2026. A threshold of zero returns every turning point, unfiltered. Turning points move by up to about half a second, and 84 of 6,135 stations report a few more or fewer extremes in a year. The Swift and Kotlin engines change the same way. ([#448](https://github.com/openwatersio/slackwater/pull/448))

  Node corrections now follow a timeline whose steps are longer than a day. They had fallen one day further behind with each such step, so a year of two-day steps ended with node factors about six months old. TypeScript and Swift now match Kotlin here.

- `fit` takes per-sample `weights`, fits robustly with `robust: true`, drops constituents the record can't separate with `dropDependent: true` instead of failing, and gives each constituent a 95% confidence interval and signal-to-noise ratio with `confidence: true`. `HarmonicFit` gains a required `dropped` list, so code that builds a `HarmonicFit` by hand must add it. ([#532](https://github.com/openwatersio/slackwater/pull/532))
- Report the exact fitted design's condition number and worst coefficient correlation, and let constituent selection apply a caller-chosen correlation bound to sparse records. Selection now refits until every retained constituent satisfies the requested SNR, even without a correlation bound; this selection change is reflected in the fit version. ([#627](https://github.com/openwatersio/slackwater/pull/627))
- `fit` takes `nodeCorrections`: IHO's (the default), Schureman's, or Foreman's satellite corrections at the site's `latitude`, as t_tide and UTide use. With it, a fit can be compared with the constants agencies using Foreman's method publish. With Foreman's set, `fit` refuses the catalog's Sa, S1 and OQ2 (`notForemanLine`), since t_tide's lines by those names are SA_KV, S1_KV and OQ2_KV. The engine exports `foreman(latitude)` and `foremanLines`, the map from Foreman's names to the catalog's. ([#554](https://github.com/openwatersio/slackwater/pull/554))

  `selectConstituents` with Foreman's nodal corrections and no `candidates` takes the lines t_tide fits: SA_KV, S1_KV, alpha2, M(KS)2 and OQ2_KV for Foreman's Sa, S1, H1, H2 and OQ2. A caller's own definition under one of those names, or one of their aliases, keeps its place. The default list is unchanged for IHO and Schureman.

  `fit` takes `nodal: "yearly"`, which takes each year's arguments at January 1 and f and u at July 2, as NOAA analyzes a year of observations. With it, one-year fits can be averaged as NOAA does to publish a station's constants.

- Add the `rowCacheBytes` fit option: how much memory a fit may keep its design rows in between passes, outside JavaScript's heap. Robust fits, fits with intervals (`selectConstituents` among them) and large fits keep up to 256 MiB by default, so a 19-year robust selection now peaks near 700 MB where it took about 220 MB; set it to 0 to keep none, at two to three times the time. ([#594](https://github.com/openwatersio/slackwater/pull/594))
- Add `fitVersion`, raised when a release moves what `fit` or `selectConstituents` returns, or the levels and extremes predicted from fitted constants, past the tolerances its test fixture records, or is meant to change them, so code that stores fits and scores from them can tell when to refit without refitting on every release. This release moves results at about 1e-12 of the levels' scale and keeps version 1. ([#594](https://github.com/openwatersio/slackwater/pull/594))
- Predict with Foreman's nodal corrections, so constants fitted with t_tide or UTide, such as Kartverket's, predict the way they were fitted. `createTidePredictor` and `createCurrentPredictor` take `nodeCorrections: "foreman"` with the site's `latitude`, and `useStation` and `useCurrentStation` use the latitude of the station the constants belong to. As `fit` does, the predictors refuse names t_tide gives other lines, Sa, S1 and OQ2, and refuse its H1 and H2 rather than drop them. Phases t_tide publishes for O2 and M7 are on other arguments than the engine's. ([#564](https://github.com/openwatersio/slackwater/pull/564))
- Eight constituents with no numerical Doodson number in the IHO list (3(SM)N2, (SK)K5, 5MSN10, 4M2SN10, 3N2MS12, MA12, 4ML12 and 5MSN12) now take their equilibrium argument from IHO's alphabetical code, except that 3N2MS12 follows its listed speed where its code disagrees. Their phases had advanced at a different rate from their listed speeds, so a prediction using them depended on when it started. `fit` now accepts 3(SM)N2, (SK)K5, 4ML12 and 5MSN12, which it rejected as `rankDeficient` for want of an equilibrium argument. No station in the database uses any of the eight. ([#448](https://github.com/openwatersio/slackwater/pull/448))
- The predictors check `nodeCorrections` as `fit` does. An unknown set throws a `RangeError` beginning with `invalidNodeCorrections`, and a `latitude` given without Foreman's set throws `invalidLatitude`. A null or empty set still means IHO's. ([#564](https://github.com/openwatersio/slackwater/pull/564))
- Prepare a subordinate tide curve once per chart window and read its height as the selected time moves in TypeScript, Swift, and Kotlin. ([#601](https://github.com/openwatersio/slackwater/pull/601))
- Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set. ([#580](https://github.com/openwatersio/slackwater/pull/580))

  Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.

- Add full-rank harmonic fitting for heights and signed velocities, with per-sample astronomy and shared Swift parity fixtures. ([#341](https://github.com/openwatersio/slackwater/pull/341))
- `@slackwater/database` includes both tide and current stations. Tide lookups and predictions filter to tide stations, and `Station.disclaimers` is now optional. ([#340](https://github.com/openwatersio/slackwater/pull/340))
- Predict NOAA tides using January 1 equilibrium arguments and July 2 nodal corrections for each UTC calendar year. Pass `nodal: "yearly"` to a tide predictor, or use station records that declare `tide_nodal: "yearly"`. Swift and Kotlin tide stations expose the same mode. ([#597](https://github.com/openwatersio/slackwater/pull/597))

### Patch Changes

- TypeScript and Kotlin now find each slack once. A slack close to midnight UTC could be listed twice or left out, and a current that reverses only briefly could lose both of its slacks. Slack times can move by a second or so, and by more where the current barely reaches zero. Swift already worked this way. A reversal whose speed turns more than once between two of the search's sample points can still be missed ([#362](https://github.com/openwatersio/slackwater/issues/362)). ([#658](https://github.com/openwatersio/slackwater/pull/658))
- TypeScript and Swift no longer give a subordinate current station's slack the wrong time near the end of a query. A slack is adjusted by one of two offsets, depending on whether flood or ebb follows it. When the following maximum was on a UTC day after the query, the flood offset was used even if ebb came next, which put some slacks hours out. Kotlin already looked far enough ahead. ([#664](https://github.com/openwatersio/slackwater/pull/664))
- `chsCurrentFit.stamp` also changes when the catalog changes a basis line's speed, argument or nodal members, and this release changes it because M3 is in the basis. Treat CHS current fits saved under an earlier stamp as unfitted and fit them again; an M3 phase from the old argument would be predicted 180° off. ([#537](https://github.com/openwatersio/slackwater/pull/537))
- Condition constituent selection against the coefficient-correlation bound before applying SNR, so inflated confidence intervals from an unresolved basis do not remove real lines. ([#629](https://github.com/openwatersio/slackwater/pull/629))
- Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speed and flood/ebb extrema still use the major axis. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  The CLI applies slack-window thresholds to full current speed. The current-station API schema documents both axes.

- Fix extremes predictions that list two highs or two lows in a row. The spurious-extreme filter removes a sub-threshold low and high together, so it never leaves two of a kind side by side, and a shallow double high water reports the higher of its two highs. Extremes near the start and end of a window are judged against the tide beyond it, so a short window reports the same extremes as a longer one. ([#366](https://github.com/openwatersio/slackwater/pull/366))
- A tide turn that falls on 00:00 UTC is no longer lost. Each UTC day's search used its own parameters at midnight, so a turn that the two days' parameters placed a second apart on either side of midnight changed sign in neither day; the filter then dropped the opposite turn next to it as well, and a real high and low disappeared together. Each day's first bracket now opens on the previous day's slope at midnight, so the turn is found once. The Swift and Kotlin engines change the same way. ([#449](https://github.com/openwatersio/slackwater/pull/449))
- Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm. ([#383](https://github.com/openwatersio/slackwater/pull/383))
- Fit long records several times faster. A 19-year hourly fit of about 300 constituents with `robust` and `confidence` takes about a fifth of the time it did with the default `rowCacheBytes`, and a seventh with 512 MiB. Its constants agreed with the earlier ones to about 1e-11 of the levels' scale in every case measured; that is a measurement, not a bound. A large plain fit whose columns are near dependent takes about a tenth longer, since the faster solver is tried first. ([#594](https://github.com/openwatersio/slackwater/pull/594))
- `fit` evaluates the astronomy once per sample and solves with its own batched QR, so a 210-day fit runs about three times faster, and `@slackwater/engine` no longer depends on `ml-matrix`. ([#525](https://github.com/openwatersio/slackwater/pull/525))
- Filter spurious extremes with a heap instead of rescanning the list after every removal, so a multi-year search over a station with many small turns no longer slows quadratically. ([#373](https://github.com/openwatersio/slackwater/pull/373))
- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- Locate each extreme with Illinois regula falsi instead of bisection. It needs about 4 evaluations per extreme instead of 12, which makes long extremes searches about 20% faster, and it places extremes closer to the true turn. ([#374](https://github.com/openwatersio/slackwater/pull/374))
- Refit saved models that were fitted with the default IHO corrections and include J1 or a line that takes its correction from J1: chi1, phi1, theta1, NJ1, KJ2, their aliases, or your own definitions with J1 as a member. The fitted amplitudes of the built-in lines are 7 to 10% too small for the corrected engine. ([#654](https://github.com/openwatersio/slackwater/pull/654))

  - In TypeScript, `fitVersion` is raised. Swift and Kotlin have no equivalent, so check the names in any saved `fit` result.
  - `ChsTideFit` includes J1 and has no stamp. Refit every saved model.
  - `ChsCurrentFit` includes J1 too. Its stamp changes, and now also tracks changes to each basis line's nodal formula. Refit models saved under an earlier stamp, and regenerate any bundled validation results tied to it.

  J1's IHO amplitude factor was 8 to 11% too large, in predictions and fits, because the IHO list transposes two digits of its constant: 1.1029 for 1.0129. Predictions from published constants now give these lines the right size.

- Recognize the five harmonic constituent variants published by Kartverket. ([#340](https://github.com/openwatersio/slackwater/pull/340))
- Keep the sampled current direction when a measured peak or minimum refines an axial speed in turning flow. ([#607](https://github.com/openwatersio/slackwater/pull/607))
- Find extremes without building the prediction timeline, so a 19-year extremes search no longer allocates a million unused timestamps. ([#373](https://github.com/openwatersio/slackwater/pull/373))
- Predictions with the M1 constituent no longer drift out of phase. M1's nodal correction counted the lunar perigee twice, in both the IHO and Schureman sets, and Schureman's M1 also jumped 180° twice in each 8.85-year perigee cycle and had a slightly wrong amplitude factor. A caller's own M1 defined without the perigee in its argument keeps the formula as written. ([#552](https://github.com/openwatersio/slackwater/pull/552))

  At stations with a large M1, tide heights move by up to about 15 cm and slack times in strong passes by up to about 12 minutes, mostly closer to NOAA's published predictions. M1 phases fitted with an earlier engine were fitted against the double-counted correction, so refit them. M1 fitted with Schureman's corrections also had the wrong amplitude factor, so refit its amplitude as well as its phase.

- Predict M3, S3 and M7 at Schureman's phase, 1.5 times M2's or S2's argument and 3.5 times M2's. They were 180° off, which put up to twice their amplitude into predictions. NOAA publishes M3 at this phase, and so do XTide and the IOS package. Stored phases for these lines that were fitted with an earlier engine, or converted to match it, need turning by 180°: this includes TICON's M3 and S3 in `@slackwater/database` builds made for an earlier engine. CHS tide fits from `chsTideFit` have no stamp to mark them stale, so fit any saved one again. ([#537](https://github.com/openwatersio/slackwater/pull/537))
- NOAA's shallow-water compounds at Anchorage predict with the right phase, in the TypeScript, Swift and Kotlin engines. MLN2S2, 2NMLS6, 2MLNS6, 3MLS6 and 4MLS8 have their own definitions, so they no longer stand for 3MS2, 3MNS6, 4MS6, 2Mnu6 and 3Mnu8, which share their speeds. ML4, MKL2S2, 3ML8, MSK5 and MP1 take their members' phase constants, 3KM5 is built from K1+M2+K2, and RP1 takes psi1's argument. Refit any of these constituents fitted with an earlier engine. A caller's own definition that lists one of the five names as an alias of the line it shared now replaces two catalog entries, and the engine refuses it. ([#566](https://github.com/openwatersio/slackwater/pull/566))
- Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError. ([#598](https://github.com/openwatersio/slackwater/pull/598))
- Place `slackWindows` edges correctly when the current reverses and crosses the threshold within one sample step. The edge now comes from the signed speed, as in `slackWindowAround`, instead of landing late or early. ([#512](https://github.com/openwatersio/slackwater/pull/512))
- Keep subordinate high and low waters in chronological order within the requested prediction window, including turns whose reference times lie outside it. ([#602](https://github.com/openwatersio/slackwater/pull/602))
- Apply ratio subordinate height offsets to the height above chart datum, so a ratio subordinate predicts the same tide in every datum. A ratio subordinate whose chart datum is missing from its datums now throws. ([#367](https://github.com/openwatersio/slackwater/pull/367))
- Predict TICON's 3N2 on its own line at 28.4350877°/h with a 90° phase constant instead of folding it into MKS2. ([#365](https://github.com/openwatersio/slackwater/pull/365))
- Preserve measured current speed when the direction is unknown, without inventing slack or a comfort window. ([#569](https://github.com/openwatersio/slackwater/pull/569))
- `getWaterLevelAtTime` returns the water level at the requested time instead of at the preceding 10-minute mark. ([#368](https://github.com/openwatersio/slackwater/pull/368))

## 2.0.0-beta.1

### Minor Changes

- `datumUnavailable(station, datum)` gives the reason a station's levels can't be given in a datum, the same message the prediction methods throw, or `undefined` when the station has a level for that datum and for MSL. ([#647](https://github.com/openwatersio/slackwater/pull/647))

### Patch Changes

- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- Refit saved models that were fitted with the default IHO corrections and include J1 or a line that takes its correction from J1: chi1, phi1, theta1, NJ1, KJ2, their aliases, or your own definitions with J1 as a member. The fitted amplitudes of the built-in lines are 7 to 10% too small for the corrected engine. ([#654](https://github.com/openwatersio/slackwater/pull/654))

  - In TypeScript, `fitVersion` is raised. Swift and Kotlin have no equivalent, so check the names in any saved `fit` result.
  - `ChsTideFit` includes J1 and has no stamp. Refit every saved model.
  - `ChsCurrentFit` includes J1 too. Its stamp changes, and now also tracks changes to each basis line's nodal formula. Refit models saved under an earlier stamp, and regenerate any bundled validation results tied to it.

  J1's IHO amplitude factor was 8 to 11% too large, in predictions and fits, because the IHO list transposes two digits of its constant: 1.1029 for 1.0129. Predictions from published constants now give these lines the right size.

## 2.0.0-beta.0

### Major Changes

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))

## 1.0.0-beta.20

### Minor Changes

- [#627](https://github.com/openwatersio/slackwater/pull/627) [`5a9e0de`](https://github.com/openwatersio/slackwater/commit/5a9e0de0541cdab6fdf79f735e04320b648a3c17) Thanks [@eddycoriolis](https://github.com/eddycoriolis)! - Report the exact fitted design's condition number and worst coefficient correlation, and let constituent selection apply a caller-chosen correlation bound to sparse records. Selection now refits until every retained constituent satisfies the requested SNR, even without a correlation bound; this selection change is reflected in fit version 2.

### Patch Changes

- [#629](https://github.com/openwatersio/slackwater/pull/629) [`52c9046`](https://github.com/openwatersio/slackwater/commit/52c904693498dc1d3fbb74c665270d61ecc1e669) Thanks [@eddycoriolis](https://github.com/eddycoriolis)! - Condition constituent selection against the coefficient-correlation bound before applying SNR, so inflated confidence intervals from an unresolved basis do not remove real lines.

## 1.0.0-beta.19

### Patch Changes

- [#607](https://github.com/openwatersio/slackwater/pull/607) [`080dae7`](https://github.com/openwatersio/slackwater/commit/080dae730d18310f40aa1e505025527b4b15f568) Thanks [@clarkbw](https://github.com/clarkbw)! - Keep the sampled current direction when a measured peak or minimum refines an axial speed in turning flow.

## 1.0.0-beta.18

### Minor Changes

- [#601](https://github.com/openwatersio/slackwater/pull/601) [`bfe73f9`](https://github.com/openwatersio/slackwater/commit/bfe73f9d62faa93f0885581e81b224634e78687b) Thanks [@clarkbw](https://github.com/clarkbw)! - Prepare a subordinate tide curve once per chart window and read its height as the selected time moves in TypeScript, Swift, and Kotlin.

- [#597](https://github.com/openwatersio/slackwater/pull/597) [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef) Thanks [@clarkbw](https://github.com/clarkbw)! - Predict NOAA tides using January 1 equilibrium arguments and July 2 nodal corrections for each UTC calendar year. Pass `nodal: "yearly"` to a tide predictor, or use station records that declare `tide_nodal: "yearly"`. Swift and Kotlin tide stations expose the same mode.

### Patch Changes

- [#598](https://github.com/openwatersio/slackwater/pull/598) [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12) Thanks [@clarkbw](https://github.com/clarkbw)! - Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError.

- [#602](https://github.com/openwatersio/slackwater/pull/602) [`3330bc8`](https://github.com/openwatersio/slackwater/commit/3330bc83e64f6b074ea192d2755a8dcee1ef0d4b) Thanks [@clarkbw](https://github.com/clarkbw)! - Keep subordinate high and low waters in chronological order within the requested prediction window, including turns whose reference times lie outside it.

## 1.0.0-beta.17

### Minor Changes

- [#594](https://github.com/openwatersio/slackwater/pull/594) [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96) Thanks [@bkeepers](https://github.com/bkeepers)! - Add the `rowCacheBytes` fit option: how much memory a fit may keep its design rows in between passes, outside JavaScript's heap. Robust fits, fits with intervals (`selectConstituents` among them) and large fits keep up to 256 MiB by default, so a 19-year robust selection now peaks near 700 MB where it took about 220 MB; set it to 0 to keep none, at two to three times the time.

- [#594](https://github.com/openwatersio/slackwater/pull/594) [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96) Thanks [@bkeepers](https://github.com/bkeepers)! - Add `fitVersion`, raised when a release moves what `fit` or `selectConstituents` returns, or the levels and extremes predicted from fitted constants, past the tolerances its test fixture records, or is meant to change them, so code that stores fits and scores from them can tell when to refit without refitting on every release. This release moves results at about 1e-12 of the levels' scale and keeps version 1.

- [#580](https://github.com/openwatersio/slackwater/pull/580) [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a) Thanks [@clarkbw](https://github.com/clarkbw)! - Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set.

  Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.

### Patch Changes

- [#594](https://github.com/openwatersio/slackwater/pull/594) [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96) Thanks [@bkeepers](https://github.com/bkeepers)! - Fit long records several times faster. A 19-year hourly fit of about 300 constituents with `robust` and `confidence` takes about a fifth of the time it did with the default `rowCacheBytes`, and a seventh with 512 MiB. Its constants agreed with the earlier ones to about 1e-11 of the levels' scale in every case measured; that is a measurement, not a bound. A large plain fit whose columns are near dependent takes about a tenth longer, since the faster solver is tried first.

## 1.0.0-beta.16

### Patch Changes

- [#512](https://github.com/openwatersio/slackwater/pull/512) [`3361a3d`](https://github.com/openwatersio/slackwater/commit/3361a3de4f8ad98fe1f0b6e6d1d07eb047434e81) Thanks [@yo-devloper](https://github.com/yo-devloper)! - Place `slackWindows` edges correctly when the current reverses and crosses the threshold within one sample step. The edge now comes from the signed speed, as in `slackWindowAround`, instead of landing late or early.

## 1.0.0-beta.15

### Minor Changes

- [#564](https://github.com/openwatersio/slackwater/pull/564) [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d) Thanks [@bkeepers](https://github.com/bkeepers)! - Predict with Foreman's nodal corrections, so constants fitted with t_tide or UTide, such as Kartverket's, predict the way they were fitted. `createTidePredictor` and `createCurrentPredictor` take `nodeCorrections: "foreman"` with the site's `latitude`, and `useStation` and `useCurrentStation` use the latitude of the station the constants belong to. As `fit` does, the predictors refuse names t_tide gives other lines, Sa, S1 and OQ2, and refuse its H1 and H2 rather than drop them. Phases t_tide publishes for O2 and M7 are on other arguments than the engine's.

- [#564](https://github.com/openwatersio/slackwater/pull/564) [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d) Thanks [@bkeepers](https://github.com/bkeepers)! - The predictors check `nodeCorrections` as `fit` does. An unknown set throws a `RangeError` beginning with `invalidNodeCorrections`, and a `latitude` given without Foreman's set throws `invalidLatitude`. A null or empty set still means IHO's.

### Patch Changes

- [#569](https://github.com/openwatersio/slackwater/pull/569) [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a) Thanks [@clarkbw](https://github.com/clarkbw)! - Preserve measured current speed when the direction is unknown, without inventing slack or a comfort window.

## 1.0.0-beta.14

### Major Changes

- [#549](https://github.com/openwatersio/slackwater/pull/549) [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229) Thanks [@clarkbw](https://github.com/clarkbw)! - Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains.

### Minor Changes

- [#554](https://github.com/openwatersio/slackwater/pull/554) [`835c3a4`](https://github.com/openwatersio/slackwater/commit/835c3a4f17bf03156b41026c4e6e2b7f177af96a) Thanks [@bkeepers](https://github.com/bkeepers)! - `fit` takes `nodeCorrections`: IHO's (the default), Schureman's, or Foreman's satellite corrections at the site's `latitude`, as t_tide and UTide use. With it, a fit can be compared with the constants agencies using Foreman's method publish. With Foreman's set, `fit` refuses the catalog's Sa, S1 and OQ2 (`notForemanLine`), since t_tide's lines by those names are SA_KV, S1_KV and OQ2_KV. The engine exports `foreman(latitude)` and `foremanLines`, the map from Foreman's names to the catalog's.

  `selectConstituents` with Foreman's nodal corrections and no `candidates` takes the lines t_tide fits: SA_KV, S1_KV, alpha2, M(KS)2 and OQ2_KV for Foreman's Sa, S1, H1, H2 and OQ2. A caller's own definition under one of those names, or one of their aliases, keeps its place. The default list is unchanged for IHO and Schureman.

  `fit` takes `nodal: "yearly"`, which takes each year's arguments at January 1 and f and u at July 2, as NOAA analyzes a year of observations. With it, one-year fits can be averaged as NOAA does to publish a station's constants.

### Patch Changes

- [#552](https://github.com/openwatersio/slackwater/pull/552) [`f213d74`](https://github.com/openwatersio/slackwater/commit/f213d7452156267c9f79af1190fb48e6f680e6b2) Thanks [@bkeepers](https://github.com/bkeepers)! - Predictions with the M1 constituent no longer drift out of phase. M1's nodal correction counted the lunar perigee twice, in both the IHO and Schureman sets, and Schureman's M1 also jumped 180° twice in each 8.85-year perigee cycle and had a slightly wrong amplitude factor. A caller's own M1 defined without the perigee in its argument keeps the formula as written.

  At stations with a large M1, tide heights move by up to about 15 cm and slack times in strong passes by up to about 12 minutes, mostly closer to NOAA's published predictions. M1 phases fitted with an earlier engine were fitted against the double-counted correction, so refit them. M1 fitted with Schureman's corrections also had the wrong amplitude factor, so refit its amplitude as well as its phase.

- [#566](https://github.com/openwatersio/slackwater/pull/566) [`4065e13`](https://github.com/openwatersio/slackwater/commit/4065e136d98a579ae5f8ab4ad96bf9fc6070225b) Thanks [@bkeepers](https://github.com/bkeepers)! - NOAA's shallow-water compounds at Anchorage predict with the right phase, in the TypeScript, Swift and Kotlin engines. MLN2S2, 2NMLS6, 2MLNS6, 3MLS6 and 4MLS8 have their own definitions, so they no longer stand for 3MS2, 3MNS6, 4MS6, 2Mnu6 and 3Mnu8, which share their speeds. ML4, MKL2S2, 3ML8, MSK5 and MP1 take their members' phase constants, 3KM5 is built from K1+M2+K2, and RP1 takes psi1's argument. Refit any of these constituents fitted with an earlier engine. A caller's own definition that lists one of the five names as an alias of the line it shared now replaces two catalog entries, and the engine refuses it.

## 1.0.0-beta.13

### Minor Changes

- [#532](https://github.com/openwatersio/slackwater/pull/532) [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e) Thanks [@bkeepers](https://github.com/bkeepers)! - `selectConstituents` chooses which constituents a record can resolve, from Foreman's standard list by the Rayleigh criterion and a signal-to-noise cut, fits them, and says why each candidate was left out.

- [#532](https://github.com/openwatersio/slackwater/pull/532) [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e) Thanks [@bkeepers](https://github.com/bkeepers)! - `fit` takes per-sample `weights`, fits robustly with `robust: true`, drops constituents the record can't separate with `dropDependent: true` instead of failing, and gives each constituent a 95% confidence interval and signal-to-noise ratio with `confidence: true`. `HarmonicFit` gains a required `dropped` list, so code that builds a `HarmonicFit` by hand must add it.

## 1.0.0-beta.12

### Major Changes

- [#531](https://github.com/openwatersio/slackwater/pull/531) [`c63b56a`](https://github.com/openwatersio/slackwater/commit/c63b56a9b8415dfb333de8b9b04df4641ddc707b) Thanks [@bkeepers](https://github.com/bkeepers)! - Breaking change for code that imports the catalog's types or calls methods on the `constituents` map: `DefineConstituentOptions` is now `ConstituentDefinition`, with Doodson `coefficients` in place of `xdo` and explicit `members` in place of `nodalCorrection`, and the `XDO` and `NodalCorrectionCode` types are gone. The exported `constituents` map has no prototype, so use `Object.hasOwn(constituents, name)` rather than `constituents.hasOwnProperty(name)`. Predictions are unchanged.

### Minor Changes

- [#531](https://github.com/openwatersio/slackwater/pull/531) [`58b2d19`](https://github.com/openwatersio/slackwater/commit/58b2d19dff256b88cabf97d4fb4ca6b6e8615f0b) Thanks [@bkeepers](https://github.com/bkeepers)! - Predict and fit constituents the catalog doesn't have, or defines differently. `createTidePredictor`, `createCurrentPredictor` and `fit` take a `definitions` option with each constituent's speed, Doodson coefficients and nodal-correction members, and `defineConstituents` builds the same models directly.

### Patch Changes

- [#537](https://github.com/openwatersio/slackwater/pull/537) [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6) Thanks [@bkeepers](https://github.com/bkeepers)! - `chsCurrentFit.stamp` also changes when the catalog changes a basis line's speed, argument or nodal members, and this release changes it because M3 is in the basis. Treat CHS current fits saved under an earlier stamp as unfitted and fit them again; an M3 phase from the old argument would be predicted 180° off.

- [#537](https://github.com/openwatersio/slackwater/pull/537) [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6) Thanks [@bkeepers](https://github.com/bkeepers)! - Predict M3, S3 and M7 at Schureman's phase, 1.5 times M2's or S2's argument and 3.5 times M2's. They were 180° off, which put up to twice their amplitude into predictions. NOAA publishes M3 at this phase, and so do XTide and the IOS package. Stored phases for these lines that were fitted with an earlier engine, or converted to match it, need turning by 180°: this includes TICON's M3 and S3 in `@slackwater/database` builds made for an earlier engine. CHS tide fits from `chsTideFit` have no stamp to mark them stale, so fit any saved one again.

## 1.0.0-beta.11

### Major Changes

- [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce) Thanks [@clarkbw](https://github.com/clarkbw)! - Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum.

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

### Patch Changes

- [#525](https://github.com/openwatersio/slackwater/pull/525) [`743e02d`](https://github.com/openwatersio/slackwater/commit/743e02db52922a12d1a9be344ee1c423fc5b865d) Thanks [@clarkbw](https://github.com/clarkbw)! - `fit` evaluates the astronomy once per sample and solves with its own batched QR, so a 210-day fit runs about three times faster, and `@slackwater/engine` no longer depends on `ml-matrix`.

## 1.0.0-beta.10

### Minor Changes

- [#513](https://github.com/openwatersio/slackwater/pull/513) [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c) Thanks [@clarkbw](https://github.com/clarkbw)! - Read the water at an instant from a timeline and its events: current state, speed, full vector speed and Set; tide state, height and rate; slack windows around each slack event; sampled tide rates and flow peaks; swing ranges and percentile ranks. These are the calculations the Slackwater apps use, with no framework dependency.

### Patch Changes

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speeds and flood, ebb, and slack events retain their major-axis meaning.

  CLI text identifies slack-window thresholds as major-axis speed. The current-station API schema documents both axes.

## 1.0.0-beta.9

### Minor Changes

- [#502](https://github.com/openwatersio/slackwater/pull/502) [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb) Thanks [@clarkbw](https://github.com/clarkbw)! - Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood, ebb, and slack events continue to use signed major-axis speed.

## 1.0.0-beta.8

### Minor Changes

- [#466](https://github.com/openwatersio/slackwater/pull/466) [`7f8a8d6`](https://github.com/openwatersio/slackwater/commit/7f8a8d6b7c037f3e0b3f34296e73bf4fdebe6d4c) Thanks [@clarkbw](https://github.com/clarkbw)! - Add `chsCurrentFit.stamp`, which identifies the CHS current gate recipe. It changes whenever the recipe or the fitting and prediction code would move a fixed synthetic gate's predicted velocity by 1e-4 kn or more, a slack or peak by 30 seconds or more, or a peak's speed by 0.001 kn or more, so a fitted model and a validation result can record which recipe they came from. SlackwaterKit and the Kotlin engine export the same value as `ChsCurrentFit.stamp` and `ChsCurrentFit.STAMP`.

## 1.0.0-beta.7

### Minor Changes

- [#435](https://github.com/openwatersio/slackwater/pull/435) [`212f15e`](https://github.com/openwatersio/slackwater/commit/212f15e2c99970c8d0dbb281e4e99583a5fdc5ae) Thanks [@clarkbw](https://github.com/clarkbw)! - Add `chsCurrentFit` and `projectChsCurrent`, the recipe every Slackwater client uses to fit a Canadian Hydrographic Service current gate: IWLS `wcsp1` speed and `wcdp1` direction projected onto the gate's flood axis, fitted with `fit(samples, chsCurrentFit.basis)` over one of `chsCurrentFit.days`. SlackwaterKit and the Kotlin engine export the same as `ChsCurrentFit`, and the Kotlin engine adds `HarmonicSample`.

- [#429](https://github.com/openwatersio/slackwater/pull/429) [`4a061eb`](https://github.com/openwatersio/slackwater/commit/4a061ebff84cf9eacebfd9a65c64a2b025a59226) Thanks [@clarkbw](https://github.com/clarkbw)! - Add `chsTideFit`, the recipe every Slackwater client uses to fit a Canadian Hydrographic Service tide port: `fit(samples, chsTideFit.basis)` over `chsTideFit.days` of IWLS `wlp` predictions on a `chsTideFit.sampleMinutes` grid. SlackwaterKit and the Kotlin engine export the same values as `ChsTideFit`.

- [#448](https://github.com/openwatersio/slackwater/pull/448) [`9a1c16b`](https://github.com/openwatersio/slackwater/commit/9a1c16b1e64485a70d3a8c88038804468a82f7ed) Thanks [@clarkbw](https://github.com/clarkbw)! - A harmonic station's tide extremes and current maxima no longer depend on the window asked for: once windows are widened to whole 10-minute steps, the extremes of any window are exactly the extremes of a longer window that fall inside it. Each UTC day is searched from its own midnight, and each extreme is kept by its persistence, judged from the turning points around it (up to 32 days away at micro-tidal stations) rather than from the window's edges. Highs and lows now alternate at every station in the database over 2025–2026. A threshold of zero returns every turning point, unfiltered. Turning points move by up to about half a second, and 84 of 6,135 stations report a few more or fewer extremes in a year. The Swift and Kotlin engines change the same way.

  Node corrections now follow a timeline whose steps are longer than a day. They had fallen one day further behind with each such step, so a year of two-day steps ended with node factors about six months old. TypeScript and Swift now match Kotlin here.

- [#448](https://github.com/openwatersio/slackwater/pull/448) [`246cf14`](https://github.com/openwatersio/slackwater/commit/246cf14c3fadaf62a0204fe87c0f2996b85bea2c) Thanks [@clarkbw](https://github.com/clarkbw)! - Eight constituents with no numerical Doodson number in the IHO list (3(SM)N2, (SK)K5, 5MSN10, 4M2SN10, 3N2MS12, MA12, 4ML12 and 5MSN12) now take their equilibrium argument from IHO's alphabetical code, except that 3N2MS12 follows its listed speed where its code disagrees. Their phases had advanced at a different rate from their listed speeds, so a prediction using them depended on when it started. `fit` now accepts 3(SM)N2, (SK)K5, 4ML12 and 5MSN12, which it rejected as `rankDeficient` for want of an equilibrium argument. No station in the database uses any of the eight.

### Patch Changes

- [#449](https://github.com/openwatersio/slackwater/pull/449) [`6ee44d4`](https://github.com/openwatersio/slackwater/commit/6ee44d4754ad4901bb104c7a4cf2f3fbc4316cee) Thanks [@clarkbw](https://github.com/clarkbw)! - A tide turn that falls on 00:00 UTC is no longer lost. Each UTC day's search used its own parameters at midnight, so a turn that the two days' parameters placed a second apart on either side of midnight changed sign in neither day; the filter then dropped the opposite turn next to it as well, and a real high and low disappeared together. Each day's first bracket now opens on the previous day's slope at midnight, so the turn is found once. The Swift and Kotlin engines change the same way.

## 1.0.0-beta.6

### Minor Changes

- [#347](https://github.com/openwatersio/slackwater/pull/347) [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38) Thanks [@bkeepers](https://github.com/bkeepers)! - Add tidal current prediction: harmonic current stations (`createCurrentPredictor`, `useCurrentStation`), NOAA subordinate reductions (`createSubordinateCurrentPredictor`), slack/max flood/max ebb events, signed speed timelines in knots, and the `slackWindows` helper. The `slackwater` package gains `getCurrentEventsPrediction`, `getCurrentTimelinePrediction`, `nearestCurrentStation`, `currentStationsNear`, `findCurrentStation`, `currentStationUnavailable`, and `parseCurrentBin`. Location lookups skip secondary depth bins and stations that can't be predicted, such as Canadian Hydrographic Service stations. Flood and ebb directions are optional, and events leave out a direction the station doesn't publish.

### Patch Changes

- [#383](https://github.com/openwatersio/slackwater/pull/383) [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f) Thanks [@bkeepers](https://github.com/bkeepers)! - Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm.

## 1.0.0-beta.5

### Patch Changes

- [#374](https://github.com/openwatersio/slackwater/pull/374) [`ac0f9e0`](https://github.com/openwatersio/slackwater/commit/ac0f9e07edbf132a18bc0bbff35a05d9b48ad86b) Thanks [@clarkbw](https://github.com/clarkbw)! - Locate each extreme with Illinois regula falsi instead of bisection. It needs about 4 evaluations per extreme instead of 12, which makes long extremes searches about 20% faster, and it places extremes closer to the true turn.

## 1.0.0-beta.4

### Patch Changes

- [#373](https://github.com/openwatersio/slackwater/pull/373) [`b70f1c6`](https://github.com/openwatersio/slackwater/commit/b70f1c634fbed88cc6a937d812caf8bf1ebf3250) Thanks [@clarkbw](https://github.com/clarkbw)! - Filter spurious extremes with a heap instead of rescanning the list after every removal, so a multi-year search over a station with many small turns no longer slows quadratically.

- [#373](https://github.com/openwatersio/slackwater/pull/373) [`8faa6a8`](https://github.com/openwatersio/slackwater/commit/8faa6a88c931989f1dc49b72c9c9c2c4c9e92e65) Thanks [@clarkbw](https://github.com/clarkbw)! - Find extremes without building the prediction timeline, so a 19-year extremes search no longer allocates a million unused timestamps.

## 1.0.0-beta.3

### Patch Changes

- [#366](https://github.com/openwatersio/slackwater/pull/366) [`7719470`](https://github.com/openwatersio/slackwater/commit/77194704cc28d98272e38c61d52e50ca41d0c799) Thanks [@clarkbw](https://github.com/clarkbw)! - Fix extremes predictions that list two highs or two lows in a row. The spurious-extreme filter removes a sub-threshold low and high together, so it never leaves two of a kind side by side, and a shallow double high water reports the higher of its two highs. Extremes near the start and end of a window are judged against the tide beyond it, so a short window reports the same extremes as a longer one.

- [#367](https://github.com/openwatersio/slackwater/pull/367) [`95c1fe3`](https://github.com/openwatersio/slackwater/commit/95c1fe3978549e47063a3a28e5669ef65b958100) Thanks [@clarkbw](https://github.com/clarkbw)! - Apply ratio subordinate height offsets to the height above chart datum, so a ratio subordinate predicts the same tide in every datum. A ratio subordinate whose chart datum is missing from its datums now throws.

- [#365](https://github.com/openwatersio/slackwater/pull/365) [`c97fa13`](https://github.com/openwatersio/slackwater/commit/c97fa1326432edd788ea358a81daa2af7480cb59) Thanks [@clarkbw](https://github.com/clarkbw)! - Predict TICON's 3N2 on its own line at 28.4350877°/h with a 90° phase constant instead of folding it into MKS2.

- [#368](https://github.com/openwatersio/slackwater/pull/368) [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e) Thanks [@clarkbw](https://github.com/clarkbw)! - `getWaterLevelAtTime` returns the water level at the requested time instead of at the preceding 10-minute mark.

## 1.0.0-beta.2

### Minor Changes

- [#341](https://github.com/openwatersio/slackwater/pull/341) [`0d41099`](https://github.com/openwatersio/slackwater/commit/0d4109957462b7a2de9af313eea36eba5dab1045) Thanks [@clarkbw](https://github.com/clarkbw)! - Add full-rank harmonic fitting for heights and signed velocities, with per-sample astronomy and shared Swift parity fixtures.

## 1.0.0-beta.1

### Major Changes

- [#339](https://github.com/openwatersio/slackwater/pull/339) [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2) Thanks [@bkeepers](https://github.com/bkeepers)! - Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`.

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and its CSS variables from `--neaps-*` to `--slackwater-*`.

### Minor Changes

- [#340](https://github.com/openwatersio/slackwater/pull/340) [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035) Thanks [@bkeepers](https://github.com/bkeepers)! - Upgrade to @neaps/tide-database 0.10, which adds current stations to the database. Station lookups and predictions filter to tide stations, and `Station.disclaimers` is now optional.

### Patch Changes

- [#340](https://github.com/openwatersio/slackwater/pull/340) [`afab97b`](https://github.com/openwatersio/slackwater/commit/afab97bda2bdbad8736fc5779d3736afba69340d) Thanks [@bkeepers](https://github.com/bkeepers)! - Recognize the five harmonic constituent variants published by Kartverket.

## 0.11.0

### Minor Changes

- [#301](https://github.com/openwatersio/neaps/pull/301) [`36a0b23`](https://github.com/openwatersio/neaps/commit/36a0b23a3f9b69fa52efc59cc62b877b0f90c7db) Thanks [@bkeepers](https://github.com/bkeepers)! - Drop the CommonJS builds; all neaps packages are now ESM-only. The CJS entries
  can't survive their dependencies going ESM-only, since they load them with
  `require()`. CommonJS consumers on Node 20.19+ / 22.12+ can still `require()`
  these packages via Node's `require(esm)` support.

## 0.10.0

### Minor Changes

- [#198](https://github.com/openwatersio/neaps/pull/198) [`cd1341b`](https://github.com/openwatersio/neaps/commit/cd1341bc44e63398273dab4d2960c1437a15e518) Thanks [@bkeepers](https://github.com/bkeepers)! - Moved `useStation` into @neaps/tide-predictor so it can be used without the heavy dependency of @neaps/tide-database.

  Subordinate stations now use the `datums` and `harmonic_constituents` included in @neaps/tide-database 0.8 instead of resolving them from the reference station at prediction time.

## 0.9.0

### Minor Changes

- [#220](https://github.com/openwatersio/neaps/pull/220) [`c1f0144`](https://github.com/openwatersio/neaps/commit/c1f014473b63d0720f0f313b4c9d6b1b50d00a72) Thanks [@bkeepers](https://github.com/bkeepers)! - Filter spurious extremes from tide predictions using prominence threshold and minimum temporal gap criteria.

### Patch Changes

- [#234](https://github.com/openwatersio/neaps/pull/234) [`6feeca0`](https://github.com/openwatersio/neaps/commit/6feeca09bed1be0dde7b529965427655db004fbe) Thanks [@bkeepers](https://github.com/bkeepers)! - Align timeline predictions to clock boundaries based on `timeFidelity`. For example, with the default timeFidelity of 600 seconds, predictions now fall on :00, :10, :20, :30, :40, :50 past the hour regardless of the requested start time. The start time will always snap to the previous clock boundary, and the end time will snap to the next clock boundary.

- [#257](https://github.com/openwatersio/neaps/pull/257) [`ccb662f`](https://github.com/openwatersio/neaps/commit/ccb662ff1742fcd504b8dcbdf876781a96ca4e71) Thanks [@bkeepers](https://github.com/bkeepers)! - Fix incorrect division for milleseconds in JD function (Thanks @dartheditous)

- [#253](https://github.com/openwatersio/neaps/pull/253) [`764b8c0`](https://github.com/openwatersio/neaps/commit/764b8c0dd0fb07bad272fcc4a39f6bd1af97814a) Thanks [@bkeepers](https://github.com/bkeepers)! - Update T3, R3, 3N2, and 3L2 constituent definitions from TICON manual

## 0.8.0

### Minor Changes

- [#227](https://github.com/openwatersio/neaps/pull/227) [`b3efa7c`](https://github.com/openwatersio/neaps/commit/b3efa7cf2460f5f21e490b42f81782878f65d7ed) Thanks [@bkeepers](https://github.com/bkeepers)! - Add support for timeline predictions with offsets.

  `getTimelinePrediction` now accepts an `offsets` option for subordinate stations, using proportional domain-mapping to interpolate between reference station extremes with time and height adjustments.

## 0.7.0

### Minor Changes

- [#213](https://github.com/openwatersio/neaps/pull/213) [`9f3fdf6`](https://github.com/openwatersio/neaps/commit/9f3fdf6785492a97dae717a6257c5358fc661e07) Thanks [@bkeepers](https://github.com/bkeepers)! - Speed up extremes detection by ~100x, deprecate `timeFidelity` option on `getExtremesPrediction`, which will always be <1s now.

## 0.6.0

### Minor Changes

- [#208](https://github.com/openwatersio/neaps/pull/208) [`355f696`](https://github.com/openwatersio/neaps/commit/355f6960af6fc6cd9a5c3d592b5303bb0e4485e9) Thanks [@bkeepers](https://github.com/bkeepers)! - Replace constituent definitions with the [IHO TWCWG (International Hydrographic Organization Tidal and Water Level Working Group) constituent list](https://github.com/openwatersio/neaps/blob/main/docs/TWCWG_Constituent_list.md).

  There are lot of implementation details that changed, but the highlights are:
  1. Switched from ~60 hand-coded constituents to 395 IHO standard constituents (6.6x increase).
  2. Switched to IHO standard nodal correction formulas described in Annex A, which use simplified Fourier series formulas and are the International standard used by hydrographic offices worldwide.
  3. Implemented the IHO Annex B rules for resolving compound constituent members. This allows for much more comprehensive tidal predictions that include minor constituents that can have significant local effects.

  ## Benchmark Results

  Most importantly, the new implementation delivers significantly improved accuracy when comparing predictions to NOAA, with a 60% reduction in median height error (22.3mm to 8.7mm) and a 60% reduction in timing error (15 min to 6 min) at the 95th percentile.

  | Metric                                     | Before  | After       | Improvement |
  | ------------------------------------------ | ------- | ----------- | ----------- |
  | **Median height error (MAE p50)**          | 22.3 mm | **8.7 mm**  | **↓ 60.9%** |
  | **95th percentile height error (MAE p95)** | 45.4 mm | **23.9 mm** | **↓ 47.4%** |
  | **RMSE (median)**                          | 25.4 mm | **10.3 mm** | **↓ 59.6%** |
  | **Median timing error (p95)**              | 15 min  | **6 min**   | **↓ 60.0%** |

- [#212](https://github.com/openwatersio/neaps/pull/212) [`ebb5dc0`](https://github.com/openwatersio/neaps/commit/ebb5dc02c9e4123bf6bd0ed4fd70531a5aa7eb79) Thanks [@bkeepers](https://github.com/bkeepers)! - Export constituents, deprecate default export

  ```diff
  -import tidePredictor from "@neaps/tide-predictor";
  +import { createTidePredictor } from "@neaps/tide-predictor";
  ```

## 0.5.0

### Minor Changes

- Add constituents to support TICON data #186

### Patch Changes

- Add MP1 constituent
