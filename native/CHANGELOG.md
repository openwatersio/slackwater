# Slackwater for Swift and Kotlin

## 2.0.0-beta.1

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

- Swift apps upgrading from Neaps should use `https://github.com/openwatersio/slackwater.git`. In SwiftPM, use `from: "2.0.0"` for stable releases or `exact:` with the tag’s version, omitting the leading `v`, to pin a beta. Select `.product(name: "SlackwaterKit", package: "slackwater")` and replace `import Neaps` with `import SlackwaterKit`. ([#339](https://github.com/openwatersio/slackwater/pull/339))
- Refit CHS current models with an old recipe stamp and regenerate any bundled validation results tied to that stamp. Swift’s `ChsCurrentFit.stamp` and Kotlin’s `ChsCurrentFit.STAMP` now track changes to each basis line’s speed, argument and nodal members. The M3 correction changes this release’s stamp. ([#537](https://github.com/openwatersio/slackwater/pull/537))
- Handle `minFlood` and `minEbb` in Swift and `MIN_FLOOD` and `MIN_EBB` in Kotlin when switching over current events and reading states. These mark lulls without a reversal. `maxima` now returns only peaks. Use `events` to keep the lulls when drawing a curve. ([#527](https://github.com/openwatersio/slackwater/pull/527))
- Pass both samples and events to `currentWindows` to find low-speed windows and their `slackTimes`. Windows use full speed. At a rotary current’s major-axis crossing, the engines report slack only if the minor-axis speed is below 1e-7 kn in magnitude. In Swift, use `axisEventsForReduction(from:to:)` when sharing a reference scan across subordinate stations. ([#549](https://github.com/openwatersio/slackwater/pull/549))
- Rebuild consumers of Kotlin’s `IwlsStation`. Java callers must pass the station code as the sixth constructor argument, or `null` if unknown. Use `station(code, series)` to look up a five-digit code and `waterLevelObservations(stationId, window)` for up to a week of readings with `qcFlagCode`. Both calls share the prediction client’s pacing and retries. ([#624](https://github.com/openwatersio/slackwater/pull/624))
- Predictions with the M1 constituent no longer drift out of phase in the Swift and Kotlin engines. M1's nodal correction counted the lunar perigee twice. A caller's own M1 defined without the perigee in its argument keeps the formula as written. Refit any M1 phase fitted with an earlier engine. ([#552](https://github.com/openwatersio/slackwater/pull/552))
- Refit models or add 180° once to M3, S3 and M7 phases fitted with or converted for the old catalog. This includes TICON’s M3 and S3 in older `@slackwater/database` builds. Check saved `ChsTideFit` models explicitly because they have no stamp. Skip this adjustment if your reader already converts the phases to Schureman’s convention. ([#537](https://github.com/openwatersio/slackwater/pull/537))
- Rebuild Kotlin consumers because `CurrentPoint.copy` changed. When copying a point with a new signed speed, supply the matching magnitude, direction and `magnitudeIsKnown` flag. In both engines set `magnitudeIsKnown` to `true` for a measured current speed with unknown direction to avoid a false bearing or slack. ([#569](https://github.com/openwatersio/slackwater/pull/569))
- Refit any saved MLN2S2, 2NMLS6, 2MLNS6, 3MLS6, 4MLS8, ML4, MKL2S2, 3ML8, MSK5, MP1, 3KM5 or RP1 constants fitted with an earlier engine. Both engines now use the corrected phases for NOAA’s shallow-water compounds at Anchorage. The first five have distinct catalog entries. Remove aliases that combine them with 3MS2, 3MNS6, 4MS6, 2Mnu6 or 3Mnu8 respectively, since definitions that replace two entries are rejected. ([#566](https://github.com/openwatersio/slackwater/pull/566))
- Predict tides and tidal currents with Schureman’s nodal corrections in Swift and Kotlin, for harmonic constants analyzed with those formulas. ([#579](https://github.com/openwatersio/slackwater/pull/579))

  Handle the new Schureman case when rebuilding a consumer that switches exhaustively over `NodeCorrections`.

### Minor Changes

- Pass `definitions` to `Station`, `CurrentStation` or `fit` to add or override constituents. Invalid definitions throw `ConstituentDefinitionError` in Swift or `ConstituentDefinitionException` in Kotlin. Swift treats canonically equivalent Unicode names as the same key. ([#531](https://github.com/openwatersio/slackwater/pull/531))
- Supply minor-axis constituents, mean flow and azimuth to predict rotary current speed and direction. Timelines retain signed major-axis speed. In Swift, pass `nil` for an unknown bearing because zero means north. ([#502](https://github.com/openwatersio/slackwater/pull/502))
- For t_tide or UTide constants, use `.foreman(latitude:)` in Swift or `NodeCorrections.Foreman(latitude)` in Kotlin. Foreman changes only the nodal corrections. Add 180° to imported O2 phases. For M7, compare the equilibrium arguments at the source fit’s reference time and add the difference (0° or 180°). If the reference time is unknown or the source used per-sample arguments, refit M7. ([#564](https://github.com/openwatersio/slackwater/pull/564))
- Refit Swift models that used `5MSN10`, `4M2SN10`, `3N2MS12` or `MA12` with the old catalog. Both engines now advance those arguments at their listed speeds. `fit` also accepts `3(SM)N2`, `(SK)K5`, `4ML12` and `5MSN12`, which previously lacked equilibrium arguments. ([#448](https://github.com/openwatersio/slackwater/pull/448))
- Fetch IWLS samples on the fitting recipe’s grid. Permanent caching requires both weekly endpoints but allows interior gaps. Empty weeks expire after 24 hours. Android bounds request resources and retries potentially truncated transfers. ([#460](https://github.com/openwatersio/slackwater/pull/460))

  Move Swift chunk persistence and fetch-through caching into `SlackwaterIWLS`. Applications configure the cache directory and request cleanup.

- Add the Kotlin/JVM tide and current engine with source consumer setup and shared fixture validation. ([#393](https://github.com/openwatersio/slackwater/pull/393))
- Add the harmonic fit to the Kotlin engine, so Android can fit Canadian Hydrographic Service tide ports and current gates on the device with the same `ChsTideFit` and `ChsCurrentFit` recipes as the web and iOS. ([#522](https://github.com/openwatersio/slackwater/pull/522))
- Add a Kotlin client for fetching Canadian Hydrographic Service predictions on Android, following the same IWLS fetching rules as the iOS app. ([#445](https://github.com/openwatersio/slackwater/pull/445))
- Kotlin projects can use the engine through JitPack with `com.github.openwatersio:slackwater:<commit>`. Use the first ten hexadecimal digits of the reviewed commit. The IWLS module still uses the source build. ([#484](https://github.com/openwatersio/slackwater/pull/484))
- Use `readTide` or `readCurrent` for a reading at a selected time from a timeline and its events. Both engines also calculate sampled tide rates, flow peaks, swing heights, percentile ranks and slack windows. ([#513](https://github.com/openwatersio/slackwater/pull/513))
- Prepare a subordinate tide station’s `curve` once per chart window and read its `height` repeatedly as the selection moves. ([#601](https://github.com/openwatersio/slackwater/pull/601))
- Fit an offset and harmonic constants to heights or signed current velocities on macOS 13, iOS 16 and watchOS 9 with `fit(samples:constituents:)`. For Canadian Hydrographic Service stations, use the shared [`ChsTideFit`](https://github.com/openwatersio/slackwater/pull/429) and [`ChsCurrentFit`](https://github.com/openwatersio/slackwater/pull/435) recipes. Store the [recipe stamp](https://github.com/openwatersio/slackwater/pull/466) with each fitted current model. ([#341](https://github.com/openwatersio/slackwater/pull/341))
- Use the separate `SlackwaterIWLS` Swift product to fetch Canadian Hydrographic Service predictions on the device. Use [`station(code:series:)`](https://github.com/openwatersio/slackwater/pull/621) to look up a station by its five-digit public code. The client [spaces requests and retries HTTP 200 responses with empty bodies](https://github.com/openwatersio/slackwater/pull/451). ([#432](https://github.com/openwatersio/slackwater/pull/432))
- Swift apps can construct `TidePoint`, `TideRatePoint` and `TideExtreme` values from downloaded predictions. ([#356](https://github.com/openwatersio/slackwater/pull/356))
- For NOAA tide constants, pass `nodeCorrections: .schureman, nodal: .yearly` in Swift or `nodeCorrections = NodeCorrections.Schureman, nodal = NodalMethod.YEARLY` in Kotlin. Each UTC year uses its January 1 equilibrium arguments and July 2 corrections. ([#597](https://github.com/openwatersio/slackwater/pull/597))

### Patch Changes

- Tide turns and current maxima at harmonic stations now agree across short and long searches. The engines [filter shallow turns](https://github.com/openwatersio/slackwater/pull/366) and [retain turns at midnight UTC](https://github.com/openwatersio/slackwater/pull/449). Highs and lows can still repeat after more than 32 days of sub-threshold turns. Subordinate curves use raw reference turns when filtered turns leave chart edges flat. Swift also refreshes nodal corrections on timelines with steps longer than one day. ([#448](https://github.com/openwatersio/slackwater/pull/448))
- For t_tide’s Sa, S1 and OQ2, use the [Kartverket variants](https://github.com/openwatersio/slackwater/pull/340) `SA_KV`, `S1_KV` and `OQ2_KV` respectively. The catalog now recognizes Kartverket’s `ALP1` and `BET1` too. Foreman predictions reject the catalog’s Sa, S1 and OQ2 even under aliases, equivalent compounds or whole-turn phase shifts. For H1 and H2, use `alpha2` and `M(KS)2` unless you supply your own definitions. ([#580](https://github.com/openwatersio/slackwater/pull/580))
- Kotlin’s harmonic fit uses `hypot` to avoid overflow from squaring large residuals when calculating RMS error. ([#525](https://github.com/openwatersio/slackwater/pull/525))
- Current windows retain the sampled bearing when a measured peak or minimum refines the signed speed of a turning current. ([#607](https://github.com/openwatersio/slackwater/pull/607))
- Swift builds stations with custom constituent definitions faster by sorting the alias index once per station. ([#586](https://github.com/openwatersio/slackwater/pull/586))
- Keep the Swift harmonic fit's RMS accurate for finite samples near the largest and smallest Double values. ([#526](https://github.com/openwatersio/slackwater/pull/526))
- Swift current stations give each slack the same time whatever window `events(from:to:)` or `slacks(from:to:)` searches, so a short search for a widget or complication agrees with a search over the whole day. A short search also finds a slack close to its end that it could miss before. A slack at midnight UTC is listed once, and a current that reverses for only a few minutes keeps both of its slacks, which a search spanning both could miss before. A reversal whose speed turns more than once between two of the search's sample points can still be missed ([#362](https://github.com/openwatersio/slackwater/issues/362)). ([#596](https://github.com/openwatersio/slackwater/pull/596))
- If Swift fitted `3N2` when it was an alias for `MKS2`, refit it or rename that saved component to `MKS2` to preserve the old prediction. Keep published TICON constants named `3N2`. Both engines now use 3N2’s speed of 28.4350877°/h and a 90° phase constant. ([#365](https://github.com/openwatersio/slackwater/pull/365))

## 1.0.0

- The [first Swift release](https://github.com/openwatersio/slackwater/tree/v1.0.0) shipped the tide and current engine as `Neaps` ([#327](https://github.com/openwatersio/slackwater/pull/327)). Kotlin joined after this release.
