# slackwater

## 2.0.1

### Patch Changes

- Use the [station database](https://github.com/openwatersio/slackwater-database/releases/tag/v1.0.6-beta.20261226) made with this engine's corrected amplitude factors. Danish, Greenlandic and Faroese stations, and the German, Dutch and Hong Kong gauges whose clocks the database corrects, have newly fitted constants. Their heights usually change by about a millimetre. ([#670](https://github.com/openwatersio/slackwater/pull/670))

  Heights measured from chart datum, HAT, LAT or MLLW move at other stations too, usually by 1 to 5 mm. A few gauges move by centimetres because their datums now average a different period, such as `ticon/crms3169-crms3169-usa-crms` in Louisiana, whose heights rise by 29 mm. Stations from NOAA don't change.

  `ticon/vaasa_vaskiluoto-134223-fin-fmi` in Finland is now listed. `ticon/crms0033-crms0033-usa-crms`, one of four gauges named Ponchatoula in Louisiana, is withdrawn because its tide is too small to predict.

## 2.0.0

### Major Changes

- Tide predictions by position no longer answer for a different place when the nearest port is a Canadian Hydrographic Service one, whose terms don't allow its predictions to be redistributed. A station Slackwater can predict still answers when there is one within 2 km of that port. Otherwise `nearestStation` returns the CHS port, and its prediction methods, along with `getExtremesPrediction`, `getTimelinePrediction` and `getWaterLevelAtTime`, throw the reason. The API's `/tides/extremes` and `/tides/timeline` return 451, and the CLI's `extremes` and `timeline` fail with `--near` and `--ip`, each with a link to the official CHS predictions. Before, they answered for the nearest station with a model, however far away it was. Code that calls `nearestStation` can check the result with `hasTideModel`. ([#663](https://github.com/openwatersio/slackwater/pull/663))
- Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum. ([#527](https://github.com/openwatersio/slackwater/pull/527))

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))
- Importing `slackwater` or `@slackwater/api` no longer reads the station database, which loads on first use. In `slackwater`, `findStation`, `nearestStation`, `stationsNear`, `findCurrentStation`, `nearestCurrentStation`, `currentStationsNear`, `currentStationUnavailable`, and the `get*Prediction` helpers now return promises, so add `await` to each call. `currentStationUnavailableIn(db, station)` is the synchronous form for filter callbacks, taking a database from `loadStations()`. In `@slackwater/api`, the `openapi` and `currentsOpenapi` exports are now `loadOpenapi()` and `loadCurrentsOpenapi()`, with `Openapi` and `CurrentsOpenapi` types. `createApp`, `createRoutes`, and `createCurrentRoutes` are unchanged. `GET /stations` leaves out tide stations with no model, which it could not route to. ([#487](https://github.com/openwatersio/slackwater/pull/487))
- Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains. ([#549](https://github.com/openwatersio/slackwater/pull/549))
- Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`. ([#339](https://github.com/openwatersio/slackwater/pull/339))

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and uses the `--sw-*` palette in place of `--neaps-*`.

### Minor Changes

- Add tidal current prediction: harmonic current stations (`createCurrentPredictor`, `useCurrentStation`), NOAA subordinate reductions (`createSubordinateCurrentPredictor`), slack events, flood/ebb maxima and minima, signed speed timelines in knots, and the `slackWindows` helper. The `slackwater` package gains `getCurrentEventsPrediction`, `getCurrentTimelinePrediction`, `nearestCurrentStation`, `currentStationsNear`, `findCurrentStation`, `currentStationUnavailable`, and `parseCurrentBin`. Location lookups skip secondary depth bins and stations that can't be predicted, such as Canadian Hydrographic Service stations. Flood and ebb directions are optional, and events leave out a direction the station doesn't publish. ([#347](https://github.com/openwatersio/slackwater/pull/347))
- Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood and ebb extrema use signed major-axis speed. A slack event requires the full current vector to reach zero. ([#502](https://github.com/openwatersio/slackwater/pull/502))
- `datumUnavailable(station, datum)` gives the reason a station's levels can't be given in a datum, the same message the prediction methods throw, or `undefined` when the station has a level for that datum and for MSL. ([#647](https://github.com/openwatersio/slackwater/pull/647))
- `hasTideModel(station)` tells whether a tide station can be predicted. The API uses it in place of its own copy. ([#648](https://github.com/openwatersio/slackwater/pull/648))
- Tide stations found with `findStation`, `nearestStation` and `stationsNear` can predict with Foreman's nodal corrections when given `nodeCorrections: "foreman"`. The latitude is that of the station their constants come from, which for a subordinate is its reference station. ([#564](https://github.com/openwatersio/slackwater/pull/564))
- Use the engine's readings from `slackwater`: the current and tide readings, slack runs, tide rates, flow peaks, swing heights and peak ranks are now exported alongside the predictions. ([#513](https://github.com/openwatersio/slackwater/pull/513))
- `@slackwater/database` includes both tide and current stations. Tide lookups and predictions filter to tide stations, and `Station.disclaimers` is now optional. ([#340](https://github.com/openwatersio/slackwater/pull/340))

### Patch Changes

- TypeScript and Kotlin now find each slack once. A slack close to midnight UTC could be listed twice or left out, and a current that reverses only briefly could lose both of its slacks. Slack times can move by a second or so, and by more where the current barely reaches zero. Swift already worked this way. A reversal whose speed turns more than once between two of the search's sample points can still be missed ([#362](https://github.com/openwatersio/slackwater/issues/362)). ([#658](https://github.com/openwatersio/slackwater/pull/658))
- TypeScript and Swift no longer give a subordinate current station's slack the wrong time near the end of a query. A slack is adjusted by one of two offsets, depending on whether flood or ebb follows it. When the following maximum was on a UTC day after the query, the flood offset was used even if ebb came next, which put some slacks hours out. Kotlin already looked far enough ahead. ([#664](https://github.com/openwatersio/slackwater/pull/664))
- Read station database 1.0.5-beta.20261213. Canadian Hydrographic Service stations are now `chs/<code>`, such as `chs/07527` for Active Pass, and listings show those IDs. A station's former ID, such as `chs-active-pass`, still finds it: `findStation`, `findCurrentStation`, the API's `/stations/:id` and `/currents/stations/:id` routes and the CLI's `-s` all resolve it to the station it became. The API's `/tides/stations/:source/:id/extremes` and `/timeline` refuse a station they can't predict, 451 for CHS and 404 for one with no model, instead of answering with a flat zero tide. ([#638](https://github.com/openwatersio/slackwater/pull/638))
- Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speed and flood/ebb extrema still use the major axis. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  The CLI applies slack-window thresholds to full current speed. The current-station API schema documents both axes.

- Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm. ([#383](https://github.com/openwatersio/slackwater/pull/383))
- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- `findStation` returns a tide station without a model, such as a CHS port, with prediction methods that throw the reason instead of predicting a flat zero tide, as `findCurrentStation` already does for current stations. `slackwater extremes -s chs/08074` and `slackwater timeline -s chs/08074` now print that reason and exit with an error. ([#648](https://github.com/openwatersio/slackwater/pull/648))
- `stationsNear` leaves out tide stations with no model, such as CHS ports. `nearestStation` and the predictions that use it skip a station that merely lacks constituents instead of returning a flat zero tide; CHS ports have their own rule, described separately. `findStation` still finds all of them by id. The `/tides/stations` listing by coordinates no longer includes them. ([#488](https://github.com/openwatersio/slackwater/pull/488))
- Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set. ([#580](https://github.com/openwatersio/slackwater/pull/580))

  Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.

- On upgrade or rollback, invalidate HTTP caches for station metadata, predictions and version responses, or use versioned URLs. Responses can stay fresh for an hour by default. Then change the React data source’s `cacheKey` to reflect the deployment. The API reports its version at `GET /tides/` by default and `GET /` under `slackwater serve`. To roll back, restore the previous build or run `npm ci` with its original manifests and lockfile. Downgrading the API or CLI alone can mix station databases. In station database 1.0.5-beta.20261224, former Tubuai IDs now resolve to the REFMAR gauge in French Polynesia (Pacific/Tahiti). Fontvieille is listed under Monaco. ([#657](https://github.com/openwatersio/slackwater/pull/657))
- Resolve superseded tide-station IDs to accepted replacement models while preserving commercial-use permission. Saved IDs whose replacement would remove commercial-use permission are refused. Direct lookups of noncommercial records remain available; replacements carry their own license and attribution terms. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  Nearby lists and map focus use the resolved station's canonical ID.

- `getWaterLevelAtTime` returns the water level at the requested time instead of at the preceding 10-minute mark. ([#368](https://github.com/openwatersio/slackwater/pull/368))
- Updated dependencies [[`0896166`](https://github.com/openwatersio/slackwater/commit/089616651d88182dccdeef82f01da0bac75dbe34), [`036a22e`](https://github.com/openwatersio/slackwater/commit/036a22e0ca04f961d0eee11e179adbb4de5aa285), [`212f15e`](https://github.com/openwatersio/slackwater/commit/212f15e2c99970c8d0dbb281e4e99583a5fdc5ae), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`7f8a8d6`](https://github.com/openwatersio/slackwater/commit/7f8a8d6b7c037f3e0b3f34296e73bf4fdebe6d4c), [`4a061eb`](https://github.com/openwatersio/slackwater/commit/4a061ebff84cf9eacebfd9a65c64a2b025a59226), [`52c9046`](https://github.com/openwatersio/slackwater/commit/52c904693498dc1d3fbb74c665270d61ecc1e669), [`c63b56a`](https://github.com/openwatersio/slackwater/commit/c63b56a9b8415dfb333de8b9b04df4641ddc707b), [`58b2d19`](https://github.com/openwatersio/slackwater/commit/58b2d19dff256b88cabf97d4fb4ca6b6e8615f0b), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce), [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38), [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c), [`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`7719470`](https://github.com/openwatersio/slackwater/commit/77194704cc28d98272e38c61d52e50ca41d0c799), [`6ee44d4`](https://github.com/openwatersio/slackwater/commit/6ee44d4754ad4901bb104c7a4cf2f3fbc4316cee), [`9a1c16b`](https://github.com/openwatersio/slackwater/commit/9a1c16b1e64485a70d3a8c88038804468a82f7ed), [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`5a9e0de`](https://github.com/openwatersio/slackwater/commit/5a9e0de0541cdab6fdf79f735e04320b648a3c17), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`743e02d`](https://github.com/openwatersio/slackwater/commit/743e02db52922a12d1a9be344ee1c423fc5b865d), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`b70f1c6`](https://github.com/openwatersio/slackwater/commit/b70f1c634fbed88cc6a937d812caf8bf1ebf3250), [`246cf14`](https://github.com/openwatersio/slackwater/commit/246cf14c3fadaf62a0204fe87c0f2996b85bea2c), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`ac0f9e0`](https://github.com/openwatersio/slackwater/commit/ac0f9e07edbf132a18bc0bbff35a05d9b48ad86b), [`cc82a21`](https://github.com/openwatersio/slackwater/commit/cc82a215b254e521d009669420263ce4895c1afc), [`b1e1a29`](https://github.com/openwatersio/slackwater/commit/b1e1a2990dfb0c6e192ee804a08fd0ebac40b215), [`afab97b`](https://github.com/openwatersio/slackwater/commit/afab97bda2bdbad8736fc5779d3736afba69340d), [`080dae7`](https://github.com/openwatersio/slackwater/commit/080dae730d18310f40aa1e505025527b4b15f568), [`8faa6a8`](https://github.com/openwatersio/slackwater/commit/8faa6a88c931989f1dc49b72c9c9c2c4c9e92e65), [`f213d74`](https://github.com/openwatersio/slackwater/commit/f213d7452156267c9f79af1190fb48e6f680e6b2), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229), [`4065e13`](https://github.com/openwatersio/slackwater/commit/4065e136d98a579ae5f8ab4ad96bf9fc6070225b), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`bfe73f9`](https://github.com/openwatersio/slackwater/commit/bfe73f9d62faa93f0885581e81b224634e78687b), [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2), [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12), [`3361a3d`](https://github.com/openwatersio/slackwater/commit/3361a3de4f8ad98fe1f0b6e6d1d07eb047434e81), [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a), [`0d41099`](https://github.com/openwatersio/slackwater/commit/0d4109957462b7a2de9af313eea36eba5dab1045), [`3330bc8`](https://github.com/openwatersio/slackwater/commit/3330bc83e64f6b074ea192d2755a8dcee1ef0d4b), [`95c1fe3`](https://github.com/openwatersio/slackwater/commit/95c1fe3978549e47063a3a28e5669ef65b958100), [`c97fa13`](https://github.com/openwatersio/slackwater/commit/c97fa1326432edd788ea358a81daa2af7480cb59), [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a), [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e), [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef)]:
  - @slackwater/engine@2.0.0

## 2.0.0-beta.3

### Patch Changes

- On upgrade or rollback, invalidate HTTP caches for station metadata, predictions and version responses, or use versioned URLs. Responses can stay fresh for an hour by default. Then change the React data source’s `cacheKey` to reflect the deployment. The API reports its version at `GET /tides/` by default and `GET /` under `slackwater serve`. To roll back, restore the previous build or run `npm ci` with its original manifests and lockfile. Downgrading the API or CLI alone can mix station databases. In station database 1.0.5-beta.20261224, former Tubuai IDs now resolve to the REFMAR gauge in French Polynesia (Pacific/Tahiti). Fontvieille is listed under Monaco. ([#657](https://github.com/openwatersio/slackwater/pull/657))

## 2.0.0-beta.2

### Minor Changes

- `datumUnavailable(station, datum)` gives the reason a station's levels can't be given in a datum, the same message the prediction methods throw, or `undefined` when the station has a level for that datum and for MSL. ([#647](https://github.com/openwatersio/slackwater/pull/647))
- `hasTideModel(station)` tells whether a tide station can be predicted. The API uses it in place of its own copy. ([#648](https://github.com/openwatersio/slackwater/pull/648))

### Patch Changes

- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- `findStation` returns a tide station without a model, such as a CHS port, with prediction methods that throw the reason instead of predicting a flat zero tide, as `findCurrentStation` already does for current stations. `slackwater extremes -s chs/08074` and `slackwater timeline -s chs/08074` now print that reason and exit with an error. ([#648](https://github.com/openwatersio/slackwater/pull/648))
- Updated dependencies [[`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`cc82a21`](https://github.com/openwatersio/slackwater/commit/cc82a215b254e521d009669420263ce4895c1afc)]:
  - @slackwater/engine@2.0.0-beta.1

## 2.0.0-beta.1

### Patch Changes

- Read station database 1.0.5-beta.20261213. Canadian Hydrographic Service stations are now `chs/<code>`, such as `chs/07527` for Active Pass, and listings show those IDs. A station's former ID, such as `chs-active-pass`, still finds it: `findStation`, `findCurrentStation`, the API's `/stations/:id` and `/currents/stations/:id` routes and the CLI's `-s` all resolve it to the station it became. The API's `/tides/stations/:source/:id/extremes` and `/timeline` refuse a station they can't predict, 451 for CHS and 404 for one with no model, instead of answering with a flat zero tide. ([#638](https://github.com/openwatersio/slackwater/pull/638))

## 2.0.0-beta.0

### Major Changes

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))

### Patch Changes

- Updated dependencies
  - @slackwater/engine@2.0.0-beta.0

## 1.0.0-beta.10

### Patch Changes

- [#580](https://github.com/openwatersio/slackwater/pull/580) [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a) Thanks [@clarkbw](https://github.com/clarkbw)! - Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set.

  Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.

- Updated dependencies [[`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a)]:
  - @slackwater/engine@1.0.0-beta.17

## 1.0.0-beta.9

### Minor Changes

- [#564](https://github.com/openwatersio/slackwater/pull/564) [`5aafb60`](https://github.com/openwatersio/slackwater/commit/5aafb60302c263c606fbce102b40f9beeb57556c) Thanks [@bkeepers](https://github.com/bkeepers)! - Tide stations found with `findStation`, `nearestStation` and `stationsNear` can predict with Foreman's nodal corrections when given `nodeCorrections: "foreman"`. The latitude is that of the station their constants come from, which for a subordinate is its reference station.

### Patch Changes

- Updated dependencies [[`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a)]:
  - @slackwater/engine@1.0.0-beta.15

## 1.0.0-beta.8

### Major Changes

- [#549](https://github.com/openwatersio/slackwater/pull/549) [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229) Thanks [@clarkbw](https://github.com/clarkbw)! - Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains.

### Patch Changes

- Updated dependencies [[`835c3a4`](https://github.com/openwatersio/slackwater/commit/835c3a4f17bf03156b41026c4e6e2b7f177af96a), [`f213d74`](https://github.com/openwatersio/slackwater/commit/f213d7452156267c9f79af1190fb48e6f680e6b2), [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229), [`4065e13`](https://github.com/openwatersio/slackwater/commit/4065e136d98a579ae5f8ab4ad96bf9fc6070225b)]:
  - @slackwater/engine@1.0.0-beta.14

## 1.0.0-beta.7

### Major Changes

- [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce) Thanks [@clarkbw](https://github.com/clarkbw)! - Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum.

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

### Patch Changes

- Updated dependencies [[`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce), [`743e02d`](https://github.com/openwatersio/slackwater/commit/743e02db52922a12d1a9be344ee1c423fc5b865d)]:
  - @slackwater/engine@1.0.0-beta.11

## 1.0.0-beta.6

### Minor Changes

- [#513](https://github.com/openwatersio/slackwater/pull/513) [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c) Thanks [@clarkbw](https://github.com/clarkbw)! - Use the engine's readings from `slackwater`: the current and tide readings, slack runs, tide rates, flow peaks, swing heights and peak ranks are now exported alongside the predictions.

### Patch Changes

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speeds and flood, ebb, and slack events retain their major-axis meaning.

  CLI text identifies slack-window thresholds as major-axis speed. The current-station API schema documents both axes.

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Resolve superseded tide-station IDs to accepted replacement models while preserving commercial-use permission. Saved IDs whose replacement would remove commercial-use permission are refused. Direct lookups of noncommercial records remain available; replacements carry their own license and attribution terms.

  Nearby lists and map focus use the resolved station's canonical ID.

- Updated dependencies [[`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c)]:
  - @slackwater/engine@1.0.0-beta.10

## 1.0.0-beta.5

### Minor Changes

- [#502](https://github.com/openwatersio/slackwater/pull/502) [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb) Thanks [@clarkbw](https://github.com/clarkbw)! - Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood, ebb, and slack events continue to use signed major-axis speed.

### Patch Changes

- Updated dependencies [[`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb)]:
  - @slackwater/engine@1.0.0-beta.9

## 1.0.0-beta.4

### Major Changes

- [#487](https://github.com/openwatersio/slackwater/pull/487) [`0912bce`](https://github.com/openwatersio/slackwater/commit/0912bcebaa18d328130d58347a17e5e8370fc752) Thanks [@bkeepers](https://github.com/bkeepers)! - Importing `slackwater` or `@slackwater/api` no longer reads the station database, which loads on first use. In `slackwater`, `findStation`, `nearestStation`, `stationsNear`, `findCurrentStation`, `nearestCurrentStation`, `currentStationsNear`, `currentStationUnavailable`, and the `get*Prediction` helpers now return promises, so add `await` to each call. `currentStationUnavailableIn(db, station)` is the synchronous form for filter callbacks, taking a database from `loadStations()`. In `@slackwater/api`, the `openapi` and `currentsOpenapi` exports are now `loadOpenapi()` and `loadCurrentsOpenapi()`, with `Openapi` and `CurrentsOpenapi` types. `createApp`, `createRoutes`, and `createCurrentRoutes` are unchanged. `GET /stations` leaves out tide stations with no model, which it could not route to.

### Patch Changes

- [#488](https://github.com/openwatersio/slackwater/pull/488) [`5b68a75`](https://github.com/openwatersio/slackwater/commit/5b68a759bc88a6dd0e06d95a78a7bc4ebc5f32b5) Thanks [@bkeepers](https://github.com/bkeepers)! - `nearestStation`, `stationsNear`, and the predictions that use them skip tide stations with no model, such as CHS ports, instead of returning a flat zero tide. `findStation` still finds them by id. The `/tides/stations` listing by coordinates no longer includes them.
- Updated dependencies [[`7f8a8d6`](https://github.com/openwatersio/slackwater/commit/7f8a8d6b7c037f3e0b3f34296e73bf4fdebe6d4c)]:
  - @slackwater/engine@1.0.0-beta.8

## 1.0.0-beta.3

### Minor Changes

- [#347](https://github.com/openwatersio/slackwater/pull/347) [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38) Thanks [@bkeepers](https://github.com/bkeepers)! - Add tidal current prediction: harmonic current stations (`createCurrentPredictor`, `useCurrentStation`), NOAA subordinate reductions (`createSubordinateCurrentPredictor`), slack/max flood/max ebb events, signed speed timelines in knots, and the `slackWindows` helper. The `slackwater` package gains `getCurrentEventsPrediction`, `getCurrentTimelinePrediction`, `nearestCurrentStation`, `currentStationsNear`, `findCurrentStation`, `currentStationUnavailable`, and `parseCurrentBin`. Location lookups skip secondary depth bins and stations that can't be predicted, such as Canadian Hydrographic Service stations. Flood and ebb directions are optional, and events leave out a direction the station doesn't publish.

### Patch Changes

- [#383](https://github.com/openwatersio/slackwater/pull/383) [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f) Thanks [@bkeepers](https://github.com/bkeepers)! - Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm.

- Updated dependencies [[`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38), [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f)]:
  - @slackwater/engine@1.0.0-beta.6

## 1.0.0-beta.2

### Patch Changes

- [#368](https://github.com/openwatersio/slackwater/pull/368) [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e) Thanks [@clarkbw](https://github.com/clarkbw)! - `getWaterLevelAtTime` returns the water level at the requested time instead of at the preceding 10-minute mark.

- Updated dependencies [[`7719470`](https://github.com/openwatersio/slackwater/commit/77194704cc28d98272e38c61d52e50ca41d0c799), [`95c1fe3`](https://github.com/openwatersio/slackwater/commit/95c1fe3978549e47063a3a28e5669ef65b958100), [`c97fa13`](https://github.com/openwatersio/slackwater/commit/c97fa1326432edd788ea358a81daa2af7480cb59), [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e)]:
  - @slackwater/engine@1.0.0-beta.3

## 1.0.0-beta.1

### Major Changes

- [#339](https://github.com/openwatersio/slackwater/pull/339) [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2) Thanks [@bkeepers](https://github.com/bkeepers)! - Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`.

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and its CSS variables from `--neaps-*` to `--slackwater-*`.

### Minor Changes

- [#340](https://github.com/openwatersio/slackwater/pull/340) [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035) Thanks [@bkeepers](https://github.com/bkeepers)! - Upgrade to @neaps/tide-database 0.10, which adds current stations to the database. Station lookups and predictions filter to tide stations, and `Station.disclaimers` is now optional.

### Patch Changes

- Updated dependencies [[`afab97b`](https://github.com/openwatersio/slackwater/commit/afab97bda2bdbad8736fc5779d3736afba69340d), [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2), [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035)]:
  - @slackwater/engine@1.0.0-beta.1

## 0.8.0

### Minor Changes

- [#301](https://github.com/openwatersio/neaps/pull/301) [`36a0b23`](https://github.com/openwatersio/neaps/commit/36a0b23a3f9b69fa52efc59cc62b877b0f90c7db) Thanks [@bkeepers](https://github.com/bkeepers)! - Drop the CommonJS builds; all neaps packages are now ESM-only. The CJS entries
  can't survive their dependencies going ESM-only, since they load them with
  `require()`. CommonJS consumers on Node 20.19+ / 22.12+ can still `require()`
  these packages via Node's `require(esm)` support.

- [#303](https://github.com/openwatersio/neaps/pull/303) [`4bf8c60`](https://github.com/openwatersio/neaps/commit/4bf8c60df48fe24433833f1cf7a105e9f63e4b0e) Thanks [@bkeepers](https://github.com/bkeepers)! - Update @neaps/tide-database to 0.9. Station prediction data now lives in an
  off-heap pack file read per station instead of being parsed into the JS heap
  at import, dropping baseline heap usage from ~118 MB to ~36 MB.

### Patch Changes

- Updated dependencies [[`36a0b23`](https://github.com/openwatersio/neaps/commit/36a0b23a3f9b69fa52efc59cc62b877b0f90c7db)]:
  - @neaps/tide-predictor@0.11.0

## 0.7.0

### Minor Changes

- [#198](https://github.com/openwatersio/neaps/pull/198) [`cd1341b`](https://github.com/openwatersio/neaps/commit/cd1341bc44e63398273dab4d2960c1437a15e518) Thanks [@bkeepers](https://github.com/bkeepers)! - Moved `useStation` into @neaps/tide-predictor so it can be used without the heavy dependency of @neaps/tide-database.

  Subordinate stations now use the `datums` and `harmonic_constituents` included in @neaps/tide-database 0.8 instead of resolving them from the reference station at prediction time.

### Patch Changes

- Updated dependencies [[`cd1341b`](https://github.com/openwatersio/neaps/commit/cd1341bc44e63398273dab4d2960c1437a15e518)]:
  - @neaps/tide-predictor@0.10.0

## 0.6.1

### Patch Changes

- [`1af0c22`](https://github.com/openwatersio/neaps/commit/1af0c22bb2181915d879821c17ed909731d2f1d2) Thanks [@bkeepers](https://github.com/bkeepers)! - Add `bbox` query parameter to `GET /stations` for filtering stations by bounding box. Pass a comma-separated string `minLon,minLat,maxLon,maxLat` to return only stations within that geographic area.

  Also allows reserved characters (e.g. commas) in the `query` parameter, enabling searches like `"San Francisco, CA"`.

  Bump `@neaps/tide-database` dependency to `0.7`.

- Updated dependencies [[`6feeca0`](https://github.com/openwatersio/neaps/commit/6feeca09bed1be0dde7b529965427655db004fbe), [`ccb662f`](https://github.com/openwatersio/neaps/commit/ccb662ff1742fcd504b8dcbdf876781a96ca4e71), [`c1f0144`](https://github.com/openwatersio/neaps/commit/c1f014473b63d0720f0f313b4c9d6b1b50d00a72), [`764b8c0`](https://github.com/openwatersio/neaps/commit/764b8c0dd0fb07bad272fcc4a39f6bd1af97814a)]:
  - @neaps/tide-predictor@0.9.0

## 0.6.0

### Minor Changes

- [#227](https://github.com/openwatersio/neaps/pull/227) [`b3efa7c`](https://github.com/openwatersio/neaps/commit/b3efa7cf2460f5f21e490b42f81782878f65d7ed) Thanks [@bkeepers](https://github.com/bkeepers)! - Add support for subordinate station predictions in the core library.

  `getTimelinePrediction` now supports subordinate stations, producing a continuous timeline by interpolating between offset-adjusted reference station extremes.

### Patch Changes

- Updated dependencies [[`b3efa7c`](https://github.com/openwatersio/neaps/commit/b3efa7cf2460f5f21e490b42f81782878f65d7ed)]:
  - @neaps/tide-predictor@0.8.0

## 0.5.1

### Patch Changes

- [#215](https://github.com/openwatersio/neaps/pull/215) [`df11392`](https://github.com/openwatersio/neaps/commit/df11392748559d477f0dc70ca910147fcc3414f3) Thanks [@bkeepers](https://github.com/bkeepers)! - Default to station's chart datum (usually LAT or MLLW)

## 0.5.0

### Minor Changes

- [#213](https://github.com/openwatersio/neaps/pull/213) [`9f3fdf6`](https://github.com/openwatersio/neaps/commit/9f3fdf6785492a97dae717a6257c5358fc661e07) Thanks [@bkeepers](https://github.com/bkeepers)! - Speed up extremes detection by ~100x, deprecate `timeFidelity` option on `getExtremesPrediction`, which will always be <1s now.

### Patch Changes

- Updated dependencies [[`9f3fdf6`](https://github.com/openwatersio/neaps/commit/9f3fdf6785492a97dae717a6257c5358fc661e07)]:
  - @neaps/tide-predictor@0.7.0

## 0.4.0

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

### Patch Changes

- Updated dependencies [[`355f696`](https://github.com/openwatersio/neaps/commit/355f6960af6fc6cd9a5c3d592b5303bb0e4485e9), [`ebb5dc0`](https://github.com/openwatersio/neaps/commit/ebb5dc02c9e4123bf6bd0ed4fd70531a5aa7eb79)]:
  - @neaps/tide-predictor@0.6.0

## 0.3.1

### Patch Changes

- [`c885cce`](https://github.com/openwatersio/neaps/commit/c885cceb9f1632bc2bdb087fccde3f43928c2c5e) Thanks [@bkeepers](https://github.com/bkeepers)! - Bump @neaps/tide-database to 0.4 for search support

## 0.3.0

### Minor Changes

- Use more efficient goespatial search #191

### Patch Changes

- Updated dependencies
  - @neaps/tide-predictor@0.5.0
