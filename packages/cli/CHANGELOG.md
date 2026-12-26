# @slackwater/cli

## 2.0.1

### Patch Changes

- Use the [station database](https://github.com/openwatersio/slackwater-database/releases/tag/v1.0.6-beta.20261226) made with this engine's corrected amplitude factors. Danish, Greenlandic and Faroese stations, and the German, Dutch and Hong Kong gauges whose clocks the database corrects, have newly fitted constants. Their heights usually change by about a millimetre. ([#670](https://github.com/openwatersio/slackwater/pull/670))

  Heights measured from chart datum, HAT, LAT or MLLW move at other stations too, usually by 1 to 5 mm. A few gauges move by centimetres because their datums now average a different period, such as `ticon/crms3169-crms3169-usa-crms` in Louisiana, whose heights rise by 29 mm. Stations from NOAA don't change.

  `ticon/vaasa_vaskiluoto-134223-fin-fmi` in Finland is now listed. `ticon/crms0033-crms0033-usa-crms`, one of four gauges named Ponchatoula in Louisiana, is withdrawn because its tide is too small to predict.

- Updated dependencies [[`d01a65f`](https://github.com/openwatersio/slackwater/commit/d01a65f1a48ddf15b945ad23f28de38b29c384ab)]:
  - slackwater@2.0.1
  - @slackwater/api@2.0.1

## 2.0.0

### Major Changes

- Tide predictions by position no longer answer for a different place when the nearest port is a Canadian Hydrographic Service one, whose terms don't allow its predictions to be redistributed. A station Slackwater can predict still answers when there is one within 2 km of that port. Otherwise `nearestStation` returns the CHS port, and its prediction methods, along with `getExtremesPrediction`, `getTimelinePrediction` and `getWaterLevelAtTime`, throw the reason. The API's `/tides/extremes` and `/tides/timeline` return 451, and the CLI's `extremes` and `timeline` fail with `--near` and `--ip`, each with a link to the official CHS predictions. Before, they answered for the nearest station with a model, however far away it was. Code that calls `nearestStation` can check the result with `hasTideModel`. ([#663](https://github.com/openwatersio/slackwater/pull/663))
- Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum. ([#527](https://github.com/openwatersio/slackwater/pull/527))

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))
- Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains. ([#549](https://github.com/openwatersio/slackwater/pull/549))
- Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`. ([#339](https://github.com/openwatersio/slackwater/pull/339))

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and uses the `--sw-*` palette in place of `--neaps-*`.

### Minor Changes

- Add tidal currents with `slackwater currents`. `currents` (or `currents events`) lists slack water, maxima and minima for flood and ebb. `currents timeline` shows speed over time. `currents slack --threshold <knots>` shows windows when full speed falls below the threshold, including lulls without a reversal. `currents stations` searches current stations by name or location. Pick a station with `--station`, `--near`, or `--ip`. A bare station ID is the primary depth bin and `@N` selects bin N (`noaa/EPT0003@11`); an unknown bin lists the bins that exist. Canadian Hydrographic Service stations, whose terms don't allow redistributing their predictions, and stations with no model fail with the reason. `--format json` for `currents events` and `currents timeline` returns the same shape as the matching `@slackwater/api` endpoints. ([#391](https://github.com/openwatersio/slackwater/pull/391))

  `stations --all` now lists every match with `--near` or a query, instead of stopping at 10 or 20, and `stations <query> --near` ranks every station matching the query by distance instead of only the top 20 text matches. `--limit` must be a positive whole number.

- `slackwater currents timeline` adds Full speed and Set columns at stations whose predictions carry crossing flow. Full speed can remain above zero when the flood/ebb component changes sign. Speed stays the flood/ebb speed, as in the events table. The station decides, so it prints the same columns for any window. Stations without crossing-flow data, such as subordinate stations, keep the four-column table. ([#545](https://github.com/openwatersio/slackwater/pull/545))
- Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood and ebb extrema use signed major-axis speed. A slack event requires the full current vector to reach zero. ([#502](https://github.com/openwatersio/slackwater/pull/502))
- `@slackwater/database` includes both tide and current stations. Tide lookups and predictions filter to tide stations, and `Station.disclaimers` is now optional. ([#340](https://github.com/openwatersio/slackwater/pull/340))

### Patch Changes

- TypeScript and Kotlin now find each slack once. A slack close to midnight UTC could be listed twice or left out, and a current that reverses only briefly could lose both of its slacks. Slack times can move by a second or so, and by more where the current barely reaches zero. Swift already worked this way. A reversal whose speed turns more than once between two of the search's sample points can still be missed ([#362](https://github.com/openwatersio/slackwater/issues/362)). ([#658](https://github.com/openwatersio/slackwater/pull/658))
- TypeScript and Swift no longer give a subordinate current station's slack the wrong time near the end of a query. A slack is adjusted by one of two offsets, depending on whether flood or ebb follows it. When the following maximum was on a UTC day after the query, the flood offset was used even if ebb came next, which put some slacks hours out. Kotlin already looked far enough ahead. ([#664](https://github.com/openwatersio/slackwater/pull/664))
- Read station database 1.0.5-beta.20261213. Canadian Hydrographic Service stations are now `chs/<code>`, such as `chs/07527` for Active Pass, and listings show those IDs. A station's former ID, such as `chs-active-pass`, still finds it: `findStation`, `findCurrentStation`, the API's `/stations/:id` and `/currents/stations/:id` routes and the CLI's `-s` all resolve it to the station it became. The API's `/tides/stations/:source/:id/extremes` and `/timeline` refuse a station they can't predict, 451 for CHS and 404 for one with no model, instead of answering with a flat zero tide. ([#638](https://github.com/openwatersio/slackwater/pull/638))
- `slackwater currents` text output drops the word "axis", as the Slackwater app does. Events and timeline rows say Slack instead of Axis slack, and the header no longer ends in "major-axis speed". `currents slack` and the help for `--threshold` now label the limit as full current speed in knots. JSON output is unchanged. ([#545](https://github.com/openwatersio/slackwater/pull/545))
- Print the station's source credits alongside text predictions and listings. ([#508](https://github.com/openwatersio/slackwater/pull/508))
- Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speed and flood/ebb extrema still use the major axis. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  The CLI applies slack-window thresholds to full current speed. The current-station API schema documents both axes.

- Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm. ([#383](https://github.com/openwatersio/slackwater/pull/383))
- Homebrew now installs the CLI on Homebrew's Node, so it works on Intel Macs and ARM Linux and no longer needs `libatomic` from the system. The shell installer checks that the downloaded binary runs and, if a system library is missing, stops with the command to install it. ([#485](https://github.com/openwatersio/slackwater/pull/485))
- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- `findStation` returns a tide station without a model, such as a CHS port, with prediction methods that throw the reason instead of predicting a flat zero tide, as `findCurrentStation` already does for current stations. `slackwater extremes -s chs/08074` and `slackwater timeline -s chs/08074` now print that reason and exit with an error. ([#648](https://github.com/openwatersio/slackwater/pull/648))
- The standalone `slackwater` binaries start up again. They crashed on launch with `TypeError: Invalid URL` because the station database could not be found inside the binary. ([#384](https://github.com/openwatersio/slackwater/pull/384))
- Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError. ([#598](https://github.com/openwatersio/slackwater/pull/598))
- Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set. ([#580](https://github.com/openwatersio/slackwater/pull/580))

  Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.

- On upgrade or rollback, invalidate HTTP caches for station metadata, predictions and version responses, or use versioned URLs. Responses can stay fresh for an hour by default. Then change the React data source’s `cacheKey` to reflect the deployment. The API reports its version at `GET /tides/` by default and `GET /` under `slackwater serve`. To roll back, restore the previous build or run `npm ci` with its original manifests and lockfile. Downgrading the API or CLI alone can mix station databases. In station database 1.0.5-beta.20261224, former Tubuai IDs now resolve to the REFMAR gauge in French Polynesia (Pacific/Tahiti). Fontvieille is listed under Monaco. ([#657](https://github.com/openwatersio/slackwater/pull/657))
- Report when a tide station has no local prediction model instead of directing `currents` users to tide commands that cannot predict it. ([#515](https://github.com/openwatersio/slackwater/pull/515))
- Resolve superseded tide-station IDs to accepted replacement models while preserving commercial-use permission. Saved IDs whose replacement would remove commercial-use permission are refused. Direct lookups of noncommercial records remain available; replacements carry their own license and attribution terms. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  Nearby lists and map focus use the resolved station's canonical ID.

- Updated dependencies [[`f3a476d`](https://github.com/openwatersio/slackwater/commit/f3a476d2951290b0f56b9ebe344553fe8f4b317c), [`0896166`](https://github.com/openwatersio/slackwater/commit/089616651d88182dccdeef82f01da0bac75dbe34), [`036a22e`](https://github.com/openwatersio/slackwater/commit/036a22e0ca04f961d0eee11e179adbb4de5aa285), [`20a2a34`](https://github.com/openwatersio/slackwater/commit/20a2a347a68e34ac5619b3089a948bd00bc07e92), [`0817d20`](https://github.com/openwatersio/slackwater/commit/0817d208516b191ff3a48c5c92d4b52e898a45c2), [`7ec45ff`](https://github.com/openwatersio/slackwater/commit/7ec45ffb23cf50d1bff288f8e849578cff10eeff), [`8633e6a`](https://github.com/openwatersio/slackwater/commit/8633e6a5bce1deb106edbc730ed8a6ea5ee224b1), [`74508dc`](https://github.com/openwatersio/slackwater/commit/74508dc51d0d800ce865a25c4f6a1afdbac6b6ff), [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce), [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38), [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb), [`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`a013c07`](https://github.com/openwatersio/slackwater/commit/a013c075dd23d83c014572227e2ecb707a52c5af), [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f), [`5aafb60`](https://github.com/openwatersio/slackwater/commit/5aafb60302c263c606fbce102b40f9beeb57556c), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`b1e1a29`](https://github.com/openwatersio/slackwater/commit/b1e1a2990dfb0c6e192ee804a08fd0ebac40b215), [`0912bce`](https://github.com/openwatersio/slackwater/commit/0912bcebaa18d328130d58347a17e5e8370fc752), [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229), [`0f8e195`](https://github.com/openwatersio/slackwater/commit/0f8e1958ebc97d5ece9ddf07d3933b4dc40ba64b), [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2), [`5b68a75`](https://github.com/openwatersio/slackwater/commit/5b68a759bc88a6dd0e06d95a78a7bc4ebc5f32b5), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c), [`db44b60`](https://github.com/openwatersio/slackwater/commit/db44b60ae4f1937009c64ac7f9bc87b5e3b15a82), [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a), [`09379a8`](https://github.com/openwatersio/slackwater/commit/09379a83a4308864892c924f74306b99ea6dd5f2), [`9d89885`](https://github.com/openwatersio/slackwater/commit/9d89885c50b568f8be02699af37e5cec80b2e63a), [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035), [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`072a6d1`](https://github.com/openwatersio/slackwater/commit/072a6d19149f840ec0b12e325d4be8f215189d2e), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a), [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e)]:
  - slackwater@2.0.0
  - @slackwater/api@2.0.0

## 2.0.0-beta.3

### Patch Changes

- On upgrade or rollback, invalidate HTTP caches for station metadata, predictions and version responses, or use versioned URLs. Responses can stay fresh for an hour by default. Then change the React data source’s `cacheKey` to reflect the deployment. The API reports its version at `GET /tides/` by default and `GET /` under `slackwater serve`. To roll back, restore the previous build or run `npm ci` with its original manifests and lockfile. Downgrading the API or CLI alone can mix station databases. In station database 1.0.5-beta.20261224, former Tubuai IDs now resolve to the REFMAR gauge in French Polynesia (Pacific/Tahiti). Fontvieille is listed under Monaco. ([#657](https://github.com/openwatersio/slackwater/pull/657))
- Updated dependencies [[`09379a8`](https://github.com/openwatersio/slackwater/commit/09379a83a4308864892c924f74306b99ea6dd5f2)]:
  - @slackwater/api@2.0.0-beta.3
  - slackwater@2.0.0-beta.3

## 2.0.0-beta.2

### Patch Changes

- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- `findStation` returns a tide station without a model, such as a CHS port, with prediction methods that throw the reason instead of predicting a flat zero tide, as `findCurrentStation` already does for current stations. `slackwater extremes -s chs/08074` and `slackwater timeline -s chs/08074` now print that reason and exit with an error. ([#648](https://github.com/openwatersio/slackwater/pull/648))
- Updated dependencies [[`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`a013c07`](https://github.com/openwatersio/slackwater/commit/a013c075dd23d83c014572227e2ecb707a52c5af), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`0f8e195`](https://github.com/openwatersio/slackwater/commit/0f8e1958ebc97d5ece9ddf07d3933b4dc40ba64b), [`db44b60`](https://github.com/openwatersio/slackwater/commit/db44b60ae4f1937009c64ac7f9bc87b5e3b15a82)]:
  - slackwater@2.0.0-beta.2
  - @slackwater/api@2.0.0-beta.2

## 2.0.0-beta.1

### Patch Changes

- Read station database 1.0.5-beta.20261213. Canadian Hydrographic Service stations are now `chs/<code>`, such as `chs/07527` for Active Pass, and listings show those IDs. A station's former ID, such as `chs-active-pass`, still finds it: `findStation`, `findCurrentStation`, the API's `/stations/:id` and `/currents/stations/:id` routes and the CLI's `-s` all resolve it to the station it became. The API's `/tides/stations/:source/:id/extremes` and `/timeline` refuse a station they can't predict, 451 for CHS and 404 for one with no model, instead of answering with a flat zero tide. ([#638](https://github.com/openwatersio/slackwater/pull/638))
- Updated dependencies [[`74508dc`](https://github.com/openwatersio/slackwater/commit/74508dc51d0d800ce865a25c4f6a1afdbac6b6ff)]:
  - slackwater@2.0.0-beta.1
  - @slackwater/api@2.0.0-beta.1

## 2.0.0-beta.0

### Major Changes

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))

### Patch Changes

- Updated dependencies
  - slackwater@2.0.0-beta.0
  - @slackwater/api@2.0.0-beta.0

## 1.0.0-beta.12

### Patch Changes

- [#598](https://github.com/openwatersio/slackwater/pull/598) [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12) Thanks [@clarkbw](https://github.com/clarkbw)! - Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError.

## 1.0.0-beta.11

### Patch Changes

- [#580](https://github.com/openwatersio/slackwater/pull/580) [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a) Thanks [@clarkbw](https://github.com/clarkbw)! - Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set.

  Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.

- Updated dependencies [[`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a)]:
  - @slackwater/api@1.0.0-beta.10
  - slackwater@1.0.0-beta.10

## 1.0.0-beta.10

### Major Changes

- [#549](https://github.com/openwatersio/slackwater/pull/549) [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229) Thanks [@clarkbw](https://github.com/clarkbw)! - Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains.

### Patch Changes

- Updated dependencies [[`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229)]:
  - slackwater@1.0.0-beta.8
  - @slackwater/api@1.0.0-beta.8

## 1.0.0-beta.9

### Minor Changes

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`8584547`](https://github.com/openwatersio/slackwater/commit/85845479d092dab60c6a3b8e6bbcc199da636aa8) Thanks [@clarkbw](https://github.com/clarkbw)! - `slackwater currents timeline` adds Full speed and Set columns at stations whose predictions carry crossing flow, so a Slack row shows the water still moving beside it. Speed stays the flood/ebb speed, as in the events table. The station decides, so it prints the same columns for any window. Stations without crossing-flow data, such as subordinate stations, keep the four-column table.

### Patch Changes

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`8584547`](https://github.com/openwatersio/slackwater/commit/85845479d092dab60c6a3b8e6bbcc199da636aa8) Thanks [@clarkbw](https://github.com/clarkbw)! - `slackwater currents` text output drops the word "axis", as the Slackwater app does. Events and timeline rows say Slack instead of Axis slack, and the header no longer ends in "major-axis speed". `currents slack` says "slack windows: flood/ebb speed below 0.5 kn", and the help for `events`, `slack` and `--threshold` follows. JSON output is unchanged.

## 1.0.0-beta.8

### Major Changes

- [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce) Thanks [@clarkbw](https://github.com/clarkbw)! - Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum.

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

### Patch Changes

- [#515](https://github.com/openwatersio/slackwater/pull/515) [`0c5a9cf`](https://github.com/openwatersio/slackwater/commit/0c5a9cf134879a6eedb588601428b669b40f9fdc) Thanks [@tstotzer](https://github.com/tstotzer)! - Report when a tide station has no local prediction model instead of directing `currents` users to tide commands that cannot predict it.
- Updated dependencies [[`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce)]:
  - slackwater@1.0.0-beta.7
  - @slackwater/api@1.0.0-beta.7

## 1.0.0-beta.7

### Patch Changes

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Print the station's source credits alongside text predictions and listings.

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speeds and flood, ebb, and slack events retain their major-axis meaning.

  CLI text identifies slack-window thresholds as major-axis speed. The current-station API schema documents both axes.

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Resolve superseded tide-station IDs to accepted replacement models while preserving commercial-use permission. Saved IDs whose replacement would remove commercial-use permission are refused. Direct lookups of noncommercial records remain available; replacements carry their own license and attribution terms.

  Nearby lists and map focus use the resolved station's canonical ID.

- Updated dependencies [[`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c), [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474)]:
  - slackwater@1.0.0-beta.6
  - @slackwater/api@1.0.0-beta.6

## 1.0.0-beta.6

### Minor Changes

- [#502](https://github.com/openwatersio/slackwater/pull/502) [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb) Thanks [@clarkbw](https://github.com/clarkbw)! - Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood, ebb, and slack events continue to use signed major-axis speed.

### Patch Changes

- Updated dependencies [[`0817d20`](https://github.com/openwatersio/slackwater/commit/0817d208516b191ff3a48c5c92d4b52e898a45c2), [`7ec45ff`](https://github.com/openwatersio/slackwater/commit/7ec45ffb23cf50d1bff288f8e849578cff10eeff), [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb)]:
  - @slackwater/api@1.0.0-beta.5
  - slackwater@1.0.0-beta.5

## 1.0.0-beta.5

### Patch Changes

- [#485](https://github.com/openwatersio/slackwater/pull/485) [`47df5af`](https://github.com/openwatersio/slackwater/commit/47df5af9f8b03a3813e72998a887ec4dbece0b29) Thanks [@bkeepers](https://github.com/bkeepers)! - Homebrew now installs the CLI on Homebrew's Node, so it works on Intel Macs and ARM Linux and no longer needs `libatomic` from the system. The shell installer checks that the downloaded binary runs and, if a system library is missing, stops with the command to install it.
- Updated dependencies [[`0912bce`](https://github.com/openwatersio/slackwater/commit/0912bcebaa18d328130d58347a17e5e8370fc752), [`5b68a75`](https://github.com/openwatersio/slackwater/commit/5b68a759bc88a6dd0e06d95a78a7bc4ebc5f32b5), [`9d89885`](https://github.com/openwatersio/slackwater/commit/9d89885c50b568f8be02699af37e5cec80b2e63a)]:
  - slackwater@1.0.0-beta.4
  - @slackwater/api@1.0.0-beta.4

## 1.0.0-beta.4

### Minor Changes

- [#391](https://github.com/openwatersio/slackwater/pull/391) [`2b1711b`](https://github.com/openwatersio/slackwater/commit/2b1711b0afef7255d2792317fdaf778a071fe50c) Thanks [@bkeepers](https://github.com/bkeepers)! - Add tidal currents with `slackwater currents`. `currents` (or `currents events`) shows slack water, max flood, and max ebb with speed in knots and direction in degrees true; `currents timeline` shows speed over time; `currents slack --threshold <knots>` shows the windows around each turn when the current runs below that speed; and `currents stations` searches current stations by name or location. Pick a station with `--station`, `--near`, or `--ip`. A bare station ID is the primary depth bin and `@N` selects bin N (`noaa/EPT0003@11`); an unknown bin lists the bins that exist. Canadian Hydrographic Service stations, whose terms don't allow redistributing their predictions, and stations with no model fail with the reason. `--format json` for `currents events` and `currents timeline` returns the same shape as the matching `@slackwater/api` endpoints.

  `stations --all` now lists every match with `--near` or a query, instead of stopping at 10 or 20, and `stations <query> --near` ranks every station matching the query by distance instead of only the top 20 text matches. `--limit` must be a positive whole number.

## 1.0.0-beta.3

### Patch Changes

- [#383](https://github.com/openwatersio/slackwater/pull/383) [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f) Thanks [@bkeepers](https://github.com/bkeepers)! - Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm.

- Updated dependencies [[`20a2a34`](https://github.com/openwatersio/slackwater/commit/20a2a347a68e34ac5619b3089a948bd00bc07e92), [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38), [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f)]:
  - @slackwater/api@1.0.0-beta.3
  - slackwater@1.0.0-beta.3

## 1.0.0-beta.2

### Patch Changes

- [#384](https://github.com/openwatersio/slackwater/pull/384) [`683a3e6`](https://github.com/openwatersio/slackwater/commit/683a3e6d61eb4e792bc1eeca5c989ddf90a59814) Thanks [@bkeepers](https://github.com/bkeepers)! - The standalone `slackwater` binaries start up again. They crashed on launch with `TypeError: Invalid URL` because the station database could not be found inside the binary.

## 1.0.0-beta.1

### Major Changes

- [#339](https://github.com/openwatersio/slackwater/pull/339) [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2) Thanks [@bkeepers](https://github.com/bkeepers)! - Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`.

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and its CSS variables from `--neaps-*` to `--slackwater-*`.

### Minor Changes

- [#340](https://github.com/openwatersio/slackwater/pull/340) [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035) Thanks [@bkeepers](https://github.com/bkeepers)! - Upgrade to @neaps/tide-database 0.10, which adds current stations to the database. Station lookups and predictions filter to tide stations, and `Station.disclaimers` is now optional.

### Patch Changes

- Updated dependencies [[`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2), [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035)]:
  - slackwater@1.0.0-beta.1
  - @slackwater/api@1.0.0-beta.1

## 0.2.0

### Minor Changes

- [#303](https://github.com/openwatersio/neaps/pull/303) [`4bf8c60`](https://github.com/openwatersio/neaps/commit/4bf8c60df48fe24433833f1cf7a105e9f63e4b0e) Thanks [@bkeepers](https://github.com/bkeepers)! - Update @neaps/tide-database to 0.9. Station prediction data now lives in an
  off-heap pack file read per station instead of being parsed into the JS heap
  at import, dropping baseline heap usage from ~118 MB to ~36 MB.

### Patch Changes

- Updated dependencies [[`4c57263`](https://github.com/openwatersio/neaps/commit/4c5726334a5a564f80c92d89292cf236eeae3dd5), [`de44633`](https://github.com/openwatersio/neaps/commit/de44633e5d20c11c462bee154aa91ebb0730688b), [`36a0b23`](https://github.com/openwatersio/neaps/commit/36a0b23a3f9b69fa52efc59cc62b877b0f90c7db), [`4bf8c60`](https://github.com/openwatersio/neaps/commit/4bf8c60df48fe24433833f1cf7a105e9f63e4b0e)]:
  - @neaps/api@0.7.0
  - neaps@0.8.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`886392d`](https://github.com/openwatersio/neaps/commit/886392d790744b967710e9693aeca77e9371ebc6)]:
  - @neaps/api@0.6.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`cd1341b`](https://github.com/openwatersio/neaps/commit/cd1341bc44e63398273dab4d2960c1437a15e518)]:
  - neaps@0.7.0
  - @neaps/api@0.5.1

## 0.1.1

### Patch Changes

- Updated dependencies [[`1af0c22`](https://github.com/openwatersio/neaps/commit/1af0c22bb2181915d879821c17ed909731d2f1d2)]:
  - @neaps/api@0.5.0
  - neaps@0.6.1

## 0.1.0

### Minor Changes

- [#218](https://github.com/openwatersio/neaps/pull/218) [`fe7ddbf`](https://github.com/openwatersio/neaps/commit/fe7ddbf85c2086fbfb0537a297ba840a50e29d9a) Thanks [@bkeepers](https://github.com/bkeepers)! - Created initial `neaps` CLI
