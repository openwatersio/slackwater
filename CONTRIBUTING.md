# Contributing to Slackwater

Contributing guidelines for humans and AI agents.

Every change follows the org-wide [rigor rules](https://github.com/openwatersio/.github/blob/main/docs/agents/rigor.md). The first of them: when something fails or looks wrong, find the cause and fix it there instead of working around it.

## Project Overview

Slackwater is a TypeScript tide and current prediction engine split into multiple `packages/*` in a monorepo:

1. **`@slackwater/engine`** - Core harmonic calculation engine (astronomy coefficients, tidal constituents, node corrections)
2. **`slackwater`** - User-facing API that wraps the predictor and integrates with `@slackwater/database` for station lookups
3. **`@slackwater/api`** - HTTP JSON API server built with Express, provides REST endpoints for tide and tidal current predictions with OpenAPI validation
4. **`@slackwater/cli`** - Command line interface built with Commander, distributed as npm package, Homebrew formula, and standalone SEA binaries
5. **`@slackwater/datums`** - Tidal datums reduced from harmonic constants over a pinned 19-year epoch, or from observed water levels

## Critical Architecture Patterns

### Station Resolution & Data Flow

The `slackwater` package acts as a coordinator between the external `@slackwater/database` (station data) and `@slackwater/engine` (calculations). Key flow:

```typescript
// User provides lat/lon → find nearest station → extract constituents → run predictor
await nearestStation(position) → station.harmonic_constituents → createTidePredictor(constituents)
```

Importing a package reads no station data: every `slackwater` function that needs the database is async and calls `loadStations()`, which returns one shared instance. Keep top-level await out of library and CLI source, because `build-sea.ts` bundles the CLI to CommonJS, and derive station lists on first use rather than at module scope. Tests, benchmarks, and examples can await at the top level.

For **subordinate stations** (lack their own harmonic data), the code automatically resolves to their reference station via `station.offsets?.reference`. See [packages/slackwater/src/index.ts](packages/slackwater/src/index.ts).

Prepared subordinate tide curves cache turning points for an inclusive window. Each height uses local knot selection. Swift and Kotlin sample their one-second half-cosine timeline, and TypeScript maps through the reference tide at the requested instant.

`findStation` follows redundant tide IDs only to accepted records with a prediction model. An automatic replacement must preserve commercial-use permission from the former record; direct noncommercial lookups remain available.

### Tidal Constituent & Node Correction System

The predictor uses the harmonic constituents defined in [data.json](packages/engine/src/constituents/data.json), derived from the [IHO TWCWG standard](docs/TWCWG_Constituent_list.md). Three node correction formula sets are supported for prediction and fitting: **IHO** (default, simplified Fourier series), **Schureman** (legacy, exact spherical geometry) and **Foreman** (t_tide's and UTide's satellite corrections, which take the site's latitude), selectable via options:

```typescript
createTidePredictor(constituents, { nodeCorrections: "iho" }); // default
createTidePredictor(constituents, { nodeCorrections: "schureman" });
createTidePredictor(constituents, {
  nodeCorrections: "foreman",
  latitude: 59.9,
});
```

`fit` and the predictors pick and check the set through `correctionsFor` and `checkForemanLine` in [resolve.ts](packages/engine/src/node-corrections/resolve.ts), so they check the set and latitude alike and refuse the built-in catalog lines that are incompatible with Foreman. TypeScript fitting, selection and prediction, plus Swift and Kotlin prediction, reject the same incompatible arguments even when supplied as aliases, compound members or phases shifted by a whole turn. They share `fixtures/foreman-definition-compatibility.json`. The TypeScript predictors read a null or empty set as IHO's and skip names the catalog doesn't know where `fit` throws `unknownConstituent`. Under Foreman they refuse t_tide's H1 and H2. The TypeScript station wrappers pass the metadata that accompanies the harmonic constants. They use the correction method and constituent definitions from the database when present. Foreman's latitude belongs to the harmonic reference. The tide wrapper reads it from the record or resolves it through `options.reference`. Swift and Kotlin predict with IHO's, Schureman's or Foreman's (`NodeCorrections`), carried by the catalog a station predicts with, so subordinates follow their reference; Foreman's tables reach them through `gen-catalog.mjs`. All three check `fixtures/foreman-utide.json`, UTide's own f and u written by `packages/engine/scripts/gen-foreman.py`, and `fixtures/prediction-foreman.json`, written by `gen-golden.mjs`. The same generator writes `fixtures/prediction-schureman.json` for Swift and Kotlin tide and current parity. TypeScript, Swift and Kotlin also read `fixtures/schureman-equations.json` for individual factors and phases. This fixture is maintained by hand and checked by the language test suites.

NOAA tide predictions can use yearly timing in all three engines. The engine takes January 1 equilibrium arguments and July 2 corrections for each UTC year. The shared `fixtures/yearly-tide-prediction.json` checks heights and tide turns across New Year. Regenerate it with `npm run build --workspace @slackwater/engine && node fixtures/generate/gen-golden.mjs`. The Swift and Kotlin CI suites check NOAA’s published hourly heights at Friday Harbor and Boston using `fixtures/realworld-noaa-yearly.json`, generated by `node fixtures/generate/gen-realworld.mjs`. The TypeScript suite checks NOAA’s published Kodiak high water. `npm run fixtures:check` checks both generators.

For detailed internals (catalog definitions, nodal corrections, compound members), see [packages/engine/README.md](packages/engine/README.md#architecture-internals).

### Current Stations

Tidal currents reuse the harmonic machinery with the result read as signed velocity in knots along the flood axis. `createCurrentPredictor` produces timelines and slack and flood/ebb maximum and minimum events (extracted per UTC day so results never depend on the requested window); `createSubordinateCurrentPredictor` applies NOAA's two-slack offset reduction against a reference predictor, with offset times in seconds at the engine level. `useCurrentStation` consumes `@slackwater/database` stations with `kind === "current"`, converting the database's offset minutes and predicting harmonically whenever a station carries its own constituents. Flood and ebb directions are optional throughout; an event for a phase without a published direction has no `direction`. Timeline points include nonnegative `magnitude` in knots and `direction` in degrees true when known. When full speed is known but its direction is not, `magnitudeIsKnown` keeps the engines from substituting a phase bearing or inventing slack. Optional minor-axis constituents, mean flow, and azimuth enable vector prediction in TypeScript, Swift, and Kotlin; events stay on the signed major axis. Without minor data, magnitude is absolute speed and direction is the published phase bearing; zero vectors have no direction. `useCurrentStation` reads `current.minor_constituents`, `current.minor_mean_flow`, and `current.azimuth` from database or caller-supplied records. NOAA harmonic records supply published minor-axis data; subordinates keep their scalar reduction. The three engines share `fixtures/currents-vector.json`, generated by `gen-currents.mjs`. The `slackwater` package resolves a subordinate's `current.offsets.reference` id automatically. Its location lookups skip secondary depth bins (`@N` ids) and stations `currentStationUnavailableIn` refuses (CHS stations, matched by `source.name`, and stations with no model); `findCurrentStation` still finds them by id, and their prediction methods throw the reason. Validation runs against NOAA's own predictions via the `fixtures/currents-golden-*.json` fixtures at the tolerances in [docs/CONTRACT.md](docs/CONTRACT.md); `fixtures/generate/gen-currents.mjs` generates the TS-side parity fixture checked by `npm run fixtures:check`.

### @slackwater/api Architecture

The API package (`packages/api`) exposes tide and tidal current predictions via Express HTTP endpoints. Key design patterns:

- **Routes** (`src/routes.ts`) - Handles Express request/response for all endpoints
- **OpenAPI specification** (`src/openapi.ts`) - Full 3.0.3 schema with validation middleware, built from the database's datums by `loadOpenapi()` and `loadCurrentsOpenapi()`
- **Request validation** - Uses `express-openapi-validator` to enforce OpenAPI schema for all requests/responses
- **Wrapper integration** - Calls `slackwater` package functions (`nearestStation`, `findStation`, `stationsNear`, `datumUnavailable`, and `findCurrentStation`, `parseCurrentBin`, `currentStationUnavailableIn` for currents) to perform predictions

**Endpoints:**

- `GET /` - API information (name, version, docs link)
- `GET /openapi.json` - Returns OpenAPI specification
- `GET /extremes` - Get high/low tide predictions near coordinates
- `GET /timeline` - Get water levels at regular intervals near coordinates
- `GET /stations` - Search stations by query, find by proximity, or list all
- `GET /stations/:source/:id` - Get a specific station by source and ID
- `GET /stations/:source/:id/extremes` - Get extremes for a specific station
- `GET /stations/:source/:id/timeline` - Get timeline for a specific station

**Current endpoints** (a sibling route group, `/currents` by default):

- `GET /currents/events`, `GET /currents/timeline` - Current events or signed speed timeline near coordinates
- `GET /currents/stations`, `GET /currents/stations/:source/:id[/events|/timeline]` - Current station lookup and per-station predictions

Current routes live in `src/currents.ts` with their own spec (`loadCurrentsOpenapi` in `src/openapi.ts`, sharing the tide spec's parameters and schemas). `src/router.ts` gives both route groups the same JSON parsing, `/` and `/openapi.json` routes, and error handler. A station ID without a bin is the station's primary bin; `@N` selects bin N (`noaa/EPT0003@11`). Listings show each station once with its `bins`. Bin parsing and the rule for which stations can be served come from `slackwater` (`parseCurrentBin`, `currentStationUnavailableIn`). Listings carry each station's `attribution` and `license` in every mode, so a list can credit its stations without fetching each record. Stations whose predictions can't be served (CHS, whose terms forbid redistribution, and records with no model) are flagged `predictions: false` in every listing mode and refused by the prediction endpoints (451 for CHS, 404 for no model). A station the database has withdrawn (`quality.accepted` is false and no replacement applies) is 410 on the `:source/:id` station endpoints, with the database's `reason`, `issues` and `redundant`: `findStation` and `findCurrentStation` throw `StationWithdrawnError`, and the router's error handler formats it. Its message keeps the "Station not found" prefix, which signalk-tides matches on. The location endpoints look up stations through `@slackwater/database` directly rather than `nearestCurrentStation`: they skip stations with no model, but a CHS station that is nearest still decides and is refused with 451, so they never answer for a different channel farther away. The Boundary Pass record has no source prefix, and former IDs the database has renamed (CHS's `chs-active-pass`, now `chs/07527`) are one segment too, so single-segment `/currents/stations/:id` routes serve both. The tide `/extremes` and `/timeline` use `nearestStation`, which skips ports with no model but not CHS ports: when a CHS port is nearest, they answer from a modeled station within 2 km of it (`SAME_HARBOR_KM`) or refuse with 451. `hasTideModel` in the `slackwater` package decides that from the station's harmonic constituents alone, since the database fills a subordinate's in from its reference. Tide listings exclude stations without a model. Direct station lookups still expose `predictions` and an `unavailable` reason, and `/tides/stations/:source/:id/extremes` and `/timeline` refuse a station without a model as the current routes do. Single-segment `/tides/stations/:id` resolves a former ID such as `chs-campbell-river`.

**Prefix mounting:** `createApp` mounts the tide routes at `prefix` (default: `/tides`) and the current routes at `currentsPrefix` (default: `/currents`). Each group's OpenAPI document sets `servers` to wherever it is mounted.

**Bounding-box listings:** Both station route groups use `stationsInBounds` in `packages/api/src/bbox.ts`. A validated box whose west longitude exceeds its east longitude crosses the dateline; the helper queries each side separately because the database's spatial index requires ordered longitude bounds. Both queries retain the route's station filter, including the current primary-bin rule. This does not change harmonic predictions or the database itself.

```typescript
// Standalone server with default /tides prefix
import { createApp } from "@slackwater/api";
const app = createApp(); // /tides/extremes, /tides/stations, ... and /currents/events, ...
app.listen(3000);

// Mount at root
const app = createApp({ prefix: "/" }); // /extremes, /stations, ... and /currents/events, ...

// Mount routes into an existing Express app
import { createRoutes, createCurrentRoutes } from "@slackwater/api";
import express from "express";
const app = express();
app.use("/api/tides", createRoutes());
app.use("/api/currents", createCurrentRoutes());
```

### @slackwater/react Architecture

The React components follow the Slackwater iOS app, which is their design source; its `docs/scrubber.md` specifies the timeline. `src/components/Scrubber.tsx` is the strip shell every timeline shares: scrolling, the magnet, the opening glide, the slider semantics, the lead and pill overlays, and the day, sun, and past chrome. A `Track` object supplies what differs by kind: the curve and its marks, the lead reading, the stops, and the magnet targets. `CurrentScrubber.tsx` and `TideScrubber.tsx` each build one; the tide track also governs its vertical scale against the water in view (`utils/tide.ts`), while tide readings, rates, and swings come from `@slackwater/engine`. `TideStation` and `CurrentStation` share the page scaffold, week window, and schedule card in `StationPage.tsx` and `Schedule.tsx`. Between the strip and the schedule, `SummaryTiles.tsx` draws the water tile above Moon and Sun in narrow panes, and all three in a row in wide panes at the scrubber's selected moment, which pages read through `useSelected` so a scrub re-renders only the tiles. `utils/standing.ts` builds the Range and Next max tiles and ranks them with the engine's `peakRank` against the fifteen station-local days either side of the page's opening day, fetched once per page (`useFortnight`). The tiles, the tile builders and `RangeOutlook` are exported for pages that draw their own strip, so they take their predictions as props and never load any; `StationRangeOutlook` is the station page's loading wrapper. Without a `time`, for a server render with no moment, the tiles read "—" and keep their size, and `RangeOutlook` draws every day alike. `utils/moon.ts` holds the phase names, tide labels, and glyph path, using `@openwaters/almanac` for lunar readings. Solar and lunar searches use Almanac’s UTC interval from 1950 through 2100, clipping windows at its boundaries. `StationCard` is the one card for search, nearby lists, and the widget: `StationCardFace.tsx` holds the shell and readings, `StationCardGraph.tsx` draws the curve for either kind, and `utils/card.ts` holds the window, readings, and the merging of the separate tide and current listings (`/tides/stations`, `/currents/stations`) by distance or search rank. `TideConditions` is the same face and graph over a narrower span. A station's `attribution` is a paragraph no card fits. Search and nearby lists collect it in a collapsed Data sources disclosure through `StationCredits`, each distinct credit once (`utils/credit.ts`). Station pages include their own credit with the nearby credits, including while nearby data loads or fails. The widget prints its credit below the card by default. Hosts that show the full station attribution elsewhere can pass `caption={false}` to omit both its figure and caption; `useStation(id)` exposes the credit for a host-owned `StationCredits` disclosure. The map's attribution control initially shows credits for five seconds before folding to ⓘ and includes the selected station and stations predicted in view, alongside the basemap's credit. `StationsMap` follows the app's `MapScreen.swift` and `MapStyleBuilder.swift`: `utils/pin.ts` holds the visible set (the stations in the padded camera box, one per 44 px cell by `pinRank`, which also orders colliding labels within each symbol layer and reads each tide's range from the listings' `astronomical_bounds`) and each pin's state, `utils/pin-images.ts` draws each pin look on a canvas when MapLibre first asks for it, and the pins read the card's own queries through `timelineQuery`, `extremesQuery`, `currentTimelineQuery`, and `currentEventsQuery`, so a pin and its card share one fetch. A camera box across the antimeridian is listed as one `bbox` with west past east, which the API, or an injected data source, lists on both sides of 180°. Predictions load only for stations inside the view from zoom 9.5. Colors come only from the `--sw-*` variables in `src/styles.css`. Tests run in vitest browser mode against a real `@slackwater/api` server started by `test/globalSetup.ts`.

React current cards and scrubber leads show full predicted speed and Set, the direction toward which water flows. The persisted provider `setFormat` preference selects compass points by default or three-digit degrees without a T suffix. Visible and spoken readings and schedule bearings share that preference; standalone scrubbers take it as a prop. Station details retain fixed bearings in degrees without a T suffix. `utils/current.ts` interpolates the velocity vectors between samples; older data sources without magnitude fall back to absolute signed speed and published flood/ebb bearings. Exact zero vectors have no Set. The signed graph, its events and axis windows retain major-axis meaning, separately from the instantaneous reading. A component zero does not establish a rotary-current minimum. Map pins retain their major-axis values, colors and published bearings. As in the app, nothing a reader sees or hears says "axis": pills, schedule rows, tiles, pins and the legend say Slack, Slack window and kn.

`TideScrubber` takes gauge readings as `live`. `src/utils/live.ts` turns them into stretches of smoothed gaps from the prediction, and the strip reads a level through them first: the lead, the riding dot, the scale and the white line all come from the same `liveLevels` result, cut at the strip's own now, which `Scrubber` reports through `onClock`; a host that fetches readings on an open page passes `now`, and the shell moves a reader resting at now along with it. A server render with no `now` therefore draws nothing live. The line and the scale sample each stretch at `liveTimes`, the moments its level changes slope, and only inside the view being drawn. The strip fetches nothing and credits nothing: readings, their units and datum, and their source's credit are the host's.

Current event kinds distinguish same-direction lulls (`minFlood` and `minEbb`) from maximum flow. A minimum remains a curve knot, chart mark, schedule row, and commentary stop, but never a next maximum or a maximum used for rankings. The event type comes from signed turning direction, independently of display rounding. Subordinate minima use their signed phase's maximum time and speed adjustments, matching NOAA's published tables; [XTide's comparison](https://flaterco.com/xtide/mincurrents.html#b4) documents the distinction from XTide's minimum-time adjustment rule. Keep the TypeScript, Swift, and Kotlin kinds and their consumers in agreement.

`SlackwaterProvider` supplies a `SlackwaterDataSource` to every hook, map query, and prefetch helper. `data-source.ts` defines the contract and wraps the HTTP client for `baseUrl` consumers; hosts can inject local or precomputed predictions, which still come from the host's data source: React depends on `@slackwater/engine` for its readings but not on the station database or a prediction catalogue. Query keys include the source's stable dataset/revision/access-policy key. Changing that key remounts provider children to discard old placeholders and component-held predictions. Server prefetch and hydration must agree on source identity, units, and Date serialization. The source owns availability and license filtering for listings and direct requests.

### @slackwater/datums Architecture

The datums package (`packages/datums`) reduces tidal datums from harmonic constants (`computeDatums`) or from observed water levels (`computeDatumsFromObservations`, `observedMeanLevel`), with plain `{ time, level }` samples in and a map of datum heights out, and no file or network access. It depends only on `@slackwater/engine`, which it calls for every prediction. Each prediction takes the caller's `nodeCorrections` and `latitude`, including the gap fill in the observed path, because constants predict correctly only under the corrections they were fitted with. Constants go to the engine as given, so it skips and refuses names exactly as it does when predicting; `src/constituents.ts` resolves names the same way to report skipped ones in `ignoredConstituents`, to find amplitudes through aliases and definitions, and to refuse two entries for one constituent in `computeDatums`, where an amplitude formula would read only one. A `Z0` constant and a numeric `offset` shift every harmonic datum alike. The harmonic epoch defaults to the pinned `DATUM_EPOCH`, so the same constants always give the same datums. Each method follows a published one, with the departures the package README lists: observed highs and lows by a port of NOAA CO-OPS's Tidal Analysis Datum Calculator picker (`src/tabulate.ts`: filter, `checkTides`, PolyFit or ±30-minute picks, EXHL and DIUR), LLWLT and HHWLT by the Canadian Tidal Manual over complete calendar years, and TLT by GB 12327-2022 Appendix J (`src/tlt.ts`). The reductions are TypeScript only, like `fit`'s analysis options, since they serve station analysis rather than prediction on devices. Choosing a station's chart datum by country and sea stays with the station database. The methods, their sources and the known limitations are in [packages/datums/README.md](packages/datums/README.md).

### @slackwater/cli Architecture

The CLI package (`packages/cli`) provides a terminal interface for tide and current predictions. Key design patterns:

- **Commander** for command parsing with `exitOverride()` for testability
- **Formatters** (`src/formatters/`) - Pluggable output formatters (`text`, `json`) with an ASCII chart for timeline
- **Station resolution** (`src/lib/station.ts`) - Shared logic for `--station`, `--near`, and `--ip` options across commands
- **SEA binaries** - Built via `scripts/build-sea.ts` using Node.js Single Executable Applications for standalone distribution. The station database is embedded as an SEA asset, because `@slackwater/database` normally reads it from disk, and its attribution ships as `NOTICE` in each release archive. `npm run smoke:sea` runs the built binary, and CI runs it before any binary is uploaded.

- **Current stations** (`src/lib/currents.ts`) - Resolves `--station` (with `@N` bins), `--near`, and `--ip` for the `currents` subcommands and shapes their output like the `@slackwater/api` current endpoints. `--near` follows the API's rule: it skips stations with no model, but a nearest CHS station is refused rather than replaced by one farther away.

**Commands:** `extremes`, `timeline`, `stations`, `currents` (`events` by default, `timeline`, `slack`, `stations`), `serve`

**Distribution:** npm (`@slackwater/cli`), Homebrew (`openwatersio/tap/slackwater`), shell installer (`install.sh`), and pre-built binaries on GitHub Releases. The Homebrew formula (`packages/cli/homebrew/slackwater.rb`) installs the npm package on Homebrew's `node`, so the release workflow renders it from the published npm tarball rather than the SEA binaries. The SEA binaries serve the shell installer and the Releases page; `install.sh` runs the binary before installing it so a missing system library fails with instructions.

**Testing:** Uses `vitest` with a `run()` helper (`test/helpers.ts`) that invokes the CLI programmatically via Commander's `parseAsync`. The serve command exports a `stop()` function for test cleanup.

## Development Workflows

### Build & Test

```bash
npm run build              # Builds all workspace packages (uses tsdown/tsc)
npm test -- --run          # Runs vitest across all packages
npm run coverage           # Generates coverage report to coverage/
npm run lint               # ESLint + Prettier check
npm run format             # Auto-format with Prettier
```

Tests are split per-package in `packages/*/test/`. The root `vitest.config.ts` uses projects to run all workspace tests together.

When you bump `@slackwater/database`, run `npm dedupe --package-lock-only --ignore-scripts` after `npm install`. npm otherwise gives `datums`, `react` and `slackwater` their own copies of the published `@slackwater/engine` instead of the workspace link at `node_modules/@slackwater/engine`, and the build fails on engine exports that aren't published yet. The lockfile workflow fails when the link is missing or a workspace has its own engine copy, and the deduped lockfile survives its `npm install --package-lock-only`.

The `react-bundle` Node project builds the React package into temporary output and bundles consumer entries with Rolldown. It checks that scrubber-only consumers drop the map imports while station and map consumers retain them. This runs with the normal suite without requiring workspace `dist` directories before the tests.

The React station pages share `Scrubber.tsx` for movement and next-event commentary, `SummaryTiles.tsx` for the water/Moon/Sun layout, and `StationList.tsx` with search for Nearby's three cards. `NearbyMap.tsx` loads near the viewport and frames the listed stations with the origin. Full maps put units in a bottom legend; framed maps retain units on their pins. Comfort current changes the signed graph’s window edges; its axis zeros remain graph events and do not determine the full-speed reading’s state.

### Package Publishing

One Changesets workflow versions the six public npm packages and the private `@slackwater/native` workspace. The latter holds the shared Swift and Kotlin version and [changelog](native/CHANGELOG.md). Only the six public packages ship to npm.

The migration sets all seven versions to `2.0.0-beta.0`. Merging that version change to `main` releases the first beta automatically once checks pass. After that, Changesets opens or updates one **Version Packages** PR on `main` with the affected versions, changelogs and workspace lockfile. Review the PR and merge it to release those versions. Run `npm run test:release` to exercise versioning, packaging and recovery locally.

Before merging any version change, including a beta, follow the [Open Waters release checklist](https://github.com/openwatersio/.github/blob/main/docs/agents/releases.md). Preserve lasting guidance in maintained docs and have a maintainer review any retired specs or plans. If the bot's push to the version PR has no CI run, start one on its branch with `gh workflow run ci.yml --ref changeset-release/main`. Check the run matches the PR's current commit before merging.

### Release Notes

Run `npm run changeset` at the repository root. Select every package affected by a user-visible change. Include `@slackwater/native` for Swift, Kotlin or either IWLS client. Name the language when only one port changes. For a change shared with TypeScript, select the affected npm packages in the same changeset.

Choose `major` for an incompatible change, `minor` for a compatible addition or `patch` for a fix. Each selected package gets the summary in its changelog. Describe one change a developer will notice, putting upgrade steps first, including any saved fits to discard or regenerate. For example, a fix shared by the three engines could look like this.

```md
---
"@slackwater/engine": patch
"@slackwater/native": patch
---

Tide turns at midnight UTC now appear once in both short and full-day searches.
```

Commit the new Markdown file in `.changeset/`. Empty frontmatter loses the summary. All seven packages share the root `.changeset/pre.json`, and each affected package advances its own beta counter. Changesets moves versioned beta entries into `.changeset/pre/`. Keep them there for the stable release.

The release workflow checks that all seven packages target 2.0.0 during this beta and exit together. After 2.0, a package can enter another beta independently. The [station database](https://github.com/openwatersio/slackwater-database) ships separately. When changing beta series, check that its optional engine peer range includes the new prerelease and run the npm consumer rehearsal with strict peer resolution.

#### Releasing 2.0.0

1. Review the accumulated notes in `.changeset/pre/` for migration instructions, PR links and advice specific to earlier betas. Update the install examples from `@beta` to the stable channel in the release PR.
2. On a branch from current `main`, run `npm run changeset -- pre exit` once at the root. Commit the change to `"mode": "exit"` in `.changeset/pre.json` and merge it through a PR.
3. Review the generated **Version Packages** PR. Check that all seven versions move to `2.0.0` together and that the changelogs include the relevant beta notes. Merge after CI passes. Check the npm versions, Git tags and [GitHub releases](https://github.com/openwatersio/slackwater/releases) for the merged commit.

#### Swift and Kotlin releases

On a version-changing push, [Release](.github/workflows/release.yml) publishes the tested npm tarballs, if any, then pushes the affected tags atomically at the same tested SHA. Native tags use `vX.Y.Z-beta.N` or `vX.Y.Z`. npm tags use `<package>@<version>`.

Release calls [Native release](.github/workflows/swift-release.yml) for a new native version. A manual push of a native tag also runs that workflow. It checks the tag against the native manifest, extracts the matching changelog section, resolves both products in an exact-version SwiftPM consumer and runs the Kotlin source consumer. Once both checks pass, it publishes a GitHub prerelease for a beta or a public release for a stable tag. A retry preserves any existing draft or published release.

See the [Swift](swift/README.md#releases) and [Kotlin](kotlin/README.md#releases) instructions for pinning a release. Keep the generated `Slackwater for Swift and Kotlin@<version>` title. [Open Waters updates](https://openwaters.io/updates/) uses it to distinguish stable native releases from the old Neaps tags. Check the entry after the next rebuild.

#### npm releases

Every main push runs CI, the full reference benchmarks, the npm and Actions lockfile checks, and the three-platform CLI build and smoke tests. A push that changes public workspace versions stages their built npm tarballs and checks each package entry point. Once the checks pass, the release job publishes those same tarballs in workspace dependency order with npm provenance and lifecycle scripts disabled. Each internal runtime dependency must already be on npm or precede the package in the same publish plan. After publication, the workflow reconciles GitHub releases and dispatches CLI distribution for the exact CLI tag.

#### Release recovery

Before merging a version PR, wait for it to include any new changesets, especially migration instructions. The tag includes all code on the merged commit. A late note in `.changeset/` stays queued for the next version PR even though its code ships in this release. Native notes still in `.changeset/pre/` block a stable release because Changesets must first collect that archive.

Correct a partial 2.0 promotion on `main` by finishing the missing versions and notes together. The release planner selects the entire set on that correction. If the fix changes only release notes, run recovery with the original version commit. Finish recovering the joint release before merging another version PR. Recovery stops if any 2.0.0 participant has been superseded.

SwiftPM can resolve the tag as soon as it is pushed. The remote consumer test needs that tag. If either native check fails, retry a transient failure on the original commit. For a source fix or a reverted release, cut a new version before tagging again.

For a partial publish or transient failure, rerun the original workflow even if `main` has advanced. Its push range selects the versions and its tested SHA identifies their source. Existing npm versions must have that exact `gitHead`, and existing tags must resolve to that SHA. A delayed older version uses the npm `backfill` tag to preserve a newer `latest` or prerelease channel. Never move a release tag.

If checks failed before publication and a later fix on `main` passes them, recover from corrected `main` by supplying the full SHA of the original version-changing commit. Recovery reruns the gates, reports superseded versions and selects only versions introduced by that commit that are still current. A version already published or tagged from another SHA requires a retry of the original run or a new version.

```bash
gh workflow run release.yml --ref main -f recover='<original-version-commit-sha>'
```

To repair binaries, checksums, or the Homebrew formula for an existing CLI release, dispatch the maintained workflow on `main` with the published tag.

```bash
gh workflow run build-binaries.yml --ref main -f tag='@slackwater/cli@<version>'
```

If an archive is missing and the release already has checksums, provide the original Actions run with `-f archive_run='<run-id>'`. The repair uses retained archives and checks their bytes against the published manifest before upload. Some older tags do not contain the current binary toolchain, and a rebuild can produce different archive bytes. Actions artifacts expire according to repository retention settings. When the original archives are unavailable, ship a new CLI version with new checksums.

After the release workflow publishes, give the release for the umbrella `slackwater` package a headline that says what changed, in sentence case with no version and no closing period: `gh release edit slackwater@<version> --repo openwatersio/slackwater --title "<headline>"`. The [openwaters.io/updates](https://openwaters.io/updates/) page groups one publish run into one entry titled from that release.

### Import Conventions

**Always use `.js` extensions** in TypeScript imports:

```typescript
import harmonics from "./harmonics/index.js"; // correct
import harmonics from "./harmonics/index"; // will break
```

This is required for ESM compatibility (see `tsconfig.json` with `moduleResolution: "bundler"`).

## Testing Patterns

`mise.toml` pins Swift 6.4.0 and requires mise 2026.9.11 or newer, whose built-in Swift installer selects the correct Ubuntu 26.04 archive. Run `mise install swift` and `mise exec swift -- swift test -c release` from the repository root. Swift CI uses the same pin through `jdx/mise-action` on `ubuntu-latest` and `macos-latest`, including the watchOS build and tag-time SwiftPM smoke check. Both test jobs print the mise version, compiler path and compiler version and run independently so one platform's failure does not cancel the other. `Package.swift` declares tools version 6.0; that minimum is not a separate CI lane. Select a local Xcode SDK compatible with the pinned compiler. Node-only jobs read the Node pin through `actions/setup-node` and do not install Swift. Follow the shared [Swift toolchain guidance](https://github.com/openwatersio/.github/blob/main/docs/agents/swift.md) when selecting a local compiler, changing runner images or validating an installer. The Swift test commands and cross-port requirements below remain this repository’s contract.

The Swift engine is in `swift/Sources/SlackwaterKit`; run `mise exec swift -- swift test -c release` for its golden and prediction tests. Harmonic fitting evaluates per-sample astronomy and uses Accelerate QR least squares on Apple platforms. `@slackwater/engine` exports the corresponding TypeScript `fit(samples, names)` alongside prediction, and the Kotlin engine exports `fit(samples, constituents)`; both solve with the same handwritten bounded-batch Householder QR, which TypeScript keeps for small fits and where the normal equations can't promise its answer, and replaces with the normal equations on larger ones (see the [engine README](packages/engine/README.md#harmonic-fitting)). The TypeScript `rowCacheBytes` option has no counterpart either. All three consume `fixtures/harmonic-fit-parity.json` and `fixtures/harmonic-fit-invalid.json`; update and run all three suites when changing their contract. The TypeScript `fit` also takes `weights`, `robust`, `dropDependent`, `confidence`, `nodeCorrections`, `latitude` and `nodal`, and `selectConstituents` picks constituents by Foreman's Rayleigh pairs and SNR; these serve the station analysis in [slackwater-database](https://github.com/openwatersio/slackwater-database) and have no Swift or Kotlin counterpart, and without them `fit` keeps the shared contract. Its conditioning diagnostics come from the final solver's factor of the exact weighted design: `conditionNumber` is for X rather than XᵀX, and coefficient correlations exclude the offset. Selection only applies a correlation cut when its caller supplies `maxCoefficientCorrelation`, conditioning the basis before applying SNR and repeatedly removing the lower-priority member of the worst remaining pair until the returned set satisfies both bounds. Every client fits a CHS tide port with the same recipe, `chsTideFit` in TypeScript and `ChsTideFit` in Swift and Kotlin, all three checked against `fixtures/chs-tide-fit.json`. `benchmarks/chs-fit.ts` validates the recipe on held-out CHS predictions against the bar in [docs/validation/chs-tides.md](docs/validation/chs-tides.md). CHS current gates use `chsCurrentFit` and `projectChsCurrent` (`ChsCurrentFit` in Swift and Kotlin), checked against `fixtures/chs-current-fit.json` and identified by a stamp that `fixtures/generate/gen-chs-current-golden.mjs` derives from the recipe and what it predicts for a fixed synthetic gate (`fixtures/chs-current-golden.json`). The stamp changes in all three engines when a change moves the golden gate's predicted velocity by 1e-4 kn or more, a slack or peak by 30 seconds or more, or a peak's speed by 0.001 kn or more, and when a basis line's speed, argument or nodal members change in the catalog, when its nodal corrections move by 1e-4 in amplitude factor or 0.01° in phase, since a saved fit's constants only hold against the arguments and corrections it was fitted with. `benchmarks/chs-current-fit.ts` scores the recipe on a year-round grid of held-out weeks (`npm run chs-current-fit`) and writes rows. The benchmarks workflow runs it quickly on branch pushes; run it locally to score every gate and held-out week. [openwatersio/chs-current-validation](https://github.com/openwatersio/chs-current-validation) runs it in full every month for each recipe stamp its `targets.json` names, pools a year of rows per gate against the bar in [docs/validation/chs-currents.md](docs/validation/chs-currents.md), and publishes each gate's tier and bounds in its [releases](https://github.com/openwatersio/chs-current-validation/releases). A change to either recipe lands here with a benchmark run, never in a client. `SlackwaterIWLS` is a separate MIT Swift product for device-side IWLS fetching, with no dependency on `SlackwaterKit`. Its parsing and fetching rules are maintained in [docs/iwls-fetch.md](docs/iwls-fetch.md) and checked against synthetic `fixtures/iwls-fetch.json`; run `mise exec swift -- swift test -c release --filter SlackwaterIWLSTests`. `benchmarks/iwls.ts` implements the same contract in TypeScript for the benchmarks, and `npx vitest run --project benchmarks` checks it against the same fixture. It stays unpublished. Keep networking out of the prediction engines and CHS predictions out of API/CLI serving paths. TypeScript fits whose samples times columns squared reach 2²⁴, such as `chsCurrentFit`'s 210-day window, solve the normal equations where Swift and Kotlin use the QR, within the CHS stamp's tolerances. A change that moves what `fit` or `selectConstituents` returns, or the levels and extremes predicted from constants, past the tolerances in `fixtures/fit-version.json`, or is meant to change them, raises `fitVersion` in [fit.ts](packages/engine/src/fit.ts) and regenerates the fixture with `npm run build --workspace @slackwater/engine && node fixtures/generate/gen-fit-version.mjs`, since the generator reads the built package; `packages/engine/test/fit-version.test.ts` fails when its cases move and it wasn't raised. Consumers that store fits refit when it changes, so raise it only then.

The Kotlin/JVM engine lives in `kotlin/`, targets JVM 8 bytecode with `java.time.Instant` (Android minSdk 26), and accepts constants directly. It uses IHO corrections by default and also supports Schureman and Foreman corrections. It has no runtime I/O or station database. The `kotlin/iwls` subproject (`io.openwaters:slackwater-iwls`) is the only Kotlin code that does network I/O: the IWLS fetching contract for Android, checked against `fixtures/iwls-fetch.json` with the same 100% line coverage. Run `cd kotlin && ./gradlew test jacocoTestReport jacocoTestCoverageVerification` and `./gradlew -p smoke run` with JDK 17. CI runs Gradle on JDK 25 with a JDK 17 toolchain and checks the source consumer with Gradle on JDK 17. JaCoCo enforces 100% handwritten line coverage, excluding the generated catalog. `fixtures/generate/gen-catalog.mjs` emits both Swift JSON and Kotlin literals, Foreman's tables among them (`ForemanData.kt`, also excluded from coverage); `npm run fixtures:check` validates the generator and checks both outputs. Kotlin-only changes run the Kotlin CI lane without npm publication. Shared fixtures and engine changes select both Swift and Kotlin as well as TypeScript. Source consumer setup and limitations are in [kotlin/README.md](kotlin/README.md).

Uses **Vitest** with `describe`/`test`.

## Code Style & Conventions

- **Strict TypeScript**: All type inference, no `any` usage
- **ESM-first**: `type: "module"` in all package.json files
- **Functional style**: Avoid classes
- **Datum handling**: MLLW is default when available; support feet/meters via conversion factor `3.2808399`
- **Date handling**: All times use UTC internally; users specify timezone offsets in Date constructors
- **100% test coverage** required for all new features and bug fixes. If it can't be tested, it shouldn't be in the code.

- **Type exports**: Export types alongside implementations (e.g. `export type { HarmonicConstituent }`)

For background on tidal harmonic prediction concepts (constituents, node corrections, compound decomposition), see the [IHO TWCWG standard](docs/TWCWG_Constituent_list.md) and the [engine README](packages/engine/README.md#architecture-internals).

## When Adding Features

- Always add corresponding tests and verify with `npm run coverage`. **100% test coverage is required** for pull requests to be merged.
- Update this CONTRIBUTING.md document with any relevant architectural notes or patterns related to the new feature.
- Ensure the `README.md` files in the relevant packages are updated with usage instructions and examples for the new feature.
- Run `npm run changeset` and select [every affected package](#release-notes), including `@slackwater/native` for Swift or Kotlin.

## React scrubber windows

`TideScrubber` and `CurrentScrubber` accept `bounded` for finite prediction windows. The shared `Scrubber` pads both ends by half the viewport and clamps selection to supplied sample times without changing the 18 px/hour scale. Its time-to-scroll and pointer mappings account for that padding; track geometry and prediction data stay unchanged. The default continuous multi-day behavior retains its loaded-edge limits. Browser tests cover finite days, partial days, 23-/25-hour spans in UTC, resizing, keyboard and touch-tap navigation, and pending host moves. A single published day belongs in the scrubber directly, not a station page's fortnight ranking inputs.

The shell reads its clock in a layout effect, so the server render and the hydrating render share one tree: without a `now` prop the kit's `now` is undefined, and nothing is drawn as past or as now. Before that effect the strip sits at `selected`, else `now`, else the data's middle with no reading, and draws only `StripKit.view`, the stretch either side of that moment, in an SVG whose `viewBox` keeps the whole strip's coordinates. A track's `draw` limits its samples with `samplesIn` and its marks with `shows`, and thins labels and gradient stops across the whole strip first, so a stretch draws what the whole strip draws there. The opening, `onSelect`, `onView` and `moveTo` wait for the whole strip. The clock read and the tide scale's refit around it happen once, so an `<Activity>` shown again keeps both. At a bounded strip's own ends the stretch keeps `EDGE_MS` of room for the labels that overhang them. `test/components/ScrubberServer.test.tsx` renders with `renderToString` under a different clock from the hydrating one, hydrates the HTML that the `test/node-render.tsx` global setup renders under Node, and holds the size bounds. Its fixtures round their sines, since Node and the browser can differ in a sine's last bit and a host's data reaches the browser as JSON.

## Review checks

Traps this project has fallen into, for the openwaters-review skill and anyone reviewing a change:

- A fixture that pins numbers at a tight tolerance holds only numbers that are well conditioned. CI runs on Linux x64 and development on macOS arm64, whose last bits of arithmetic differ, and an ill-conditioned fit (nearly collinear columns, amplitudes far larger than the signal) turns those bits into differences past 1e-9. Such a case checks the path a fit takes, not its constants, or is replaced by a record that takes the same path with well-conditioned results.
