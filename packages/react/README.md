# @slackwater/react

React components for tide and current predictions powered by [Slackwater](https://openwaters.io/tides/slackwater/). They follow the design of the Slackwater app: a dark theme, a timeline you scrub under a fixed reading line, and a week's schedule beneath it.

## Installation

```sh
npm install @slackwater/react@beta
```

Peer dependencies:

```sh
npm install react react-dom
# Required for station pages and <StationsMap>
npm install maplibre-gl react-map-gl
```

`<StationsMap>` comes from its own entry, `@slackwater/react/map`, so the root entry doesn't import `react-map-gl` or MapLibre's stylesheet up front. Station pages and `<NearbyStations>` load the map, its stylesheet and MapLibre only when they draw it; `showMap={false}` leaves it out. Bundlers can drop the map chunk and its stylesheet from scrubber-only consumers. Importing station pages or `<NearbyStations>` still retains that chunk, even when `showMap={false}` prevents it from loading at runtime.

The components are styled with [Tailwind CSS v4](https://tailwindcss.com), which your app must also use. See [Styling](#styling).

## Quick Start

Wrap your app with `<SlackwaterProvider>` and point it at a running [`@slackwater/api`](../api) instance:

```tsx
import { SlackwaterProvider, TideStation } from "@slackwater/react";

function App() {
  return (
    <SlackwaterProvider baseUrl="https://api.example.com">
      <TideStation id="noaa/9447130" />
    </SlackwaterProvider>
  );
}
```

```css
/* app.css */
@import "tailwindcss";
@import "@slackwater/react/styles.css";
@source "../node_modules/@slackwater/react/dist";
```

## Provider

`<SlackwaterProvider>` configures the data source and the reader's preferences for every component inside it. There is no datum setting: as in the app, tide heights are above the station's chart datum wherever it has one.

```tsx
<SlackwaterProvider baseUrl="https://api.example.com" units="feet">
  {children}
</SlackwaterProvider>
```

| Prop          | Type                     | Default                            | Description                                                      |
| ------------- | ------------------------ | ---------------------------------- | ---------------------------------------------------------------- |
| `baseUrl`     | `string`                 | —                                  | API server URL; required unless `dataSource` is supplied         |
| `dataSource`  | `SlackwaterDataSource`   | —                                  | Local or remote source; takes precedence over `baseUrl`          |
| `units`       | `"meters" \| "feet"`     | feet for `en-US`, otherwise meters | Height units                                                     |
| `setFormat`   | `"compass" \| "degrees"` | `"compass"`                        | Current direction display, shared by visible and spoken readings |
| `timezone`    | `string`                 | the station's time zone            | Time zone for `<TideConditions>`                                 |
| `locale`      | `string`                 | `navigator.language`               | BCP 47 locale for clocks, dates, and numbers                     |
| `queryClient` | `QueryClient`            | created for you                    | A TanStack Query client, for example one hydrated on the server  |

## Local and precomputed data

Pass a `SlackwaterDataSource` to use your own station catalogue and predictions. The React package depends on `@slackwater/engine` for its readings but not on the station database or a prediction catalogue, so predictions still come from your data source. Your adapter implements all eight methods: tide station lookup, listing, timeline and extremes, plus current station lookup, listing, events and timeline. The exported interface uses the same request and response types as the HTTP client. When the map's view crosses the antimeridian, `<StationsMap>` asks for its stations with one `bbox` whose `minLon` is greater than its `maxLon`, so your station listings must return the stations on both sides of 180° for such a box. A self-hosted `@slackwater/api` does this from 1.0.0-beta.4.

```tsx
import { SlackwaterProvider, TideStation, type SlackwaterDataSource } from "@slackwater/react";
import { localDataSource } from "./local-data-source.js";

const source: SlackwaterDataSource = localDataSource;

function App() {
  return (
    <SlackwaterProvider dataSource={source} units="meters">
      <TideStation id="noaa/9447130" />
    </SlackwaterProvider>
  );
}
```

Keep the source object stable across renders. Its nonempty `cacheKey` identifies the dataset, revision, and access policy, for example `local:catalog-v3:public`. Equivalent sources on the server and client must use the same key; change it when their data or permissions differ. Keys are visible in query caches, so keep credentials out of them. Queries from different sources are isolated even when they share a `QueryClient`. Changing the key remounts the provider's children to clear selections and pending placeholders from the preceding source.

Return `Date` objects in prediction responses, heights in the requested units, and current speeds in knots. Preserve current IDs with their `@bin` suffix. Listing methods must honor the search, bounding-box, distance, and result-limit parameters they receive. Sources own errors, station availability, licensing, and any network or engine work. Set `predictions: false` and `unavailable` on unavailable station metadata and listing records so pages, cards, and map pins can avoid requesting predictions and explain their absence. Include a tide station's `astronomical_bounds` in its listing record so the map can keep the station with the larger range where pins share a cell.

`createApiDataSource(baseUrl, { cacheKey? })` creates the HTTP adapter used by the `baseUrl` prop. Its default cache identity is a SHA-256 digest of the normalized URL, stable across server and browser without putting the URL text into the cache. If server prefetch uses an internal address and the browser uses a public address for the same dataset and access policy, construct an adapter on each side with the same explicit key, for example `createApiDataSource(apiUrl, { cacheKey: "public-catalog:v3" })`, and pass it to prefetch and the provider. Explicit keys and URL digests appear in dehydrated caches. A digest is an identifier, not encryption; use an explicit nonsecret key for private URLs. Different datasets or permissions must keep different keys. The URL-derived default does not detect catalog revisions or cookie/session policy changes; use explicit keys that change with those values. `useSlackwaterConfig().dataSource` is always present; its `baseUrl` is optional when a source is injected.

## Current minima

Current events include `minFlood` and `minEbb` lulls; their readings are “Minimum flood” and “Minimum ebb”. They remain schedule and scrubber destinations, while Next max and peak rankings use only true maxima. Deploy an API that returns the minimum kinds before this client; an older API labels lulls as maxima and this client shows them that way.

## Components

### `<TideStation>`

A tide station's page, after the app's tide detail screen:

- the name and region over a `<TideScrubber>`, with the reading for the selected moment and pills for the next event and the way back to now;
- a full-width water tile above paired Moon and Sun cards (all three share a row in panes at least 700 px wide). **Range** is the height between the turn behind it and the turn ahead, captioned "low to high" or "high to low". When that swing is in the top tenth of every swing in the fifteen days either side of the day the page opened, the caption says "beyond normal here", or "the fortnight's biggest" when no swing in that window is bigger. **Moon** names the phase and the tide the Moon is driving: spring or neap, perigean or apogean within two days of perigee or apogee, or how much of it is lit. Sun names the next sunrise or sunset and the selected day's daylight duration. Range includes seven daily swing bars from a complete week of extremes, highlighting the selected day;
- a schedule card with the week's highs and lows, a day at a time with sunrise, solar noon, and sunset. The row nearest the selection is highlighted, and choosing a row moves the scrubber there. The week bar opens a date picker;
- where the predictions come from and the station's disclaimers, and a "Station details" disclosure with its datum, ID, position, time zone, and reference station;
- the three nearest tide and current stations in the same list layout as search, with All, Tides and Currents filters and a 220 px map below, unless `showMap` is `false`. The map frames the page's station and the listed stations; tapping a pin selects it directly. A collapsed Data sources disclosure below combines the page station’s credit with those of the nearby stations.

Heights are above the station's chart datum, which the page names. A station whose `datums` don't include its chart datum, such as `noaa/8519024`, reads about mean sea level, so the page names no datum and marks nothing at 0. The page loads a window from 96 hours before to 180 hours after the start of the week in the station's time zone, and moves it when a date is picked, when Now is chosen, or when the page is shown again two or more days later. Stations whose predictions can't be served, such as the CHS ports, show the reason instead.

Sun and Moon readings support times from January 1, 1950, inclusive, to January 1, 2101, exclusive, in UTC. Outside that interval the astronomical readings are unavailable. Searches near either boundary use only the supported portion of the interval.

```tsx
<TideStation id="noaa/9447130" />
```

| Prop              | Type                | Default | Description                                    |
| ----------------- | ------------------- | ------- | ---------------------------------------------- |
| `id`              | `string`            | —       | Station ID (e.g. `"noaa/9447130"`)             |
| `onStationSelect` | `(station) => void` | —       | Called with a nearby station when it is picked |
| `showMap`         | `boolean`           | `true`  | Draw the map below the nearby stations         |
| `className`       | `string`            | —       | Extra classes for the outer element            |

### `<CurrentStation>`

Current readings show full predicted speed and **Direction**, the bearing the water flows toward, measured clockwise from true north. It uses 16-point compass labels by default, such as `SW`. Set `setFormat="degrees"` on the provider to show a three-digit bearing such as `225°`, or read `const updateConfig = useUpdateConfig()` in your settings component and call `updateConfig({ setFormat: "degrees" })` from its change handler. A valid saved choice takes precedence over the provider’s initial `setFormat` prop, as it does for height units. The choice persists with the reader’s other preferences. Settings can label the option “Degrees °T” to explain true north; readings omit the T and show only the chosen format. Standalone components inherit the provider preference unless their own `setFormat` prop overrides it; without a provider they default to compass. Custom current components can use the exported `useSetFormat()` hook. Spoken compass readings use full direction names, such as “north-northeast.” Schedule bearings speak full direction names and identify their published source. They follow the same format preference but represent the station’s published flood/ebb headings. Fixed flood/ebb bearings in station details stay in degrees, without a T suffix.

With two-component predictions, the direction follows the rotating current; without them, speed is the absolute flood/ebb component and the direction uses the published flood/ebb bearings. Between samples, two-component readings interpolate the velocity vectors, including direction changes through north. A zero vector has no direction. Speed readings round to a tenth of a knot; nonzero flow can retain a direction when its displayed speed rounds to 0.0.

The graph and maximum flood/ebb events use signed major-axis speed. Slack windows use full current speed, and a slack event requires the full current vector to reach zero. As in the app, nothing a reader sees or hears says "axis": pills, schedule rows, tiles, pins and the legend read Slack, Slack window and kn. Instantaneous readings do not infer a Slack state from these events.

A tidal current station's page, with the same layout as `<TideStation>`: a `<CurrentScrubber>`, a **Next max** tile with the speed and time of the next maximum flood or ebb above the Moon and Sun tiles, the week's slacks, maxima, and minima with their phase bearings, where the predictions come from, the station's details, and the nearest stations. Main and nearby station credits appear once in the Data sources disclosure at the end of the nearby section. A maximum in the top tenth of its own direction's maxima over the fifteen days either side of the opening day reads "Strong flood" or "Strong ebb", and "Hardest flood" or "Hardest ebb" when nothing in that window runs harder. Stations whose predictions can't be served, such as CHS stations, show the reason instead. Use the API beta from the same release as these components. It must include attribution and license fields on station listings, tide availability flags, and direct lookups for unprefixed CHS records; the published API 1.0.0-beta.4 does not include those additions.

```tsx
<CurrentStation id="noaa/PUG1701" />
<CurrentStation id="noaa/EPT0003@11" threshold={1} />
```

| Prop              | Type                | Default | Description                                                        |
| ----------------- | ------------------- | ------- | ------------------------------------------------------------------ |
| `id`              | `string`            | —       | Station ID, optionally with a depth bin (e.g. `"noaa/EPT0003@11"`) |
| `threshold`       | `number`            | `0.5`   | Full current speed in knots that sizes the slack windows           |
| `onStationSelect` | `(station) => void` | —       | Called with a nearby station when it is picked                     |
| `showMap`         | `boolean`           | `true`  | Draw the map below the nearby stations                             |
| `className`       | `string`            | —       | Extra classes for the outer element                                |

A nearby station's `kind` (`"tide"` or `"current"`) says which page it belongs on.

### `<TideScrubber>`

A tide timeline that scrolls under a fixed reading line. The lead reads the height and whether the tide is rising, falling, high, or low at the selected moment, including the rate when it reaches 0.6 m/hour. The pill names the next high, low, fastest rise/fall, or earlier sunrise/sunset, always moving forward. The water is shaded amber where it drops below chart datum, unless `chartDatum` is `false`, and the curve turns from blue through yellow to red where the tide moves faster than 0.6 m an hour. Each high and low carries its height and time in its event color, and the vertical scale follows the water in view. Drag, scroll, tap, or use the arrow keys (Shift moves between events). Used by `<TideStation>`, and available on its own.

```tsx
<TideScrubber
  timeline={timeline}
  extremes={extremes}
  timezone="America/Los_Angeles"
  latitude={47.6}
  longitude={-122.3}
  units="feet"
/>
```

| Prop         | Type              | Default         | Description                                                                                        |
| ------------ | ----------------- | --------------- | -------------------------------------------------------------------------------------------------- |
| `timeline`   | `TimelineEntry[]` | —               | Heights above chart datum; fewer than two shows a message                                          |
| `extremes`   | `Extreme[]`       | —               | Highs and lows                                                                                     |
| `live`       | `TimelineEntry[]` | —               | Gauge readings behind now, in the units and datum of `timeline`; see below                         |
| `liveReach`  | `number`          | `LIVE_FRESH_MS` | How long past its newest reading the gauge speaks for, in ms; see below                            |
| `timezone`   | `string`          | —               | Station IANA time zone for clocks, dates, and days                                                 |
| `latitude`   | `number`          | —               | Station latitude, for sunrise and sunset                                                           |
| `longitude`  | `number`          | —               | Station longitude, for sunrise and sunset                                                          |
| `units`      | `Units`           | —               | The units of `timeline`, `extremes` and `live`                                                     |
| `chartDatum` | `boolean`         | `true`          | `false` when the heights aren't above a chart datum (a response without `datum`), so 0 is unmarked |
| `locale`     | `string`          | reader's locale | BCP 47 locale for clocks and dates                                                                 |
| `now`        | `number`          | the clock       | The current instant in ms; pass it to render deterministically, or the browser reads it on mount   |
| `selected`   | `number`          | now             | The moment in ms the strip opens on, server render included; later changes are ignored             |
| `bounded`    | `boolean`         | `false`         | Pad both ends so every supplied sample can reach the fixed reading line                            |
| `className`  | `string`          | —               | Extra classes for the outer element                                                                |

With `live`, the strip draws what a gauge measured as a white line behind now, over a faint dashed copy of the prediction, and the lead, the riding dot and the vertical scale read the gauge wherever it has readings. The dot is the curve's slow-water blue on live readings, where white would be lost against the white line, and white on the prediction, as on a strip without `live`. While the reader is on live readings they draw in front and the prediction steps back; once the reader moves off them the prediction's curve draws as it does without `live`. The live line stops at now, where a dotted drop marks the step back to the prediction, which is never shifted. Only the height is the gauge's: rising or falling, the rate, the next-event pill and the amber below chart datum stay the prediction's.

Readings are smoothed by their gap from the prediction, over `LIVE_SMOOTH_MS` either side. A gauge speaks for `LIVE_FRESH_MS` past a reading: past its newest, and across a hole between two. After that the strip reads the prediction, so a gauge that reports less often than that draws nothing, and a reading with no other within that reach is left out. Both constants are exported; they are display choices, not fitted to gauge records. A source whose readings arrive later than `LIVE_FRESH_MS` passes `liveReach`, a longer time its gauge speaks for past its newest reading. Only the newest reading gets it: a hole between readings is still judged by `LIVE_FRESH_MS`, and anything but a positive, finite `liveReach` means `LIVE_FRESH_MS`. Between its newest reading and the end of that reach, the level is the prediction plus the newest gap. The first readings to arrive after the strip has drawn rise out of the prediction as a line; the lead reads the gauge's own height from the start.

Pass readings from any source, as `Date` and number, in the same units and datum as `timeline`; a mismatch draws as a gap the strip can't tell from a real one. Left out: readings outside `timeline`, after the strip's now, or without a readable time and height; within a stretch, all but the first reading in each minute and its newest; and, of two at one instant, the earlier in the list. With no usable stretch the strip is as it is without `live`. A server render with no `now` draws none. A strip that keeps its own clock reads it when it opens, on the Now pill and on a return to the page, so a host that fetches readings while the page stays open passes `now` and moves it forward; a reader resting at now follows it. The strip fetches and credits nothing, so the host credits the gauge's source as its license asks.

### `<CurrentScrubber>`

The current timeline: full predicted speed and direction at the selected moment above a signed flood/ebb graph, blue slack windows sized by a full-speed threshold and short green strokes at the exact slack instants, a curve threaded by speed, and the component speed and published flood/ebb bearing at each maximum. The lead shows full speed and direction even at slack. Graph event labels identify the flood/ebb component separately. The pill walks through window opening, zero, window closing and maxima, competing with sunrise and sunset. A zero threshold turns windows off while retaining exact slacks. Window edges follow sampled full current speed. Touching or overlapping windows merge; a continuous window spanning several slacks shows their exact times in green, while an ordinary window shows its opening. Maximum flood and ebb times appear on a separate gray row beneath the green slack times. Without a window, the curve stays yellow. Used by `<CurrentStation>`, and available on its own.

```tsx
<CurrentScrubber
  timeline={timeline}
  events={events}
  timezone="America/Los_Angeles"
  latitude={48.1}
  longitude={-122.7}
  directions={{ flood: 160, ebb: 340 }}
/>
```

| Prop         | Type                     | Default                    | Description                                                                                                                |
| ------------ | ------------------------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `timeline`   | `CurrentTimelineEntry[]` | —                          | Signed major-axis speeds in knots, with magnitude and direction when known, flood positive; fewer than two shows a message |
| `events`     | `CurrentEvent[]`         | —                          | Slack and flood/ebb maxima and minima                                                                                      |
| `timezone`   | `string`                 | —                          | Station IANA time zone for clocks, dates, and days                                                                         |
| `latitude`   | `number`                 | —                          | Station latitude, for sunrise and sunset                                                                                   |
| `longitude`  | `number`                 | —                          | Station longitude, for sunrise and sunset                                                                                  |
| `setFormat`  | `"compass" \| "degrees"` | provider, else `"compass"` | Direction override; otherwise inherits the provider or defaults to compass                                                 |
| `directions` | `{ flood?, ebb? }`       | `{}`                       | Flood and ebb directions in degrees true                                                                                   |
| `threshold`  | `number`                 | `0.5`                      | Full current speed in knots that sizes the slack windows                                                                   |
| `locale`     | `string`                 | reader's locale            | BCP 47 locale for clocks and dates                                                                                         |
| `now`        | `number`                 | the clock                  | The current instant in ms; pass it to render deterministically, or the browser reads it on mount                           |
| `selected`   | `number`                 | now                        | The moment in ms the strip opens on, server render included; later changes are ignored                                     |
| `bounded`    | `boolean`                | `false`                    | Pad both ends so every supplied sample can reach the fixed reading line                                                    |
| `className`  | `string`                 | —                          | Extra classes for the outer element                                                                                        |

Set `bounded` on either scrubber for a finite window supplied by your application, such as one CHS day fetched directly in its browser. The scrubber does not fetch CHS predictions. Empty space on either side lets every supplied sample reach the fixed center line at the same 18 pixels per hour, including on a pane wider than the data. Selections clamp to the first and last samples; no curve is extrapolated. The default remains the continuous multi-day strip. A bounded scrubber displays only its supplied data and does not request or rank a fortnight of predictions. When the clock is outside the supplied span, Now means the nearest available endpoint; changing days or loading another window belongs to the host.

When no following high or low is supplied, the scrubber, station card, and widget derive their trend from the samples. A flat series defaults to rising.

Both scrubbers also take `onSelect(time)`, called once for each new selected moment and again with the current one when a new `onSelect` function is passed, so a stable callback (one from `useCallback`) hears each moment once (while the strip glides open it reports where it lands, now or the nearest moment it can show, not the hours it passes), `moveTo`, an object whose `time` the strip moves to each time a new object is passed, and `onNow(now)`, called when the reader returns to now.

Pass the same explicit `locale` to `TideScrubber`, `rangeTile`, `RangeOutlook` and `SummaryTiles` to translate the tide display and its screen reader announcements. German (`de`), French (`fr`) and Spanish (`es`) include regional variants. Other locales keep English labels. Supply heights in the specified `units` regardless of language.

Both scrubbers render on the server. `selected` gives the moment a shared link points at: the server render and the browser both open on it, with its reading, its pills, and no glide in from now, and `onSelect` hears it once. A moment outside the data opens on its nearest end, and one too close to an end of an unbounded strip moves in the browser to the nearest moment that strip can center; a value that isn't a finite number is ignored. Without `now`, the server render claims no present: it draws no now dot, no dimmed past, no Today, Tomorrow, or Yesterday, and no Now pill, and the browser adds them once it reads its own clock. With neither `now` nor `selected`, the server render draws the middle of the supplied data with no reading, and the browser opens on now. Pass `locale` as well, since clocks and dates otherwise follow each runtime's default locale and the server's can differ from the reader's. The server render draws only the stretch around its moment that a strip 720 pixels wide shows, and the browser draws the rest as it mounts, so a week of predictions prerenders in a fraction of the HTML; a wider strip shows empty canvas at its sides until then.

### `<SummaryTiles>`

The tiles `<TideStation>` and `<CurrentStation>` draw under their strip: the station's own number above paired Moon and Sun cards, all three on one row in panes at least 700 px wide. They read the moment you pass as `time`, usually the strip's selection from `onSelect`. Build the number with `rangeTile` or `nextMaxTile`, from predictions you already have:

```tsx
import { useMemo } from "react";
import {
  RangeOutlook,
  SummaryTiles,
  rangeTile,
  swingHeights,
  useOutlookWeek,
} from "@slackwater/react";

// `extremes`: the highs and lows the strip draws, in `units`.
// `fortnightExtremes`: those over `fortnightWindow(openedAt, timezone)`, loaded once,
// or undefined while they load.
// `outlookExtremes`: those over `outlookWindow(week, timezone)`, or undefined while they load.
const swings = useMemo(
  () => fortnightExtremes && swingHeights(fortnightExtremes),
  [fortnightExtremes],
);
const week = useOutlookWeek(anchor, time, timezone);

<SummaryTiles
  time={time}
  timezone="America/Los_Angeles"
  latitude={47.6}
  longitude={-122.3}
  primary={rangeTile(extremes, time, swings, units)}
  outlook={
    <RangeOutlook
      week={week}
      extremes={outlookExtremes}
      units={units}
      time={time}
      timezone="America/Los_Angeles"
    />
  }
/>;
```

| Prop        | Type          | Default     | Description                                                                         |
| ----------- | ------------- | ----------- | ----------------------------------------------------------------------------------- |
| `time`      | `number`      | —           | The moment in ms the tiles read; without it they read nothing (see below)           |
| `timezone`  | `string`      | —           | Station IANA time zone                                                              |
| `latitude`  | `number`      | —           | Station latitude; without a position there is no Sun card                           |
| `longitude` | `number`      | —           | Station longitude                                                                   |
| `primary`   | `TileContent` | —           | The station's number, from `rangeTile` or `nextMaxTile`; absent leaves Moon and Sun |
| `outlook`   | `ReactNode`   | —           | Drawn at the end of the primary tile, such as a `<RangeOutlook>`                    |
| `locale`    | `string`      | reader's    | BCP 47 locale for clocks                                                            |
| `className` | `string`      | `mx-4 mt-3` | Classes for the outer element, in place of the station page's margins               |

- `rangeTile(extremes, time, swings, units, locale?)` is the **Range** tile: the swing from the turn at or before `time` to the one after it. To mark a swing in its fortnight's top tenth, pass `swings`, the `swingHeights` of the highs and lows over `fortnightWindow(openedAt, timezone)`. `openedAt` is the moment the page opened, and the window stays fixed while the reader moves the strip, as `<TideStation>` keeps it. Pass `undefined` to leave the swing unranked.
- `nextMaxTile(events, time, fortnight, timezone, locale?)` is the **Next max** tile: the first maximum flood or ebb after `time`, ranked among the same direction's maxima in `fortnight`, the events over that same `fortnightWindow`.
- Either tile reads "—" under its label when there is no `time`, or no turn on each side of it, or no maximum after it. It keeps its place, so the tiles never rearrange.
- `<RangeOutlook>` draws seven bars, one for each day's biggest swing, with the selected day bright. `useOutlookWeek(anchor, time, timezone)` picks its first day, the station-local day containing `anchor`, usually the first day of the strip's week:
  - The week starting at `anchor` holds until `time` reaches its sixth day. The week then starts on that day.
  - A `time` before the week's first day starts the week four days before the day `time` falls on.
  - With no `time`, the week is `anchor`'s.
  - Pass the highs and lows over `outlookWindow(week, timezone)`, which reaches a day either side so the end days' swings are complete. Until `extremes` is passed, it draws no bars and is hidden from assistive technology, keeping its size.

Without `time`, the server render claims no moment. Moon and Sun read "—" with no phase, glyph, sunrise, or daylight. The Range or Next max tile reads "—". `<RangeOutlook>` draws every day alike. Each tile keeps the size it has with a reading, so nothing below moves when the browser passes the moment.

### `<TideConditions>`

The tide now, after the app's small home-screen widget: the station's name, the height with an arrow for rising or falling, and the curve from half a swing back to a swing and a half ahead, whose labels name the next highs and lows. It is 170 px tall, or the parent's height with `fill`, with the station's credit under it. Pass data, or a station ID to fetch it; a station the API can't serve, such as `chs-campbell-river`, shows the reason instead.

```tsx
<TideConditions id="noaa/9447130" />
<TideConditions name="Seattle" timeline={timeline} extremes={extremes} units="meters" timezone="UTC" />
```

| Prop                                        | Type      | Default   | Description                                                                                |
| ------------------------------------------- | --------- | --------- | ------------------------------------------------------------------------------------------ |
| `id`                                        | `string`  | —         | Station ID to fetch, in place of the data props                                            |
| `timeline`, `extremes`, `units`, `timezone` | —         | —         | The predictions to show                                                                    |
| `name`                                      | `string`  | —         | The station's name, with the data props                                                    |
| `chartDatum`                                | `boolean` | `true`    | With the data props, `false` when the heights aren't above a chart datum, so 0 is unmarked |
| `attribution`                               | `string`  | —         | With the data props, the station's `attribution`, printed under the widget                 |
| `caption`                                   | `boolean` | `true`    | Show the credit and figure wrapper; `false` when the host shows the credit elsewhere       |
| `fill`                                      | `boolean` | `false`   | Fill the parent's height                                                                   |
| `now`                                       | `number`  | the clock | The current instant in ms; pass it to render deterministically                             |
| `className`                                 | `string`  | —         | Extra classes for the outer element                                                        |

Set `caption={false}` to leave out both the `<figure>` and `<figcaption>` when your app shows the credit elsewhere. This works with data props and with `id`, and keeps `fill` and `className` on the widget itself. The default still prints the credit below the widget.

An app leaving out the caption takes responsibility for showing the station's full `attribution` where its data is shown. With data props, retain the attribution you received; with `id`, `useStation(id).data?.attribution` makes the credit available without fetching the widget's prediction window yourself. A timeline query also carries it in `data.station.attribution`. Key the widget by `id` when it can change, so the previous station's predictions do not remain under the new station's credit while loading. For example, inside a `<SlackwaterProvider>`:

```tsx
import { StationCredits, TideConditions, useStation } from "@slackwater/react";

function TideWidget({ id }: { id: string }) {
  const station = useStation(id);
  return (
    <>
      <TideConditions key={id} id={id} caption={false} />
      <StationCredits stations={station.data ? [station.data] : []} />
    </>
  );
}
```

### `<StationCard>`

A station's card, after the app's: its name and region, the reading now (height and rising or falling for a tide; full predicted speed and direction for a current), and a curve from one and a half swings back to two and a half ahead with each high, low, maximum, and slack window. The card loads its own predictions once it scrolls near the viewport, with a skeleton until then. A station the API can't serve shows only its name and region. The card has no room for its station's credit, so put a `<StationCredits>` Data sources disclosure under the cards you show. Current cards show full predicted speed and direction above the signed flood/ebb curve, with slack windows in blue and exact slacks marked by short green strokes even when the window is off. The numeric reading and graph describe different quantities when crossing flow is present.

```tsx
<StationCard station={station} onSelect={(station) => navigate(station)} />
<StationCard station={station} href={`/stations/${station.id}`} distance={2.3} />
```

| Prop        | Type                | Default   | Description                                                                                                                                                                            |
| ----------- | ------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `station`   | `StationSummary`    | —         | The station, from a listing; its `kind` picks the predictions                                                                                                                          |
| `distance`  | `number`            | —         | Kilometers away, shown in nautical miles                                                                                                                                               |
| `href`      | `string`            | —         | Makes the card a link                                                                                                                                                                  |
| `onSelect`  | `(station) => void` | —         | Called when the card is activated; makes it a button without `href`. With `href`, a plain click calls it in place of following the link, and a modified or middle click opens the link |
| `threshold` | `number`            | `0.5`     | Full current speed in knots that sizes a current's slack windows                                                                                                                       |
| `now`       | `number`            | the clock | The current instant in ms; pass it to render deterministically                                                                                                                         |
| `className` | `string`            | —         | Extra classes for the card                                                                                                                                                             |

### `<StationSearch>`

Station search after the app's: a field, an All / Tides / Currents filter, and the matching tide and current stations as `<StationCard>`s in a grid. Matches in a station's name come before matches in its region. It shows the first 60 and says so, or "No matches". The credits of the stations shown follow the results in a collapsed Data sources disclosure, as `<StationCredits>`.

```tsx
<StationSearch onSelect={(station) => console.log(station.kind, station.id)} />
```

| Prop          | Type                | Default                     | Description                                      |
| ------------- | ------------------- | --------------------------- | ------------------------------------------------ |
| `onSelect`    | `(station) => void` | —                           | Called with the picked station, including `kind` |
| `placeholder` | `string`            | `"Harbor, bay, or channel"` | The field's placeholder and label                |
| `className`   | `string`            | —                           | Extra classes for the outer element              |

### `<NearbyStations>`

The tide and current stations nearest a station or a position, as `<StationCard>`s with their distance, nearest first. With `stationId`, the station itself is left out; pass `kind="current"` when it is a current station. The credits of the stations listed follow the list in a collapsed Data sources disclosure, as `<StationCredits>`. Pass `attribution` to include the originating station’s credit in the same disclosure.

```tsx
<NearbyStations stationId="noaa/9447130" maxResults={5} />
<NearbyStations stationId="noaa/PUG1701" kind="current" />
<NearbyStations latitude={47.6} longitude={-122.3} />
```

| Prop                    | Type                  | Default  | Description                                         |
| ----------------------- | --------------------- | -------- | --------------------------------------------------- |
| `stationId`             | `string`              | —        | Measure from this station, leaving it out           |
| `kind`                  | `"tide" \| "current"` | `"tide"` | Which routes serve `stationId`                      |
| `latitude`, `longitude` | `number`              | —        | Measure from a position instead                     |
| `maxResults`            | `number`              | `5`      | How many stations to show                           |
| `showMap`               | `boolean`             | `false`  | Show a framed map below the list                    |
| `filter`                | `"tide" \| "current"` | —        | Restrict the list to one station kind               |
| `onStationSelect`       | `(station) => void`   | —        | Called with the picked station, including `kind`    |
| `onHover`, `onHoverEnd` | `(station) => void`   | —        | Called as a station is hovered or focused, and left |
| `className`             | `string`              | —        | Extra classes for the list                          |

Without the API's `/currents` routes, the search and nearby lists show tide stations only.

### `<StationsMap>`

The app's stations map: every tide and current station in view as a live pin on OpenFreeMap's dark [fiord](https://openfreemap.org) style, north up. A tide is a gauge filled to where the water sits between its last and next turn, teal and pointing up while rising, amber and pointing down while falling. A current is an arrow toward its set, green at slack and otherwise colored by its speed. A station whose state isn't known yet is a steel dot, and one the API can't serve is a hollow ring. Readings ("3.2", "1.8"), gauges, and arrows appear from zoom 9.5 and names from 10.5. Below 9.5 every pin is a dot, in its tide or current color where its predictions are already loaded and steel otherwise. Each 44 px cell keeps one station: a harmonic station before a subordinate, then the larger tide range, from the listing's `astronomical_bounds`. Current stations and tide stations listed without bounds come after those with a range. Within each label layer (names, gauge readings, and other readings), labels that would overlap give way in the same order.

A tap picks the nearest pin and shows its `<StationCard>` in a panel along the bottom, above the unit legend; tapping the card calls `onStationSelect`, and tapping the water closes it. The bottom legend pairs a dot with Tides and the provider's height unit, an arrow with Currents and kn, and “Not for navigation.” beneath them. Framed Nearby maps use `showLegend={false}` and keep units beside each reading. The map’s attribution initially shows credits for five seconds before folding to ⓘ and credits the basemap, the selected station, and every station in view whose predictions color its pin. The locate button centers the map on the reader at zoom 10.5. Requires `maplibre-gl` and `react-map-gl`, also needed for the embedded maps on station pages.

```tsx
import { StationsMap } from "@slackwater/react/map";

<StationsMap
  initialViewState={{ longitude: -122.45, latitude: 47.65, zoom: 10 }}
  onStationSelect={(station) => navigate(`/stations/${station.kind}/${station.id}`)}
/>;
```

| Prop              | Type                | Default           | Description                                                                |
| ----------------- | ------------------- | ----------------- | -------------------------------------------------------------------------- |
| `onStationSelect` | `(station) => void` | —                 | Called when the selected station's card is tapped                          |
| `onBoundsChange`  | `(bounds) => void`  | —                 | Called with the visible bounds each time the camera settles                |
| `focusStation`    | `string`            | —                 | A station ID to mark as selected without opening its card                  |
| `showLegend`      | `boolean`           | `true`            | Unit legend below the selected card; false keeps units beside pin readings |
| `onPinSelect`     | `(station) => void` | —                 | Opens a picked pin directly, without a card panel                          |
| `showGeolocation` | `boolean`           | `true`            | Show the locate button                                                     |
| `threshold`       | `number`            | `0.5`             | Comfort threshold for the selected card's graph                            |
| `now`             | `number`            | the clock         | The current instant in ms; pass it to render deterministically             |
| `mapStyle`        | style or URL        | OpenFreeMap fiord | The basemap; station text uses the `Noto Sans Regular` fontstack           |
| `className`       | `string`            | —                 | Extra classes for the outer element                                        |

Other props pass through to react-map-gl's `<Map>`, and the forwarded ref is its `MapRef`. A custom `mapStyle` must serve the `Noto Sans Regular` fontstack from its `glyphs`, or the station names and readings don't draw.

Station listings load by bounding box once the camera settles, padded by half the view so a small pan needs nothing new. From zoom 9.5, each station in view loads the same predictions its card does (a tide's timeline and extremes, a current's timeline and events), so the card in the panel opens without another request. Pins update each minute from what is loaded, and a new window loads on the hour.

### `<StationCredits>`

The credits owed for a set of stations, each distinct `attribution` once, in a collapsed Data sources disclosure. A credit another contains is left out, so NOAA stations, whose credit is only the database's, add nothing beside a Kartverket or TICON station. Renders nothing when no station carries one.

```tsx
<StationCredits stations={shownStations} />
```

| Prop        | Type                 | Default | Description                                              |
| ----------- | -------------------- | ------- | -------------------------------------------------------- |
| `stations`  | `{ attribution? }[]` | —       | The stations whose credits are available in Data sources |
| `className` | `string`             | —       | Extra classes for the outer element                      |

### `<StationDisclaimers>`

A station's disclaimers as a paragraph, or nothing when it has none.

## Station licenses

Each station's data carries a license, in its `license` (`type`, `commercial_use`, `url`, `notes`), and a credit, in its `attribution`. The station pages and search and nearby lists collect credits in Data sources disclosures; maps use their attribution control, and the widget prints its credit below the card. Keep the full attribution available wherever you show predictions another way. The components don't filter by license: a commercial product must leave out stations marked `commercial_use: false`, the TICON records under CC BY-NC 4.0. `license` and `attribution` come with every listing from an API that includes them.

Commercial hosts must use a source that excludes records with `license.commercial_use: false` from both listings and direct prediction requests. The stock API and components do not apply that exclusion; an HTTP deployment needs a filtered API or proxy. An injected source owns the same checks. Hosts must keep CHS fetching in the browser where required by its access terms and refuse CHS prediction requests on their server-side source. The React interface does not enforce redistribution or commercial-use policy; the host must enforce both.

## Hooks

All hooks must be used within a `<SlackwaterProvider>`.

- `useStation(id)` — fetch a single tide station
- `useStations({ query?, bbox?, latitude?, longitude? })` — search or list stations (a bounding box is `"minLon,minLat,maxLon,maxLat"`; `minLon` greater than `maxLon` crosses the antimeridian)
- `useNearbyStations({ latitude, longitude, maxResults? })` — fetch the stations nearest a position
- `useTimeline({ id, start?, end?, units? }, options?)` — fetch a tide height timeline
- `useExtremes({ id, start?, end?, units? }, options?)` — fetch highs and lows
- `useCurrentStation(id)` — fetch a current station
- `useCurrentStations({ query?, bbox?, latitude?, longitude? })` — search or list current stations
- `useCurrentEvents(id, { start, end })` — fetch slack and flood/ebb maxima and minima
- `useCurrentTimeline(id, { start, end })` — fetch the signed current speed timeline
- `useCurrentLevel(timeline)` — the water level now, interpolated and updated each minute
- `useThemeColors()` — the map's colors, resolved from the theme variables

`timelineQuery`, `extremesQuery`, `currentTimelineQuery`, and `currentEventsQuery` return the query key and function those hooks use, for `useQueries` or a prefetch that should share their cache. Tide builders accept a config with `baseUrl` or `dataSource` and `units`; current builders accept a URL or source as their first argument.

Every hook scopes its query key by the source's `cacheKey`. When seeding caches manually, pass that key as the last argument to `queryKeys.station`, `queryKeys.timeline`, or the corresponding key builder. Calling these without a source still returns an unscoped prefix suitable for invalidation across sources, but does not address a hook's cached result.

`useTimeline` and `useExtremes` also take a location (`{ latitude, longitude }`) in place of an `id`. They take no `datum`, so every reader of a station shares the API's default, its chart datum; the `fetch*` client functions still pass one through. Their `options` set `enabled`, `staleTime`, and `placeholderData`.

## Server rendering

`prefetchTideStation(queryClient, baseUrlOrSource, id, { units?, locale?, now? })` fills the station, prediction windows, and Nearby lists for `<TideStation>`. A subordinate station's reference metadata loads separately. `prefetchNearbyStations` fills the lists for `<NearbyStations>`. Pass `dehydrate(queryClient)` to the client and render inside a `<HydrationBoundary>`; both are re-exported from TanStack Query. Both prefetch helpers accept a URL or a `SlackwaterDataSource`; render with an equivalent source and matching units on the client.

A server-rendered `<TideStation>` or `<CurrentStation>` draws its strip at the middle of the week it loads, with no reading, and opens on now in the browser. The page's week, schedule, and tiles still follow the server's clock until the browser renders them. To prerender a reading at a chosen moment, render `<TideScrubber>` or `<CurrentScrubber>` with `selected`, and `<SummaryTiles>` with the same moment as `time`. The strip opens on `selected` itself when it lies within its data and, for an unbounded strip, at least half the strip's width (20 hours on a 720 px strip) from either end. Otherwise the strip moves to the nearest moment it can show, and the tiles follow when `onSelect` first reports it.

The hydrated cache contains data, not the source's methods. Reconstruct the source on the client with the same `cacheKey`. If your framework serializes the cache, use a serializer that preserves `Date` values or revive them before hydration. Plain JSON turns dates into strings and is insufficient for these responses.

## Styling

The components use Tailwind CSS v4 utility classes and the theme variables in `@slackwater/react/styles.css`. The package does not ship compiled utilities, so your app must run Tailwind v4 and scan the package's build output with `@source`:

```css
/* app.css */
@import "tailwindcss";
@import "@slackwater/react/styles.css";
@source "../node_modules/@slackwater/react/dist";
```

Adjust the `@source` path so it points at `node_modules/@slackwater/react/dist` from your stylesheet.

### Theme Variables

The theme is dark only, after the Slackwater app. Every color is a `--sw-*` variable on `:root`; override any of them to retheme the components:

```css
:root {
  --sw-canvas: #05122a; /* the page */
  --sw-foam: #e4f0e4; /* text; secondary text is foam at an opacity */
  --sw-go: #88b868; /* slack, the selected schedule row */
  --sw-graph-line: #38bdf8; /* the curve */
  --sw-graph-high: #2dd4bf; /* tide highs and rising water */
  --sw-graph-low: #fbbf24; /* tide lows, falling water, below datum */
  --sw-flood: #4a9fd8;
  --sw-ebb: #e8a33d;
}
```

See `styles.css` for the full set, including the sun, card, map, and type variables. The speed and tide-rate ramp is fixed, the same as the app's.

## License

MIT
