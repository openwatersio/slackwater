# @slackwater/react

## 2.0.1

### Patch Changes

- Current readings, station cards, the station help text and the spoken readings say "direction" instead of "set". ([#660](https://github.com/openwatersio/slackwater/pull/660))

## 2.0.0

### Major Changes

- Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum. ([#527](https://github.com/openwatersio/slackwater/pull/527))

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))
- Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains. ([#549](https://github.com/openwatersio/slackwater/pull/549))
- Use Almanac for Sun and Moon readings. These readings support January 1, 1950 through December 31, 2100 UTC. ([#575](https://github.com/openwatersio/slackwater/pull/575))
- Import `StationsMap` and `StationsMapProps` from `@slackwater/react/map`. The root entry no longer exports them, so it no longer imports `react-map-gl` or MapLibre's stylesheet up front. Station pages and `<NearbyStations>` load the map, its stylesheet and MapLibre only when they draw it, from a chunk your bundler still emits. ([#544](https://github.com/openwatersio/slackwater/pull/544))

  Breaking change: replace `import { StationsMap } from "@slackwater/react"` with `import { StationsMap } from "@slackwater/react/map"`.

- `StationCard` is the Slackwater app's station card: a station's name and region, the reading now, and a 25-hour curve with each high, low, maximum, and slack window. It loads its own predictions once it scrolls into view. With both `href` and `onSelect`, a plain click calls `onSelect` in place of following the link, and a modified or middle click opens the link. ([#406](https://github.com/openwatersio/slackwater/pull/406))

  `TideConditions` is the app's small home-screen widget: the station's name, the height with an arrow for rising or falling, and a 12-hour curve. It is 170 px tall unless `fill` is set, and takes an optional `name`, `chartDatum`, and `now` with data. Given an `id`, it loads the station first and gives the reason for one the API can't serve, such as `chs-campbell-river`. Its `showDate` prop is removed. `WaterLevelAtTime` is removed.

  `NearbyStations` shows tide and current stations together as station cards, nearest first, with their distance in nautical miles. Its `stationId` takes a `kind` for a current station. `StationSearch` follows the app's search: a "Harbor, bay, or channel" field with a clear button, All / Tides / Currents filters, and matching stations of both kinds as cards in a grid, with "No matches" and a notice when it stops at 60. Recent searches are removed. Both call back with the station's new `kind`.

  `TideStation` and `CurrentStation` end with the nearest stations and take `onStationSelect`. `StationSummary` has a `kind` of `"tide"` or `"current"`. `fetchCurrentStations`, `useCurrentStations`, and the `CurrentStationSummary` type are new, and `prefetchNearbyStations` fills both lists. `prefetchTideStation` also fills the page's Nearby lists.

  Station pages show three nearby stations using the shared search list layout, followed by a framed map. `NearbyStations` accepts `showMap` and a tide/current `filter`; a failed map download leaves the list and page usable.

- `StationsMap` is the Slackwater app's stations map. It shows tide and current stations together as live pins on OpenFreeMap's dark fiord style, north up: a tide is a gauge filled to where the water sits between its turns, teal while rising and amber while falling, and a current is an arrow toward its set, green at slack and otherwise colored by its speed. Readings, gauges, and arrows appear from zoom 9.5 and names from 10.5; below that every pin is a dot. Each 44 px cell keeps one station instead of clustering, and pins update each minute. A tap shows the station's `StationCard` in a bottom panel, and `onStationSelect` fires when that card is tapped rather than when the pin is. The map carries a "Not for navigation." notice, below the card in its unit legend, a locate button that centers on the reader at zoom 10.5, and its attribution top-right. ([#406](https://github.com/openwatersio/slackwater/pull/406))

  `clustering`, `clusterMaxZoom`, `clusterRadius`, and `popupContent` are removed. `mapStyle` defaults to fiord, and `threshold` and `now` are new. `useThemeColors` uses the `--sw-*` palette names, including `go`, `graphHigh`, and `graphLow`; the former `primary`, `secondary`, `high`, `low`, `danger`, `bg`, `bgSubtle`, `text`, `textMuted`, `border`, `mapText`, and `mapBg` fields are removed. `timelineQuery`, `extremesQuery`, `currentTimelineQuery`, and `currentEventsQuery` return the query key and function behind `useTimeline`, `useExtremes`, `useCurrentTimeline`, and `useCurrentEvents`.

  The full map puts Tides ft/m and Currents kn in the bottom legend, with no unit suffixes on pins; framed Nearby maps keep their unit suffixes. `showLegend` controls this presentation, and `onPinSelect` opens an embedded pin directly. Current pins use the same predicted Slack timestamps as station cards. Install the optional peers `maplibre-gl` and `react-map-gl` when using the map or station pages.

- `TideStation` is the Slackwater app's tide detail screen: a `TideScrubber` timeline with the reading for the selected moment, a schedule card with the week's highs and lows, where the predictions come from, and the station's details. Heights are above the station's chart datum, and a station whose `datums` don't include it names no datum and marks nothing at 0. `CurrentStation` shares the layout, with the week's slacks and maxima in its schedule. ([#406](https://github.com/openwatersio/slackwater/pull/406))

  The components are dark only. Their colors are the `--sw-*` variables in `styles.css`, which replace the `--slackwater-*` palette, and they need Tailwind CSS v4 with `@source` pointing at the package. Tailwind v4 is an optional peer dependency.

  `TideScrubber` is new; its `chartDatum={false}` leaves 0 unmarked for heights that aren't above a chart datum. `TideGraph`, `TideGraphChart`, `NightBands`, `YAxisOverlay`, `TideTable`, `TideSettings`, `TideStationHeader`, and `TideCycleGraph` are removed, along with the `useTideChunks`, `useTideScales`, `useContainerSize`, `useHashTab`, and `useDarkMode` hooks, `withAlpha`, and `getDefaultRange`. `TideStation` takes `id`, `className`, `onStationSelect` and `showMap`. A station page given a new `id` starts over on that station's week. `useThemeColors` returns the map's colors from the `--sw-*` variables as `rgb()` or `rgba()`, whatever color syntax an override uses. `useTimeline` and `useExtremes` take query options. `prefetchTideStation` fills the queries the new `TideStation` reads, and its `datum` option is removed.

  As in the app, there is one datum everywhere: `SlackwaterProvider`'s `datum` prop and setting are removed, a `datum` that `TideSettings` saved in the browser is ignored and dropped, and `useTimeline`, `useExtremes`, `timelineQuery`, and `extremesQuery` take no `datum`. Cards, map pins, widgets, and pages all ask for the API's default, the station's chart datum, and share their queries. The `fetch*` client functions still pass a `datum` through. `ExtremesResponse` and `TimelineResponse` have no `datum` for a station whose `datums` don't include its chart datum.

  `StationSummary` carries the listings' `predictions` and `unavailable`. `TideStation`, like `CurrentStation`, gives the reason for a station whose predictions the API can't serve instead of loading them, and `fetchStation` takes the bare ID of a curated record such as `chs-campbell-river`. The station client functions encode the ID and throw "Invalid station ID" for one that isn't `source/id` or a single bare segment. `fetchStationExtremes` and `fetchStationTimeline` take only `source/id`, as the API serves tide predictions. Upgrade `@slackwater/api` to 2.0 before the React components for listing credits, tide availability flags and bare CHS identity lookups.

  The tide lead includes fast rise/fall rates, and the next-event pill always moves forward through water and sun events. High and low axis times reuse their event colors, including on station cards. The return to Now uses a chevron.

- Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`. ([#339](https://github.com/openwatersio/slackwater/pull/339))

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and uses the `--sw-*` palette in place of `--neaps-*`.

### Minor Changes

- Center a single day or shorter prediction window with `bounded` on `TideScrubber` and `CurrentScrubber`. Every supplied sample can reach the fixed reading line, including on wide screens. Scrolling, taps, event pills, keyboard moves, and Return to now stay inside the available data without extending the curve. Existing multi-day callers keep their current behavior. ([#506](https://github.com/openwatersio/slackwater/pull/506))
- Choose compass points or three-digit degrees for current directions with the provider’s `setFormat` preference. Compass is the default; saved reader choices override the provider’s initial value. Cards, scrubber readings and schedule bearings share the preference, without a T suffix. Spoken compass readings use full direction names. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  `SetFormat` is exported, and standalone `CurrentScrubber` takes a `setFormat` prop. The exported `useSetFormat` hook resolves a component override, the provider preference, then the compass default. Existing `SlackwaterConfig` objects without the optional field remain valid.

- Tide widgets accept `caption={false}` for apps that show the station's source credit elsewhere, without leaving a hidden caption as the widget's accessible name. ([#562](https://github.com/openwatersio/slackwater/pull/562))
- `TideScrubber` takes `liveReach`, how long after a gauge's newest reading the strip goes on reading it. A source whose readings arrive later than the default, `LIVE_FRESH_MS`, passes a longer time, so the lead still reads the gauge at now. ([#618](https://github.com/openwatersio/slackwater/pull/618))
- Move the selected map station’s source credit into the map attribution control instead of showing a caption beneath its popup. ([#507](https://github.com/openwatersio/slackwater/pull/507))

  Consolidate station-page credits with nearby sources in one collapsed Data sources disclosure, and fold map attribution after five seconds.

  StationCredits uses a collapsed Data sources disclosure for search, nearby lists, and direct consumers. NearbyStations accepts an optional attribution to combine an originating station’s credit with the nearby credits, including while nearby data is loading or unavailable.

- Add `CurrentStation` and `CurrentScrubber` for tidal current stations: a timeline that scrolls under a fixed reading line, after the Slackwater app. It shows the speed, set, and state at the selected moment, blue windows below a full-speed threshold and short green strokes at predicted slack times, a curve colored by speed, the speed and set at each maximum, sunrise and sunset, and pills that name the next event and return to now. New client functions and hooks fetch current stations, events, and timelines from the API. ([#404](https://github.com/openwatersio/slackwater/pull/404))

  Slack readings use predicted event timestamps, independently of the comfort threshold. Window edges follow sampled full speed. Overlapping windows merge and retain exact Slack times in green. Maximum flood and ebb times have a separate gray row. The pill walks forward through window opening, Slack, closing, maxima and sun events; the return to Now uses a chevron.

- Use local or precomputed tide and current predictions through the provider's `dataSource` prop. Hooks, maps, and server prefetch share the source and isolate cached results by dataset and access policy. HTTP consumers can keep using `baseUrl`; applications that seed query caches manually must pass the source's `cacheKey` to the query-key builders. Server rendering with different internal and public API URLs needs adapters with an explicit shared cache identity. ([#501](https://github.com/openwatersio/slackwater/pull/501))

  `useSlackwaterConfig()` exposes the active `dataSource`; `baseUrl` is optional when a source is injected. Code that constructs `SlackwaterConfig` values must supply a source, and code reading `baseUrl` must account for its absence.

  Changing source identity, including changing `baseUrl`, remounts provider children to clear old selections and prediction placeholders. Older hydrated or persisted caches use unscoped keys and refetch; deploy matching server and client versions for server rendering. `SlackwaterProviderProps` is a union type, so custom props should compose it with a type intersection rather than an interface extension.

- Show each station's credit wherever its predictions appear. `<NearbyStations>` and `<StationSearch>` print the distinct credits of the stations they show once under the cards, `<TideConditions>` prints its station's credit under the widget (pass `attribution` with the data props), and `<StationsMap>` includes the selected station and other visible stations in its attribution control. `<StationCredits>` does the same for cards you lay out yourself. `StationSummary` carries `attribution` and `license`, with the new `StationLicense` type. ([#406](https://github.com/openwatersio/slackwater/pull/406))
- `<TideStation>` and `<CurrentStation>` take `showMap={false}` to list the nearest stations without the map below them, for apps that draw their own map. MapLibre is then never loaded. ([#544](https://github.com/openwatersio/slackwater/pull/544))
- `TideStation` and `CurrentStation` show the Slackwater app's summary tiles between the timeline and the schedule, following the selected moment. A tide station's **Range** tile gives the height from the turn behind to the turn ahead, "low to high" or "high to low", and says "beyond normal here" or "the fortnight's biggest" when the swing stands out against the fifteen days either side. A current station's **Next max** tile gives the next maximum's speed and time, "Flood at 10:42 PM", with "Strong" or "Hardest" for a maximum that stands out against its own direction's. Both pages add a **Moon** tile with the phase, its glyph, and the tide it drives: spring or neap, perigean or apogean, or how much is lit. Both pages fetch the fifteen days either side of the day they opened for ranking; tide pages also fetch the complete outlook week. `prefetchTideStation` fills both. ([#406](https://github.com/openwatersio/slackwater/pull/406))

  The water tile spans the width above paired Moon and Sun tiles; all three share a row in wide panes. Sun names the next rise/set and daylight duration. Range shows seven daily swing bars and fetches a complete week when the outlook shifts.

- `<TideScrubber>` and `<CurrentScrubber>` take `selected`, the moment the strip opens on. A server render shows that moment's reading and pills, so a page for a shared moment prerenders its own reading, and in the browser the strip opens there without gliding in from now. `onSelect` hears the moment once. `moveTo` still moves the strip later. ([#545](https://github.com/openwatersio/slackwater/pull/545))
- Without `now`, a server render of `<TideScrubber>` or `<CurrentScrubber>` no longer shows the build machine's time as now. It draws no now dot, no dimmed past, no Today or Tomorrow, and no Now pill, and the browser adds them once it reads the reader's clock, so the page hydrates without a mismatch when the server and browser share a `locale`. With neither `now` nor `selected`, the server render draws the middle of the supplied data with no reading, and the browser opens on now as before. ([#545](https://github.com/openwatersio/slackwater/pull/545))
- A server render of `<TideScrubber>` or `<CurrentScrubber>` draws only the stretch around its moment that a strip 720 pixels wide shows, and the browser draws the rest as it loads. A week of Seattle tides now prerenders in under 50 KB of HTML instead of 290 KB. ([#545](https://github.com/openwatersio/slackwater/pull/545))
- `<SummaryTiles>` and `<RangeOutlook>` are exported for pages that draw their own strip, with `rangeTile`, `nextMaxTile`, `fortnightWindow`, `outlookWindow`, `useOutlookWeek` and `swingHeights` to fill them from predictions the page already has. `<RangeOutlook>` takes its highs and lows as a prop and loads nothing itself. Without a `time`, the tiles server-render with no reading, at the size they keep once the browser passes the moment. ([#553](https://github.com/openwatersio/slackwater/pull/553))
- `TideScrubber` takes `live`, gauge readings in the timeline's units and datum. They draw as a white line behind now, in front of the prediction while the reader is on them, and the lead, the riding dot and the scale read them ahead of the prediction. The dot is blue on live readings and white on the prediction. Without `live` the strip is unchanged. ([#606](https://github.com/openwatersio/slackwater/pull/606))

  A tide or current strip whose host moves `now` forward keeps a reader who is resting at now on it, as a strip with its own clock already does on a return to the page.

### Patch Changes

- Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood and ebb extrema use signed major-axis speed. A slack event requires the full current vector to reach zero. ([#502](https://github.com/openwatersio/slackwater/pull/502))
- Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm. ([#383](https://github.com/openwatersio/slackwater/pull/383))
- Station strips, tiles and schedules render faster, on the server and in the browser. ([#563](https://github.com/openwatersio/slackwater/pull/563))
- Read falling water correctly when the next low tide is outside the supplied predictions. Tide scrubbers, station cards, and widgets use the sampled trend when no following high or low is available. ([#506](https://github.com/openwatersio/slackwater/pull/506))
- Scrubber-only apps can leave the unused nearby map and its stylesheet out of their bundles. ([#548](https://github.com/openwatersio/slackwater/pull/548))
- `StationsMap` lists only the stations in view when the map crosses the dateline, instead of every station in that latitude band around the world. These views send one `bbox` whose west longitude is greater than its east longitude. `@slackwater/api` lists both sides of such a box from 1.0.0-beta.4; an older self-hosted API, or an injected data source that assumes west ≤ east, returns no stations for it, so update those before this client. ([#595](https://github.com/openwatersio/slackwater/pull/595))
- When stations share a pin's cell on `StationsMap`, a harmonic station still wins over a subordinate, and between two of the same type the one with the larger tide range now wins, read from the listing's `astronomical_bounds`. Current stations and tide stations listed without bounds come after those with a range, then by station ID as before. Within each label layer (names, gauge readings, and other readings), labels that would overlap give way in the same order. An older `@slackwater/api` or an injected data source that leaves the field out keeps the order by ID. ([#605](https://github.com/openwatersio/slackwater/pull/605))
- Install the React package without map dependencies when using components that do not display a map. ([#574](https://github.com/openwatersio/slackwater/pull/574))
- While `<TideStation>`'s week of daily ranges loads, screen readers hear nothing from it, instead of seven days read as unavailable. If the week fails to load, its days are read as unavailable. ([#563](https://github.com/openwatersio/slackwater/pull/563))
- Show full predicted current speed and Set on cards and scrubber readings, including screen-reader text. Set follows the rotating current where two-component predictions are available, with published flood/ebb bearings as the fallback. The graph and extrema follow signed flood/ebb speed. Slack windows use full speed. A component zero alone does not imply slack. Map pins keep their major-axis readings and published flood/ebb bearings. ([#508](https://github.com/openwatersio/slackwater/pull/508))
- `<NearbyStations>` on a current station opened by a former ID, such as `chs-active-pass`, no longer lists that station among its neighbours. ([#638](https://github.com/openwatersio/slackwater/pull/638))
- Current readings drop the word "axis", as the Slackwater app does. The next-event pill says Slack and Slack window instead of Axis slack and Axis window, and the schedule's pill says Slack. Speeds read `1.2 kn` instead of `1.2 kn axis` in the schedule, the Next max tile and map pins, the map legend says Currents kn, and station details say Mean flow. Screen readers hear "Slack current", "Maximum flood current" and plain knots on card graphs. ([#545](https://github.com/openwatersio/slackwater/pull/545))
- The next-event pill keeps a space between its label and countdown when it has no symbol, so it reads "Max flood 2h 14m" instead of "Max flood2h 14m". ([#545](https://github.com/openwatersio/slackwater/pull/545))
- Readings, rates, slack windows and rankings now come from `@slackwater/engine`, which the package depends on. Nothing visible changes. ([#513](https://github.com/openwatersio/slackwater/pull/513))
- A scrubber hidden by `<Activity>` after its opening glide lands but before the strip comes to rest plays the opening again when shown, instead of never coming to rest. ([#534](https://github.com/openwatersio/slackwater/pull/534))
- While a scrubber glides open, `onSelect` reports where the strip lands, now or the nearest moment it can show, rather than the hours it passes. ([#530](https://github.com/openwatersio/slackwater/pull/530))
- A scrubber whose opening glide is interrupted by StrictMode or a hidden `<Activity>` plays it again instead of staying stuck before now. ([#530](https://github.com/openwatersio/slackwater/pull/530))
- `<TideScrubber>` and `<CurrentScrubber>` call `onSelect` once for each new moment, so the opening glide reports where it lands once instead of on every frame. A new `onSelect` is called once with the current moment. ([#538](https://github.com/openwatersio/slackwater/pull/538))
- Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError. ([#598](https://github.com/openwatersio/slackwater/pull/598))
- A station page opened in the two hours after the station's midnight no longer moves its Range Outlook back a week by itself and fetches predictions it doesn't show. ([#530](https://github.com/openwatersio/slackwater/pull/530))
- Resolve superseded tide-station IDs to accepted replacement models while preserving commercial-use permission. Saved IDs whose replacement would remove commercial-use permission are refused. Direct lookups of noncommercial records remain available; replacements carry their own license and attribution terms. ([#508](https://github.com/openwatersio/slackwater/pull/508))

  Nearby lists and map focus use the resolved station's canonical ID.

- Match tide chart dots to their lines: white for live readings and blue for predictions. ([#631](https://github.com/openwatersio/slackwater/pull/631))
- The Range and Next max tiles read "—" where there is no turn on each side of the moment, or no maximum after it, instead of disappearing. This includes `<TideStation>` and `<CurrentStation>` at the ends of their window. ([#563](https://github.com/openwatersio/slackwater/pull/563))
- Use the explicit locale for German, French and Spanish tide scrubber labels, screen reader announcements, range outlooks and summary tiles. ([#651](https://github.com/openwatersio/slackwater/pull/651))
- Preserve measured current speed when the direction is unknown, without inventing slack or a comfort window. ([#569](https://github.com/openwatersio/slackwater/pull/569))
- Updated dependencies [[`0896166`](https://github.com/openwatersio/slackwater/commit/089616651d88182dccdeef82f01da0bac75dbe34), [`036a22e`](https://github.com/openwatersio/slackwater/commit/036a22e0ca04f961d0eee11e179adbb4de5aa285), [`212f15e`](https://github.com/openwatersio/slackwater/commit/212f15e2c99970c8d0dbb281e4e99583a5fdc5ae), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`7f8a8d6`](https://github.com/openwatersio/slackwater/commit/7f8a8d6b7c037f3e0b3f34296e73bf4fdebe6d4c), [`4a061eb`](https://github.com/openwatersio/slackwater/commit/4a061ebff84cf9eacebfd9a65c64a2b025a59226), [`52c9046`](https://github.com/openwatersio/slackwater/commit/52c904693498dc1d3fbb74c665270d61ecc1e669), [`c63b56a`](https://github.com/openwatersio/slackwater/commit/c63b56a9b8415dfb333de8b9b04df4641ddc707b), [`58b2d19`](https://github.com/openwatersio/slackwater/commit/58b2d19dff256b88cabf97d4fb4ca6b6e8615f0b), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce), [`d5f2c5e`](https://github.com/openwatersio/slackwater/commit/d5f2c5ea5306348923e8a027210f1ddb82453c38), [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c), [`a4631bc`](https://github.com/openwatersio/slackwater/commit/a4631bc99832eb865291e9cac292a7094e0864eb), [`7719470`](https://github.com/openwatersio/slackwater/commit/77194704cc28d98272e38c61d52e50ca41d0c799), [`6ee44d4`](https://github.com/openwatersio/slackwater/commit/6ee44d4754ad4901bb104c7a4cf2f3fbc4316cee), [`9a1c16b`](https://github.com/openwatersio/slackwater/commit/9a1c16b1e64485a70d3a8c88038804468a82f7ed), [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`5a9e0de`](https://github.com/openwatersio/slackwater/commit/5a9e0de0541cdab6fdf79f735e04320b648a3c17), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`743e02d`](https://github.com/openwatersio/slackwater/commit/743e02db52922a12d1a9be344ee1c423fc5b865d), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`b70f1c6`](https://github.com/openwatersio/slackwater/commit/b70f1c634fbed88cc6a937d812caf8bf1ebf3250), [`246cf14`](https://github.com/openwatersio/slackwater/commit/246cf14c3fadaf62a0204fe87c0f2996b85bea2c), [`db61ccb`](https://github.com/openwatersio/slackwater/commit/db61ccbee279a304c51d6e2308d5c71ed8ca60de), [`ac0f9e0`](https://github.com/openwatersio/slackwater/commit/ac0f9e07edbf132a18bc0bbff35a05d9b48ad86b), [`cc82a21`](https://github.com/openwatersio/slackwater/commit/cc82a215b254e521d009669420263ce4895c1afc), [`b1e1a29`](https://github.com/openwatersio/slackwater/commit/b1e1a2990dfb0c6e192ee804a08fd0ebac40b215), [`afab97b`](https://github.com/openwatersio/slackwater/commit/afab97bda2bdbad8736fc5779d3736afba69340d), [`080dae7`](https://github.com/openwatersio/slackwater/commit/080dae730d18310f40aa1e505025527b4b15f568), [`8faa6a8`](https://github.com/openwatersio/slackwater/commit/8faa6a88c931989f1dc49b72c9c9c2c4c9e92e65), [`f213d74`](https://github.com/openwatersio/slackwater/commit/f213d7452156267c9f79af1190fb48e6f680e6b2), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229), [`4065e13`](https://github.com/openwatersio/slackwater/commit/4065e136d98a579ae5f8ab4ad96bf9fc6070225b), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`bfe73f9`](https://github.com/openwatersio/slackwater/commit/bfe73f9d62faa93f0885581e81b224634e78687b), [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2), [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12), [`3361a3d`](https://github.com/openwatersio/slackwater/commit/3361a3de4f8ad98fe1f0b6e6d1d07eb047434e81), [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a), [`0d41099`](https://github.com/openwatersio/slackwater/commit/0d4109957462b7a2de9af313eea36eba5dab1045), [`3330bc8`](https://github.com/openwatersio/slackwater/commit/3330bc83e64f6b074ea192d2755a8dcee1ef0d4b), [`95c1fe3`](https://github.com/openwatersio/slackwater/commit/95c1fe3978549e47063a3a28e5669ef65b958100), [`c97fa13`](https://github.com/openwatersio/slackwater/commit/c97fa1326432edd788ea358a81daa2af7480cb59), [`5b40865`](https://github.com/openwatersio/slackwater/commit/5b40865277dd6a5696250c6953d1579a9820a035), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a), [`36b698c`](https://github.com/openwatersio/slackwater/commit/36b698c4652b5e16f72313e5c7f0962c3f6b131e), [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef)]:
  - @slackwater/engine@2.0.0

## 2.0.0-beta.2

### Patch Changes

- Use the explicit locale for German, French and Spanish tide scrubber labels, screen reader announcements, range outlooks and summary tiles. ([#651](https://github.com/openwatersio/slackwater/pull/651))

## 2.0.0-beta.1

### Patch Changes

- `<NearbyStations>` on a current station opened by a former ID, such as `chs-active-pass`, no longer lists that station among its neighbours. ([#638](https://github.com/openwatersio/slackwater/pull/638))

## 2.0.0-beta.0

### Major Changes

- The npm packages now share the 2.0 release cycle with Swift and Kotlin. If you use the earlier npm betas, update your direct Slackwater dependencies together, including `@slackwater/datums` if installed. ([#632](https://github.com/openwatersio/slackwater/pull/632))

### Patch Changes

- Updated dependencies
  - @slackwater/engine@2.0.0-beta.0

## 1.0.0-beta.15

### Patch Changes

- [#605](https://github.com/openwatersio/slackwater/pull/605) [`8633e6a`](https://github.com/openwatersio/slackwater/commit/8633e6a5bce1deb106edbc730ed8a6ea5ee224b1) Thanks [@gmann14](https://github.com/gmann14)! - When stations share a pin's cell on `StationsMap`, a harmonic station still wins over a subordinate, and between two of the same type the one with the larger tide range now wins, read from the listing's `astronomical_bounds`. Current stations and tide stations listed without bounds come after those with a range, then by station ID as before. Within each label layer (names, gauge readings, and other readings), labels that would overlap give way in the same order. An older `@slackwater/api` or an injected data source that leaves the field out keeps the order by ID.

- [#631](https://github.com/openwatersio/slackwater/pull/631) [`114a338`](https://github.com/openwatersio/slackwater/commit/114a3381f29d2dd126c71ca7b4733e830b43548d) Thanks [@clarkbw](https://github.com/clarkbw)! - Match tide chart dots to their lines: white for live readings and blue for predictions.
- Updated dependencies [[`52c9046`](https://github.com/openwatersio/slackwater/commit/52c904693498dc1d3fbb74c665270d61ecc1e669), [`5a9e0de`](https://github.com/openwatersio/slackwater/commit/5a9e0de0541cdab6fdf79f735e04320b648a3c17)]:
  - @slackwater/engine@1.0.0-beta.20

## 1.0.0-beta.14

### Minor Changes

- [#618](https://github.com/openwatersio/slackwater/pull/618) [`8804fd8`](https://github.com/openwatersio/slackwater/commit/8804fd8dbd467d8126afb95a692216ff956281eb) Thanks [@clarkbw](https://github.com/clarkbw)! - `TideScrubber` takes `liveReach`, how long after a gauge's newest reading the strip goes on reading it. A source whose readings arrive later than the default, `LIVE_FRESH_MS`, passes a longer time, so the lead still reads the gauge at now.

## 1.0.0-beta.13

### Minor Changes

- [#606](https://github.com/openwatersio/slackwater/pull/606) [`e81c277`](https://github.com/openwatersio/slackwater/commit/e81c27730da3e6b193dafca64b5ee432c5c5d0fd) Thanks [@clarkbw](https://github.com/clarkbw)! - `TideScrubber` takes `live`, gauge readings in the timeline's units and datum. They draw as a white line behind now, in front of the prediction while the reader is on them, and the lead, the riding dot and the scale read them ahead of the prediction. The dot is blue on live readings and white on the prediction. Without `live` the strip is unchanged.

  A tide or current strip whose host moves `now` forward keeps a reader who is resting at now on it, as a strip with its own clock already does on a return to the page.

### Patch Changes

- Updated dependencies [[`080dae7`](https://github.com/openwatersio/slackwater/commit/080dae730d18310f40aa1e505025527b4b15f568)]:
  - @slackwater/engine@1.0.0-beta.19

## 1.0.0-beta.12

### Patch Changes

- [#598](https://github.com/openwatersio/slackwater/pull/598) [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12) Thanks [@clarkbw](https://github.com/clarkbw)! - Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError.
- Updated dependencies [[`bfe73f9`](https://github.com/openwatersio/slackwater/commit/bfe73f9d62faa93f0885581e81b224634e78687b), [`b3b0bd5`](https://github.com/openwatersio/slackwater/commit/b3b0bd55963c27a18374e0898146d292563e2e12), [`3330bc8`](https://github.com/openwatersio/slackwater/commit/3330bc83e64f6b074ea192d2755a8dcee1ef0d4b), [`999eecd`](https://github.com/openwatersio/slackwater/commit/999eecd7f23d6a9f9302ba0b722f0cb76e2e29ef)]:
  - @slackwater/engine@1.0.0-beta.18

## 1.0.0-beta.11

### Patch Changes

- [#595](https://github.com/openwatersio/slackwater/pull/595) [`210ee9a`](https://github.com/openwatersio/slackwater/commit/210ee9a8d3b34bc3a6bc1af594e4c492bb4cd0c8) Thanks [@gmann14](https://github.com/gmann14)! - `StationsMap` lists only the stations in view when the map crosses the dateline, instead of every station in that latitude band around the world. These views send one `bbox` whose west longitude is greater than its east longitude. `@slackwater/api` lists both sides of such a box from 1.0.0-beta.4; an older self-hosted API, or an injected data source that assumes west ≤ east, returns no stations for it, so update those before this client.
- Updated dependencies [[`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`1ed20dd`](https://github.com/openwatersio/slackwater/commit/1ed20dd28bfaae09c29f385870ef363430631e96), [`00b1b16`](https://github.com/openwatersio/slackwater/commit/00b1b16d660a7833b49e29ec44ac1a43254f998a)]:
  - @slackwater/engine@1.0.0-beta.17

## 1.0.0-beta.10

### Major Changes

- [#575](https://github.com/openwatersio/slackwater/pull/575) [`9c251dc`](https://github.com/openwatersio/slackwater/commit/9c251dcc177c918356da0093b2951a206b020692) Thanks [@clarkbw](https://github.com/clarkbw)! - Use Almanac for Sun and Moon readings. These readings support January 1, 1950 through December 31, 2100 UTC.

### Patch Changes

- [#574](https://github.com/openwatersio/slackwater/pull/574) [`c09a889`](https://github.com/openwatersio/slackwater/commit/c09a8898cf4beae7deed63c65a5f2d45bc189971) Thanks [@clarkbw](https://github.com/clarkbw)! - Install the React package without map dependencies when using components that do not display a map.

- [#569](https://github.com/openwatersio/slackwater/pull/569) [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a) Thanks [@clarkbw](https://github.com/clarkbw)! - Preserve measured current speed when the direction is unknown, without inventing slack or a comfort window.
- Updated dependencies [[`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`e0a65bf`](https://github.com/openwatersio/slackwater/commit/e0a65bf8ac0ad05b03c62c30cc01372772f5e47d), [`07b0eed`](https://github.com/openwatersio/slackwater/commit/07b0eed902565b63deb1707b66ad6e6350102a5a)]:
  - @slackwater/engine@1.0.0-beta.15

## 1.0.0-beta.9

### Major Changes

- [#549](https://github.com/openwatersio/slackwater/pull/549) [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229) Thanks [@clarkbw](https://github.com/clarkbw)! - Measure current windows against full speed and report slack only when the full current reaches zero. Rotary stations no longer report every flood/ebb-axis crossing as slack. `currentWindows` returns each window and the slack moments it contains.

### Minor Changes

- [#562](https://github.com/openwatersio/slackwater/pull/562) [`7079ebd`](https://github.com/openwatersio/slackwater/commit/7079ebd2eba1cb18106e835a74367341f2696896) Thanks [@tstotzer](https://github.com/tstotzer)! - Tide widgets accept `caption={false}` for apps that show the station's source credit elsewhere, without leaving a hidden caption as the widget's accessible name.

- [#553](https://github.com/openwatersio/slackwater/pull/553) [`073b41d`](https://github.com/openwatersio/slackwater/commit/073b41dc176be31ac006dacd8d09e651f728e309) Thanks [@clarkbw](https://github.com/clarkbw)! - `<SummaryTiles>` and `<RangeOutlook>` are exported for pages that draw their own strip, with `rangeTile`, `nextMaxTile`, `fortnightWindow`, `outlookWindow`, `useOutlookWeek` and `swingHeights` to fill them from predictions the page already has. `<RangeOutlook>` takes its highs and lows as a prop and loads nothing itself. Without a `time`, the tiles server-render with no reading, at the size they keep once the browser passes the moment.

### Patch Changes

- [#563](https://github.com/openwatersio/slackwater/pull/563) [`735a1bf`](https://github.com/openwatersio/slackwater/commit/735a1bfe0d96073734c83d7de90ae93b9c45c734) Thanks [@clarkbw](https://github.com/clarkbw)! - Station strips, tiles and schedules render faster, on the server and in the browser.

- [#548](https://github.com/openwatersio/slackwater/pull/548) [`475aa98`](https://github.com/openwatersio/slackwater/commit/475aa98108c519039ac888942409dfff66dda85a) Thanks [@tstotzer](https://github.com/tstotzer)! - Scrubber-only apps can leave the unused nearby map and its stylesheet out of their bundles.

- [#563](https://github.com/openwatersio/slackwater/pull/563) [`735a1bf`](https://github.com/openwatersio/slackwater/commit/735a1bfe0d96073734c83d7de90ae93b9c45c734) Thanks [@clarkbw](https://github.com/clarkbw)! - While `<TideStation>`'s week of daily ranges loads, screen readers hear nothing from it, instead of seven days read as unavailable. If the week fails to load, its days are read as unavailable.

- [#563](https://github.com/openwatersio/slackwater/pull/563) [`735a1bf`](https://github.com/openwatersio/slackwater/commit/735a1bfe0d96073734c83d7de90ae93b9c45c734) Thanks [@clarkbw](https://github.com/clarkbw)! - The Range and Next max tiles read "—" where there is no turn on each side of the moment, or no maximum after it, instead of disappearing. This includes `<TideStation>` and `<CurrentStation>` at the ends of their window.
- Updated dependencies [[`835c3a4`](https://github.com/openwatersio/slackwater/commit/835c3a4f17bf03156b41026c4e6e2b7f177af96a), [`f213d74`](https://github.com/openwatersio/slackwater/commit/f213d7452156267c9f79af1190fb48e6f680e6b2), [`ec76a43`](https://github.com/openwatersio/slackwater/commit/ec76a430ee6772901192170df2a3c01c0afcc229), [`4065e13`](https://github.com/openwatersio/slackwater/commit/4065e136d98a579ae5f8ab4ad96bf9fc6070225b)]:
  - @slackwater/engine@1.0.0-beta.14

## 1.0.0-beta.8

### Minor Changes

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`5e3c50f`](https://github.com/openwatersio/slackwater/commit/5e3c50f02d19b17cf4bb74bf4e3991dbfac6c950) Thanks [@clarkbw](https://github.com/clarkbw)! - `<TideScrubber>` and `<CurrentScrubber>` take `selected`, the moment the strip opens on. A server render shows that moment's reading and pills, so a page for a shared moment prerenders its own reading, and in the browser the strip opens there without gliding in from now. `onSelect` hears the moment once. `moveTo` still moves the strip later.

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`5e3c50f`](https://github.com/openwatersio/slackwater/commit/5e3c50f02d19b17cf4bb74bf4e3991dbfac6c950) Thanks [@clarkbw](https://github.com/clarkbw)! - Without `now`, a server render of `<TideScrubber>` or `<CurrentScrubber>` no longer shows the build machine's time as now. It draws no now dot, no dimmed past, no Today or Tomorrow, and no Now pill, and the browser adds them once it reads the reader's clock, so the page hydrates without a mismatch when the server and browser share a `locale`. With neither `now` nor `selected`, the server render draws the middle of the supplied data with no reading, and the browser opens on now as before.

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`5e3c50f`](https://github.com/openwatersio/slackwater/commit/5e3c50f02d19b17cf4bb74bf4e3991dbfac6c950) Thanks [@clarkbw](https://github.com/clarkbw)! - A server render of `<TideScrubber>` or `<CurrentScrubber>` draws only the stretch around its moment that a strip 720 pixels wide shows, and the browser draws the rest as it loads. A week of Seattle tides now prerenders in under 50 KB of HTML instead of 290 KB.

### Patch Changes

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`9524b92`](https://github.com/openwatersio/slackwater/commit/9524b926b0d0ddd8e0128c405ebba4a501570fb0) Thanks [@clarkbw](https://github.com/clarkbw)! - Current readings drop the word "axis", as the Slackwater app does. The next-event pill says Slack and Slack window instead of Axis slack and Axis window, and the schedule's pill says Slack. Speeds read `1.2 kn` instead of `1.2 kn axis` in the schedule, the Next max tile and map pins, the map legend says Currents kn, and station details say Mean flow. Screen readers hear "Slack current", "Maximum flood current" and plain knots on card graphs.

- [#545](https://github.com/openwatersio/slackwater/pull/545) [`9524b92`](https://github.com/openwatersio/slackwater/commit/9524b926b0d0ddd8e0128c405ebba4a501570fb0) Thanks [@clarkbw](https://github.com/clarkbw)! - The next-event pill keeps a space between its label and countdown when it has no symbol, so it reads "Max flood 2h 14m" instead of "Max flood2h 14m".

## 1.0.0-beta.7

### Major Changes

- [#544](https://github.com/openwatersio/slackwater/pull/544) [`44e1fbc`](https://github.com/openwatersio/slackwater/commit/44e1fbc96c88d7cdf03cc1c5c4d7626d4b80c87d) Thanks [@clarkbw](https://github.com/clarkbw)! - Import `StationsMap` and `StationsMapProps` from `@slackwater/react/map`. The root entry no longer exports them, so it no longer imports `react-map-gl` or MapLibre's stylesheet up front. Station pages and `<NearbyStations>` load the map, its stylesheet and MapLibre only when they draw it, from a chunk your bundler still emits.

  Breaking change: replace `import { StationsMap } from "@slackwater/react"` with `import { StationsMap } from "@slackwater/react/map"`.

### Minor Changes

- [#544](https://github.com/openwatersio/slackwater/pull/544) [`44e1fbc`](https://github.com/openwatersio/slackwater/commit/44e1fbc96c88d7cdf03cc1c5c4d7626d4b80c87d) Thanks [@clarkbw](https://github.com/clarkbw)! - `<TideStation>` and `<CurrentStation>` take `showMap={false}` to list the nearest stations without the map below them, for apps that draw their own map. MapLibre is then never loaded.

### Patch Changes

- Updated dependencies [[`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e), [`e8295c7`](https://github.com/openwatersio/slackwater/commit/e8295c7ce1dc72922764340b1640dad547d8cc0e)]:
  - @slackwater/engine@1.0.0-beta.13

## 1.0.0-beta.6

### Patch Changes

- [#534](https://github.com/openwatersio/slackwater/pull/534) [`13b063b`](https://github.com/openwatersio/slackwater/commit/13b063b46339f25974ec6b805af2222fee6f0650) Thanks [@clarkbw](https://github.com/clarkbw)! - A scrubber hidden by `<Activity>` after its opening glide lands but before the strip comes to rest plays the opening again when shown, instead of never coming to rest.

- [#538](https://github.com/openwatersio/slackwater/pull/538) [`d3f80ab`](https://github.com/openwatersio/slackwater/commit/d3f80ab1c45eaa9e4a08902dc0b5c304e8b5f2e2) Thanks [@clarkbw](https://github.com/clarkbw)! - `<TideScrubber>` and `<CurrentScrubber>` call `onSelect` once for each new moment, so the opening glide reports where it lands once instead of on every frame. A new `onSelect` is called once with the current moment.
- Updated dependencies [[`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6), [`c63b56a`](https://github.com/openwatersio/slackwater/commit/c63b56a9b8415dfb333de8b9b04df4641ddc707b), [`58b2d19`](https://github.com/openwatersio/slackwater/commit/58b2d19dff256b88cabf97d4fb4ca6b6e8615f0b), [`461f7ba`](https://github.com/openwatersio/slackwater/commit/461f7baad0e7bda045b68262080c8ad4f57d89a6)]:
  - @slackwater/engine@1.0.0-beta.12

## 1.0.0-beta.5

### Major Changes

- [`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce) Thanks [@clarkbw](https://github.com/clarkbw)! - Distinguish minimum flood and ebb currents from maximum flow when the current weakens without reversing. Keep these lulls on the chart and in the schedule, and skip them when showing the next maximum.

  Breaking change for every consumer of current events: event kinds include `minFlood` and `minEbb`, and current reading states include `Minimum flood` and `Minimum ebb`. The HTTP API, the CLI JSON output, the engine, and the Swift and Kotlin packages all return the new kinds unconditionally; update exhaustive event and state handling. Swift and Kotlin `maxima()` return only true maxima; use `events()` to retain minimum curve knots. Deploy the API before the React client so lulls are not shown as maxima.

### Patch Changes

- [#530](https://github.com/openwatersio/slackwater/pull/530) [`24026d9`](https://github.com/openwatersio/slackwater/commit/24026d9c76c6833be4793a629495d9f39b6b3a85) Thanks [@clarkbw](https://github.com/clarkbw)! - While a scrubber glides open, `onSelect` reports where the strip lands, now or the nearest moment it can show, rather than the hours it passes.

- [#530](https://github.com/openwatersio/slackwater/pull/530) [`24026d9`](https://github.com/openwatersio/slackwater/commit/24026d9c76c6833be4793a629495d9f39b6b3a85) Thanks [@clarkbw](https://github.com/clarkbw)! - A scrubber whose opening glide is interrupted by StrictMode or a hidden `<Activity>` plays it again instead of staying stuck before now.

- [#530](https://github.com/openwatersio/slackwater/pull/530) [`24026d9`](https://github.com/openwatersio/slackwater/commit/24026d9c76c6833be4793a629495d9f39b6b3a85) Thanks [@clarkbw](https://github.com/clarkbw)! - A station page opened in the two hours after the station's midnight no longer moves its Range Outlook back a week by itself and fetches predictions it doesn't show.
- Updated dependencies [[`ebc6e6a`](https://github.com/openwatersio/slackwater/commit/ebc6e6a74fadf8d024680e28485a0acaadbc49ce), [`743e02d`](https://github.com/openwatersio/slackwater/commit/743e02db52922a12d1a9be344ee1c423fc5b865d)]:
  - @slackwater/engine@1.0.0-beta.11

## 1.0.0-beta.4

### Minor Changes

- [#506](https://github.com/openwatersio/slackwater/pull/506) [`95ad741`](https://github.com/openwatersio/slackwater/commit/95ad741e66c7e97f8d6884b3986256ab2f18844d) Thanks [@clarkbw](https://github.com/clarkbw)! - Center a single day or shorter prediction window with `bounded` on `TideScrubber` and `CurrentScrubber`. Every supplied sample can reach the fixed reading line, including on wide screens. Scrolling, taps, event pills, keyboard moves, and Return to now stay inside the available data without extending the curve. Existing multi-day callers keep their current behavior.

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`277bacc`](https://github.com/openwatersio/slackwater/commit/277bacc84308e4db93741adf55008f1bd8d6538e) Thanks [@clarkbw](https://github.com/clarkbw)! - Choose compass points or three-digit degrees for current directions with the provider’s `setFormat` preference. Compass is the default; saved reader choices override the provider’s initial value. Cards, scrubber readings and schedule bearings share the preference, without a T suffix. Spoken compass readings use full direction names.

  `SetFormat` is exported, and standalone `CurrentScrubber` takes a `setFormat` prop. The exported `useSetFormat` hook resolves a component override, the provider preference, then the compass default. Existing `SlackwaterConfig` objects without the optional field remain valid.

- [#507](https://github.com/openwatersio/slackwater/pull/507) [`18bfd60`](https://github.com/openwatersio/slackwater/commit/18bfd60ad9241d11d06920c3e1ea0d56b7684005) Thanks [@clarkbw](https://github.com/clarkbw)! - Move the selected map station’s source credit into the map attribution control instead of showing a caption beneath its popup.

  Consolidate station-page credits with nearby sources in one collapsed Data sources disclosure, and fold map attribution after five seconds.

  StationCredits uses a collapsed Data sources disclosure for search, nearby lists, and direct consumers. NearbyStations accepts an optional attribution to combine an originating station’s credit with the nearby credits, including while nearby data is loading or unavailable.

### Patch Changes

- [#506](https://github.com/openwatersio/slackwater/pull/506) [`95ad741`](https://github.com/openwatersio/slackwater/commit/95ad741e66c7e97f8d6884b3986256ab2f18844d) Thanks [@clarkbw](https://github.com/clarkbw)! - Read falling water correctly when the next low tide is outside the supplied predictions. Tide scrubbers, station cards, and widgets use the sampled trend when no following high or low is available.

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Show full predicted current speed and Set on cards and scrubber readings, including screen-reader text. Set follows the rotating current where two-component predictions are available, with published flood/ebb bearings as the fallback. Keep the signed flood/ebb graph, events and windows separate from the full-speed reading; component zeros do not imply stopped water or rotary-current speed minima. Map pins keep their major-axis readings and published flood/ebb bearings.

- [#513](https://github.com/openwatersio/slackwater/pull/513) [`cb3f604`](https://github.com/openwatersio/slackwater/commit/cb3f60489fd2faa16597d29c5995ce8245e75c0d) Thanks [@clarkbw](https://github.com/clarkbw)! - Readings, rates, slack windows and rankings now come from `@slackwater/engine`, which the package depends on. Nothing visible changes.

- [#508](https://github.com/openwatersio/slackwater/pull/508) [`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474) Thanks [@clarkbw](https://github.com/clarkbw)! - Resolve superseded tide-station IDs to accepted replacement models while preserving commercial-use permission. Saved IDs whose replacement would remove commercial-use permission are refused. Direct lookups of noncommercial records remain available; replacements carry their own license and attribution terms.

  Nearby lists and map focus use the resolved station's canonical ID.

- Updated dependencies [[`53201e7`](https://github.com/openwatersio/slackwater/commit/53201e73146c558a4b2a1d028bb190bd1e3b2474), [`aca73fb`](https://github.com/openwatersio/slackwater/commit/aca73fbb15d1bd43f6234019963a550879685e1c)]:
  - @slackwater/engine@1.0.0-beta.10

## 1.0.0-beta.3

### Major Changes

- [#406](https://github.com/openwatersio/slackwater/pull/406) [`6726d38`](https://github.com/openwatersio/slackwater/commit/6726d38b6401f20b1b353703b016617d59fa9560) Thanks [@bkeepers](https://github.com/bkeepers)! - `StationCard` is the Slackwater app's station card: a station's name and region, the reading now, and a 25-hour curve with each high, low, maximum, and slack window. It loads its own predictions once it scrolls into view. With both `href` and `onSelect`, a plain click calls `onSelect` in place of following the link, and a modified or middle click opens the link.

  `TideConditions` is the app's small home-screen widget: the station's name, the height with an arrow for rising or falling, and a 12-hour curve. It is 170 px tall unless `fill` is set, and takes an optional `name`, `chartDatum`, and `now` with data. Given an `id`, it loads the station first and gives the reason for one the API can't serve, such as `chs-campbell-river`. Its `showDate` prop is removed. `WaterLevelAtTime` is removed.

  `NearbyStations` shows tide and current stations together as station cards, nearest first, with their distance in nautical miles. Its `stationId` takes a `kind` for a current station. `StationSearch` follows the app's search: a "Harbor, bay, or channel" field with a clear button, All / Tides / Currents filters, and matching stations of both kinds as cards in a grid, with "No matches" and a notice when it stops at 60. Recent searches are removed. Both call back with the station's new `kind`.

  `TideStation` and `CurrentStation` end with the nearest stations and take `onStationSelect`. `StationSummary` has a `kind` of `"tide"` or `"current"`. `fetchCurrentStations`, `useCurrentStations`, and the `CurrentStationSummary` type are new, and `prefetchNearbyStations` fills both lists. `prefetchTideStation` also fills the page's Nearby lists.

  Station pages show three nearby stations using the shared search list layout, followed by a framed map. `NearbyStations` accepts `showMap` and a tide/current `filter`; a failed map download leaves the list and page usable.

- [#406](https://github.com/openwatersio/slackwater/pull/406) [`3a06d0d`](https://github.com/openwatersio/slackwater/commit/3a06d0d847c4c66dc40be85e7b4950d377bf4f08) Thanks [@bkeepers](https://github.com/bkeepers)! - `StationsMap` is the Slackwater app's stations map. It shows tide and current stations together as live pins on OpenFreeMap's dark fiord style, north up: a tide is a gauge filled to where the water sits between its turns, teal while rising and amber while falling, and a current is an arrow toward its set, green at slack and otherwise colored by its speed. Readings, gauges, and arrows appear from zoom 9.5 and names from 10.5; below that every pin is a dot. Each 44 px cell keeps one station instead of clustering, and pins update each minute. A tap shows the station's `StationCard` in a bottom panel, and `onStationSelect` fires when that card is tapped rather than when the pin is. The map carries a "Not for navigation." notice, below the card in its unit legend, a locate button that centers on the reader at zoom 10.5, and its attribution top-right.

  `clustering`, `clusterMaxZoom`, `clusterRadius`, and `popupContent` are removed. `mapStyle` defaults to fiord, and `threshold` and `now` are new. `useThemeColors` uses the `--sw-*` palette names, including `go`, `graphHigh`, and `graphLow`; the former `primary`, `secondary`, `high`, `low`, `danger`, `bg`, `bgSubtle`, `text`, `textMuted`, `border`, `mapText`, and `mapBg` fields are removed. `timelineQuery`, `extremesQuery`, `currentTimelineQuery`, and `currentEventsQuery` return the query key and function behind `useTimeline`, `useExtremes`, `useCurrentTimeline`, and `useCurrentEvents`.

  The full map puts Tides ft/m and Currents kn in the bottom legend, with no unit suffixes on pins; framed Nearby maps keep their unit suffixes. `showLegend` controls this presentation, and `onPinSelect` opens an embedded pin directly. Current pins use the same predicted Slack timestamps as station cards. The map packages are required peer dependencies because station detail pages include a map.

- [#406](https://github.com/openwatersio/slackwater/pull/406) [`5b766f4`](https://github.com/openwatersio/slackwater/commit/5b766f4346c549b47dd602bd17110823ee82866c) Thanks [@bkeepers](https://github.com/bkeepers)! - `TideStation` is the Slackwater app's tide detail screen: a `TideScrubber` timeline with the reading for the selected moment, a schedule card with the week's highs and lows, where the predictions come from, and the station's details. Heights are above the station's chart datum, and a station whose `datums` don't include it names no datum and marks nothing at 0. `CurrentStation` shares the layout, with the week's slacks and maxima in its schedule.

  The components are dark only. Their colors are the `--sw-*` variables in `styles.css`, which replace the `--slackwater-*` palette, and they need Tailwind CSS v4 with `@source` pointing at the package. Tailwind v4 is an optional peer dependency.

  `TideScrubber` is new; its `chartDatum={false}` leaves 0 unmarked for heights that aren't above a chart datum. `TideGraph`, `TideGraphChart`, `NightBands`, `YAxisOverlay`, `TideTable`, `TideSettings`, `TideStationHeader`, and `TideCycleGraph` are removed, along with the `useTideChunks`, `useTideScales`, `useContainerSize`, `useHashTab`, and `useDarkMode` hooks, `withAlpha`, and `getDefaultRange`. `TideStation`'s props other than `id` and `className` are removed. A station page given a new `id` starts over on that station's week. `useThemeColors` returns the map's colors from the `--sw-*` variables as `rgb()` or `rgba()`, whatever color syntax an override uses. `useTimeline` and `useExtremes` take query options. `prefetchTideStation` fills the queries the new `TideStation` reads, and its `datum` option is removed.

  As in the app, there is one datum everywhere: `SlackwaterProvider`'s `datum` prop and setting are removed, a `datum` that `TideSettings` saved in the browser is ignored and dropped, and `useTimeline`, `useExtremes`, `timelineQuery`, and `extremesQuery` take no `datum`. Cards, map pins, widgets, and pages all ask for the API's default, the station's chart datum, and share their queries. The `fetch*` client functions still pass a `datum` through. `ExtremesResponse` and `TimelineResponse` have no `datum` for a station whose `datums` don't include its chart datum.

  `StationSummary` carries the listings' `predictions` and `unavailable`. `TideStation`, like `CurrentStation`, gives the reason for a station whose predictions the API can't serve instead of loading them, and `fetchStation` takes the bare ID of a curated record such as `chs-campbell-river`. The station client functions encode the ID and throw "Invalid station ID" for one that isn't `source/id` or a single bare segment. `fetchStationExtremes` and `fetchStationTimeline` take only `source/id`, as the API serves tide predictions. Use the API beta from the same release as the React components: it includes listing credits, tide availability flags, and bare CHS identity lookups that the published API 1.0.0-beta.4 lacks.

  The tide lead includes fast rise/fall rates, and the next-event pill always moves forward through water and sun events. High and low axis times reuse their event colors, including on station cards. The return to Now uses a chevron.

### Minor Changes

- [#404](https://github.com/openwatersio/slackwater/pull/404) [`a805c42`](https://github.com/openwatersio/slackwater/commit/a805c42178e05e90f60fa4dfa8a0e7d2a42df916) Thanks [@bkeepers](https://github.com/bkeepers)! - Add `CurrentStation` and `CurrentScrubber` for tidal current stations: a timeline that scrolls under a fixed reading line, after the Slackwater app. It shows the speed, set, and state at the selected moment, blue comfort windows sized by a boat-speed threshold and short green strokes at predicted zeros, a curve colored by speed, the speed and set at each maximum, sunrise and sunset, and pills that name the next event and return to now. New client functions and hooks fetch current stations, events, and timelines from the API.

  Slack readings use predicted event timestamps, independently of the comfort threshold. Window edges follow the signed curve, overlapping windows merge, and continuous windows retain exact Slack times in green. Maximum flood and ebb times have a separate gray row. The pill walks forward through window opening, Slack, closing, maxima and sun events; the return to Now uses a chevron.

- [#501](https://github.com/openwatersio/slackwater/pull/501) [`5ef0a71`](https://github.com/openwatersio/slackwater/commit/5ef0a71c53a1e810f37fc63a8f271ec277689543) Thanks [@clarkbw](https://github.com/clarkbw)! - Use local or precomputed tide and current predictions through the provider's `dataSource` prop. Hooks, maps, and server prefetch share the source and isolate cached results by dataset and access policy. HTTP consumers can keep using `baseUrl`; applications that seed query caches manually must pass the source's `cacheKey` to the query-key builders. Server rendering with different internal and public API URLs needs adapters with an explicit shared cache identity.

  `useSlackwaterConfig()` exposes the active `dataSource`; `baseUrl` is optional when a source is injected. Code that constructs `SlackwaterConfig` values must supply a source, and code reading `baseUrl` must account for its absence.

  Changing source identity, including changing `baseUrl`, remounts provider children to clear old selections and prediction placeholders. Older hydrated or persisted caches use unscoped keys and refetch; deploy matching server and client versions for server rendering. `SlackwaterProviderProps` is a union type, so custom props should compose it with a type intersection rather than an interface extension.

- [#406](https://github.com/openwatersio/slackwater/pull/406) [`0817d20`](https://github.com/openwatersio/slackwater/commit/0817d208516b191ff3a48c5c92d4b52e898a45c2) Thanks [@bkeepers](https://github.com/bkeepers)! - Show each station's credit wherever its predictions appear. `<NearbyStations>` and `<StationSearch>` print the distinct credits of the stations they show once under the cards, `<TideConditions>` prints its station's credit under the widget (pass `attribution` with the data props), and `<StationsMap>` adds the credits of the stations predicted in view to its attribution control and prints the open card's credit under it. `<StationCredits>` does the same for cards you lay out yourself. `StationSummary` carries `attribution` and `license`, with the new `StationLicense` type.

- [#406](https://github.com/openwatersio/slackwater/pull/406) [`2514e39`](https://github.com/openwatersio/slackwater/commit/2514e3992604fbf9b4a16c4f8b231d8319d9e5da) Thanks [@bkeepers](https://github.com/bkeepers)! - `TideStation` and `CurrentStation` show the Slackwater app's summary tiles between the timeline and the schedule, following the selected moment. A tide station's **Range** tile gives the height from the turn behind to the turn ahead, "low to high" or "high to low", and says "beyond normal here" or "the fortnight's biggest" when the swing stands out against the fifteen days either side. A current station's **Next max** tile gives the next maximum's speed and time, "Flood at 10:42 PM", with "Strong" or "Hardest" for a maximum that stands out against its own direction's. Both pages add a **Moon** tile with the phase, its glyph, and the tide it drives: spring or neap, perigean or apogean, or how much is lit. Both pages fetch the fifteen days either side of the day they opened for ranking; tide pages also fetch the complete outlook week. `prefetchTideStation` fills both.

  The water tile spans the width above paired Moon and Sun tiles; all three share a row in wide panes. Sun names the next rise/set and daylight duration. Range shows seven daily swing bars and fetches a complete week when the outlook shifts.

### Patch Changes

- [#502](https://github.com/openwatersio/slackwater/pull/502) [`e53b05f`](https://github.com/openwatersio/slackwater/commit/e53b05f92ada8348c9ada05887e7d3f7fbb90acb) Thanks [@clarkbw](https://github.com/clarkbw)! - Include magnitude and direction in current timelines. Supply minor-axis constituents, mean flow, and azimuth to predict rotary currents; stations with one axis use absolute speed and their published flood or ebb direction. Flood, ebb, and slack events continue to use signed major-axis speed.

## 1.0.0-beta.2

### Patch Changes

- [#383](https://github.com/openwatersio/slackwater/pull/383) [`63efbad`](https://github.com/openwatersio/slackwater/commit/63efbad5cadf10cc1b9db69e500379725936013f) Thanks [@bkeepers](https://github.com/bkeepers)! - Package descriptions, keywords, and homepages present each package as part of the Slackwater family, with the docs at https://openwaters.io/tides/slackwater/. `slackwater` ships a README on npm.

## 1.0.0-beta.1

### Major Changes

- [#339](https://github.com/openwatersio/slackwater/pull/339) [`8fc2e6f`](https://github.com/openwatersio/slackwater/commit/8fc2e6f585ccdb6bea9117230d8fed7c69b158d2) Thanks [@bkeepers](https://github.com/bkeepers)! - Neaps is now Slackwater. `neaps` is `slackwater`, `@neaps/tide-predictor` is `@slackwater/engine`, and the CLI, API, and React packages move to the `@slackwater` scope. The CLI command is `slackwater`, and `install.sh` reads `SLACKWATER_VERSION` and `SLACKWATER_INSTALL_DIR`. The Swift library product is `SlackwaterKit`. Station data comes from `@slackwater/database`, which replaces `@neaps/tide-database`.

  Breaking changes beyond the names:

  - `@slackwater/engine` drops its deprecated default export and `createTidePredictor.constituents`. Import `createTidePredictor` and `constituents` by name. `ExtremesInput` no longer accepts `timeFidelity`.
  - `@slackwater/react` renames `NeapsProvider` and `useNeapsConfig` to `SlackwaterProvider` and `useSlackwaterConfig`, and its CSS variables from `--neaps-*` to `--slackwater-*`.

## 0.2.0

### Minor Changes

- [#301](https://github.com/openwatersio/neaps/pull/301) [`36a0b23`](https://github.com/openwatersio/neaps/commit/36a0b23a3f9b69fa52efc59cc62b877b0f90c7db) Thanks [@bkeepers](https://github.com/bkeepers)! - Drop the CommonJS builds; all neaps packages are now ESM-only. The CJS entries
  can't survive their dependencies going ESM-only, since they load them with
  `require()`. CommonJS consumers on Node 20.19+ / 22.12+ can still `require()`
  these packages via Node's `require(esm)` support.

## 0.1.1

### Patch Changes

- [#286](https://github.com/openwatersio/neaps/pull/286) [`949d7c3`](https://github.com/openwatersio/neaps/commit/949d7c39f1b78dc84c8c049f030359ea2df5d0f4) Thanks [@bkeepers](https://github.com/bkeepers)! - `<TideStation>` no longer collapses into the tabbed layout based on width alone. Narrow content-sized containers (like phones in portrait) now keep the stacked continuous-scroll view; tabs only appear when an ancestor constrains the height below 500px and the stacked content overflows (e.g. a fixed-size dashboard widget). The tab bar collapses into a dropdown based on height (below 260px) instead of width.

## 0.1.0

### Minor Changes

- [#249](https://github.com/openwatersio/neaps/pull/249) [`4eed5db`](https://github.com/openwatersio/neaps/commit/4eed5dbde3e130d517224b9ede11f2475eb0ada3) Thanks [@bkeepers](https://github.com/bkeepers)! - Initial release of `@neaps/react` — React components and hooks for tide predictions powered by `@neaps/api`, including `<TideStation>`, `<TideGraph>`, `<TideTable>`, `<TideConditions>`, `<StationSearch>`, `<NearbyStations>`, and `<StationsMap>`.
