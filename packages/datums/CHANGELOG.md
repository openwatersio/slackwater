# @slackwater/datums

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
