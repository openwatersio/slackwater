# @slackwater/datums

## 2.0.0

### Major Changes

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))

### Minor Changes

- Compute tidal datums from harmonic constants or from observed water levels with the new `@slackwater/datums` package: mean high and low waters, mean sea level, the astronomical tide bounds over a pinned 19-year epoch, Canada's Large Tide levels, China's Theoretical Lowest Tide by GB 12327-2022, and the spring and Indian Spring low waters. Observed high and low waters are tabulated after NOAA's Tidal Analysis Datum Calculator, and every prediction takes the nodal corrections the constants were fitted under. ([#570](https://github.com/openwatersio/slackwater/pull/570))

### Patch Changes

- Fix `computeDatumsFromObservations` throwing "Cannot set properties of undefined" on a record with almost no tide, such as a Great Lakes gauge, where two high or low waters are read out of time order. At such a record the once-a-day designation of higher highs and lower lows now searches every tide, as NOAA's Tidal Analysis Datum Calculator does, apart from the departures the package README lists, so its MHHW and MLLW can change. ([#577](https://github.com/openwatersio/slackwater/pull/577))
- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- Predict NOAA tides using January 1 equilibrium arguments and July 2 nodal corrections for each UTC calendar year. Pass `nodal: "yearly"` to a tide predictor, or use station records that declare `tide_nodal: "yearly"`. Swift and Kotlin tide stations expose the same mode. ([#597](https://github.com/openwatersio/slackwater/pull/597))
- Updated dependencies [[`0896166`](https://github.com/openwatersio/slackwater/commit/089616651d88182dccdeef82f01da0bac75dbe34), [`036a22e`](https://github.com/openwatersio/slackwater/commit/036a22e0ca04f961d0eee11e179adbb4de5aa285), [`212f15e`](https://github.com/openwatersio/slackwater/commit/212f15e2c99970c8d0dbb281e4e99583a5fdc5ae), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`7f8a8d6`](https://github.com/openwatersio/slackwater/commit/7f8a8d6b7c037f3e0b3f34296e73bf4fdebe6d4c), [`4a061eb`](https://github.com/openwatersio/slackwater/commit/4a061ebff84cf9eacebfd9a65c64a2b025a59226), [`52c9046`](https://github.com/openwatersio/slackwater/commit/52c904693498dc1d3fbb74c665270d61ecc1e669), [`c63b56a`](https://github.com/openwatersio/slackwater/commit/c63b56a9b8415dfb333de8b9b04df4641ddc707b), [`58b2d19`](https://github.com/openwatersio/slackwater/commit/58b2d19dff256b88cabf97d4fb4ca6b6e8615f0b), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce), [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38), [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c), [`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`7719470`](https://github.com/openwatersio/slackwater/commit/77194704cc28d98272e38c61d52e50ca41d0c799), [`6ee44d4`](https://github.com/openwatersio/slackwater/commit/6ee44d4754ad4901bb104c7a4cf2f3fbc4316cee), [`9a1c16b`](https://github.com/openwatersio/slackwater/commit/9a1c16b1e64485a70d3a8c88038804468a82f7ed), [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`5a9e0de`](https://github.com/openwatersio/slackwater/commit/5a9e0de0541cdab6fdf79f735e04320b648a3c17), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`743e02d`](https://github.com/openwatersio/slackwater/commit/743e02db52922a12d1a9be344ee1c423fc5b865d), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`b70f1c6`](https://github.com/openwatersio/slackwater/commit/b70f1c634fbed88cc6a937d812caf8bf1ebf3250), [`246cf14`](https://github.com/openwatersio/slackwater/commit/246cf14c3fadaf62a0204fe87c0f2996b85bea2c), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`ac0f9e0`](https://github.com/openwatersio/slackwater/commit/ac0f9e07edbf132a18bc0bbff35a05d9b48ad86b), [`cc82a21`](https://github.com/openwatersio/slackwater/commit/cc82a215b254e521d009669420263ce4895c1afc), [`b1e1a29`](https://github.com/openwatersio/slackwater/commit/b1e1a2990dfb0c6e192ee804a08fd0ebac40b215), [`afab97b`](https://github.com/openwatersio/slackwater/commit/afab97bda2bdbad8736fc5779d3736afba69340d), [`080dae7`](https://github.com/openwatersio/slackwater/commit/080dae730d18310f40aa1e505025527b4b15f568), [`8faa6a8`](https://github.com/openwatersio/slackwater/commit/8faa6a88c931989f1dc49b72c9c9c2c4c9e92e65), [`f213d74`](https://github.com/openwatersio/slackwater/commit/f213d7452156267c9f79af1190fb48e6f680e6b2), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229), [`4065e13`](https://github.com/openwatersio/slackwater/commit/4065e136d98a579ae5f8ab4ad96bf9fc6070225b), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`bfe73f9`](https://github.com/openwatersio/slackwater/commit/bfe73f9d62faa93f0885581e81b224634e78687b), [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2), [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12), [`3361a3d`](https://github.com/openwatersio/slackwater/commit/3361a3de4f8ad98fe1f0b6e6d1d07eb047434e81), [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a), [`0d41099`](https://github.com/openwatersio/slackwater/commit/0d4109957462b7a2de9af313eea36eba5dab1045), [`3330bc8`](https://github.com/openwatersio/slackwater/commit/3330bc83e64f6b074ea192d2755a8dcee1ef0d4b), [`95c1fe3`](https://github.com/openwatersio/slackwater/commit/95c1fe3978549e47063a3a28e5669ef65b958100), [`c97fa13`](https://github.com/openwatersio/slackwater/commit/c97fa1326432edd788ea358a81daa2af7480cb59), [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a), [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e), [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef)]:
  - @slackwater/engine@2.0.0

## 2.0.0-beta.1

### Patch Changes

- Refit saved models that were fitted with the default IHO corrections. Nearly every model is affected, because M2, O1 and Mf correct most other lines. `fitVersion` is now 5 in TypeScript, and the `ChsCurrentFit` stamp is now `48f95712b65b`. `ChsTideFit` and saved Swift and Kotlin `fit` results have no version, so refit them all. Recompute any harmonic datums you store, such as HAT and LAT. Those in `@slackwater/database` releases built with an earlier engine can differ from new predictions by up to about a centimetre until the database is rebuilt. ([#655](https://github.com/openwatersio/slackwater/pull/655))

  The IHO list's amplitude factors were too large: Mf's by up to 13%, O1's by about 0.9% and M2's by about 0.04%. Predictions and fits now use Mf = 1.043 + 0.414 cos N - 0.004 cos 2N, and constants of 1.0089 for O1 and 1.0003 for M2, which match Schureman's formulas. Stations analyzed with IHO's corrections usually move by a few millimetres, or more where Mf is unusually large, and their HAT and LAT now agree with Schureman's within about 0.3% of the amplitude for these lines. NOAA stations use Schureman's formulas and don't change.

- Updated dependencies [[`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`cc82a21`](https://github.com/openwatersio/slackwater/commit/cc82a215b254e521d009669420263ce4895c1afc)]:
  - @slackwater/engine@2.0.0-beta.1

## 2.0.0-beta.0

### Major Changes

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))

### Patch Changes

- Updated dependencies
  - @slackwater/engine@2.0.0-beta.0

## 0.1.0-beta.2

### Patch Changes

- [#597](https://github.com/openwatersio/slackwater/pull/597) [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef) Thanks [@clarkbw](https://github.com/clarkbw)! - Predict NOAA tides using January 1 equilibrium arguments and July 2 nodal corrections for each UTC calendar year. Pass `nodal: "yearly"` to a tide predictor, or use station records that declare `tide_nodal: "yearly"`. Swift and Kotlin tide stations expose the same mode.
- Updated dependencies [[`bfe73f9`](https://github.com/openwatersio/slackwater/commit/bfe73f9d62faa93f0885581e81b224634e78687b), [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12), [`3330bc8`](https://github.com/openwatersio/slackwater/commit/3330bc83e64f6b074ea192d2755a8dcee1ef0d4b), [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef)]:
  - @slackwater/engine@1.0.0-beta.18

## 0.1.0-beta.1

### Patch Changes

- [#577](https://github.com/openwatersio/slackwater/pull/577) [`1d798fc`](https://github.com/openwatersio/slackwater/commit/1d798fcb428ed78dbcfad3fb0a7b459afd78223b) Thanks [@bkeepers](https://github.com/bkeepers)! - Fix `computeDatumsFromObservations` throwing "Cannot set properties of undefined" on a record with almost no tide, such as a Great Lakes gauge, where two high or low waters are read out of time order. At such a record the once-a-day designation of higher highs and lower lows now searches every tide, as NOAA's Tidal Analysis Datum Calculator does, apart from the departures the package README lists, so its MHHW and MLLW can change.
- Updated dependencies [[`3361a3d`](https://github.com/openwatersio/slackwater/commit/3361a3de4f8ad98fe1f0b6e6d1d07eb047434e81)]:
  - @slackwater/engine@1.0.0-beta.16

## 0.1.0-beta.0

### Minor Changes

- [#570](https://github.com/openwatersio/slackwater/pull/570) [`02d36af`](https://github.com/openwatersio/slackwater/commit/02d36aff574426b25f5cdd2336f0fa601185810d) Thanks [@bkeepers](https://github.com/bkeepers)! - Compute tidal datums from harmonic constants or from observed water levels with the new `@slackwater/datums` package: mean high and low waters, mean sea level, the astronomical tide bounds over a pinned 19-year epoch, Canada's Large Tide levels, China's Theoretical Lowest Tide by GB 12327-2022, and the spring and Indian Spring low waters. Observed high and low waters are tabulated after NOAA's Tidal Analysis Datum Calculator, and every prediction takes the nodal corrections the constants were fitted under.

### Patch Changes

- Updated dependencies [[`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a)]:
  - @slackwater/engine@1.0.0-beta.15
