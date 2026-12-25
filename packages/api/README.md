# @slackwater/api

HTTP API for tide and current predictions, built on [Slackwater](https://openwaters.io/tides/slackwater/). A hosted instance runs at [api.openwaters.io/tides](https://api.openwaters.io/tides/).

See the [Tides API reference](https://openwaters.io/api/tides/) and [Currents API reference](https://openwaters.io/api/currents/) for hosted endpoints, parameters, and request examples.

## Installation

```bash
npm install @slackwater/api@beta
```

## Usage

### As a standalone server

```typescript
import { createApp } from "@slackwater/api";

const app = createApp();

app.listen(3000, () => {
  console.log("Server listening on port 3000");
});
```

### As an Express middleware

```typescript
import { createApp } from "@slackwater/api";
import express from "express";

const mainApp = express();

// Mount the API at a specific path: /api/tides/... and /api/currents/...
mainApp.use("/api", createApp());

mainApp.listen(3000, () => {
  console.log("Server listening on port 3000");
});
```

`createApp` mounts the tide routes at `prefix` (default `/tides`) and the current routes at `currentsPrefix` (default `/currents`). `currentsPrefix` must not equal or contain `prefix`, since the current routes are mounted first:

```typescript
createApp({ prefix: "/", currentsPrefix: "/currents" }); // /extremes, /stations, ... and /currents/events, ...
```

### As routers

`createApp`, `createRoutes`, and `createCurrentRoutes` are synchronous, and the station database loads on the first request. `loadOpenapi()` and `loadCurrentsOpenapi()` resolve to each route group's OpenAPI document, with the `Openapi` and `CurrentsOpenapi` types for it.

`createRoutes()` returns the tide routes and `createCurrentRoutes()` the current routes, each with its own `/` and `/openapi.json`. Mount them wherever you like:

```typescript
import { createRoutes, createCurrentRoutes } from "@slackwater/api";
import express from "express";

const app = express();
app.use("/api/tides", createRoutes());
app.use("/api/currents", createCurrentRoutes());
```

## API Endpoints

### GET /tides/extremes

Get high and low tide predictions for the nearest station to given coordinates.

When the nearest port is a Canadian Hydrographic Service one, whose terms don't allow its predictions to be redistributed, the answer comes from a station that can be predicted within 2 km of that port. If there is none, the response is **451** with a link to the official CHS predictions.

**Query Parameters:**

- `latitude` (required): Latitude (-90 to 90)
- `longitude` (required): Longitude (-180 to 180)
- `start` (required): Start date/time in ISO 8601 format
- `end` (required): End date/time in ISO 8601 format
- `datum` (optional): Vertical datum. Defaults to the nearest station’s chart datum when available. Otherwise, heights are relative to mean sea level and the response omits `datum`. Requesting a datum the station lacks returns 400 with an `errors` entry for `datum`.
- `units` (optional): Units for water levels (meters or feet, defaults to meters)

**Example:**

```bash
curl "http://localhost:3000/tides/extremes?latitude=26.772&longitude=-80.05&start=2025-12-17T00:00:00Z&end=2025-12-18T00:00:00Z&datum=MLLW&units=feet"
```

### GET /tides/timeline

Get water level predictions at regular intervals for the nearest station. It picks the station, and returns 451, as `/extremes` does.

**Query Parameters:** Same as `/extremes`

**Example:**

```bash
curl "http://localhost:3000/tides/timeline?latitude=26.772&longitude=-80.05&start=2025-12-17T00:00:00Z&end=2025-12-18T00:00:00Z"
```

### GET /tides/stations

Search stations or find them near a location.

**Query Parameters:**

- `query` (optional): Full-text search (name, ID, or location)
- `latitude` (optional): Latitude for proximity search
- `longitude` (optional): Longitude for proximity search
- `maxResults` (optional): Maximum number of stations to return (1-100, defaults to 10)
- `maxDistance` (optional): Maximum search radius for proximity search
- `bbox` (optional): Bounding box in `west,south,east,north` order, with longitudes in -180..180 and latitudes in -90..90. When west is greater than east, the box crosses the dateline and includes stations on both sides of 180°. South must be less than or equal to north.

**Examples:**

```bash
# Search stations by text
curl "http://localhost:3000/tides/stations?query=miami"

# Find stations near coordinates
curl "http://localhost:3000/tides/stations?latitude=26.772&longitude=-80.05&maxResults=5"

# Find stations within a specific distance
curl "http://localhost:3000/tides/stations?latitude=26.772&longitude=-80.05&maxDistance=100"

# Find stations on both sides of the dateline
curl "http://localhost:3000/tides/stations?bbox=170,50,-170,70"
```

Every listing mode excludes tide stations without a prediction model. Identity-only Canadian Hydrographic Service ports remain available through direct station lookups, with the reason their predictions cannot be served. Tide station records and listings also carry:

- `predictions`: whether this API can serve predictions for the station
- `unavailable`: why not, when `predictions` is `false`
- `attribution`: the credit to include wherever the station's data is shown
- `license`: the station data's license (`type`, `commercial_use`, `url`, and sometimes `notes`). A commercial product must leave out stations marked `commercial_use: false`, the TICON records under CC BY-NC 4.0
- `astronomical_bounds`: the lowest and highest astronomical tide (`lat`, `hat`) in meters above the station's chart datum, from `@slackwater/database`. `hat - lat` is the station's tide range, for ranking a list by it. A subordinate station's bounds are its reference's reduced through its height offsets, the floor and ceiling of its predictions. Absent when the database has no bounds for the station

### GET /tides/stations/:source/:id

Get a tide station by ID, with the same `predictions` and `unavailable`. A former ID the database has renamed is a single path segment and answers with the current record: `/tides/stations/chs-campbell-river` returns `chs/08074`.

These prefixed station and prediction routes resolve a redundant tide ID to its accepted replacement when it has a prediction model and preserves commercial-use permission. Station, timeline and extremes responses carry the replacement's canonical `id`, source, license and attribution. Its chart datum and default height reference apply; use the response's `datum` and station metadata when storing predictions. Direct lookups of noncommercial records remain available. Bare provider IDs accepted by the SDK and CLI need their source prefix over HTTP; only former IDs the database has renamed use a single path segment. A database rollback can make newly introduced canonical IDs unavailable; a server serving saved IDs must retain a database release that contains those records.

### GET /tides/stations/:source/:id/extremes

Get extremes prediction for a specific station. The station ID is two path segments, with its slash left unencoded: `/tides/stations/noaa/8722588/extremes`. A station whose predictions can't be served is refused: 451 for CHS, whose terms forbid redistribution, and 404 for a station with no model.

A station the database has withdrawn is answered with **410** here, on its `/timeline` and on `/tides/stations/:source/:id`, and by the current station routes. `reason` is the database's category for the withdrawal, such as `range` or `duplicate`, `issues` lists its findings about the record, and `redundant` is the ID of the station that replaces it, if there is one. A redundant station that resolves to a replacement is still served. An ID the database has never held is 404.

**Path Parameters:**

- `source` (required): The station's source, such as `noaa`
- `id` (required): The station's ID within that source, such as `8722588`

**Query Parameters:**

- `start` (optional): Start date/time in ISO 8601 format, defaults to now
- `end` (optional): End date/time in ISO 8601 format, defaults to 7 days from now
- `datum` (optional): Vertical datum, defaults to the station's chart datum when its `datums` include it. A station whose `datums` don't, such as `noaa/8519024` (chart datum `STND`, no datums), gives heights about mean sea level, and its response has no `datum`. A datum the station has no level for, such as `datum=MLLW` there, gives 400 with an `errors` entry for `datum`.
- `units` (optional): Units for water levels, `meters` (default) or `feet`

**Example:**

```bash
curl "http://localhost:3000/tides/stations/noaa/8722588/extremes?start=2025-12-17T00:00:00Z&end=2025-12-18T00:00:00Z"
```

### GET /tides/stations/:source/:id/timeline

Get timeline prediction for a specific station.

**Parameters:** Same as `/tides/stations/:source/:id/extremes`

### GET /tides/openapi.json

Get the OpenAPI 3.0 specification for this API.

## Tidal Current Endpoints

Current predictions are a sibling route group, served at `/currents/...` next to `/tides/...`, with their own OpenAPI document at `/currents/openapi.json`. Speeds are signed knots along the station's flood axis: positive is flood, negative is ebb.

### GET /currents/events

Get slack water, maximum flood, and maximum ebb for the nearest current station.

**Query Parameters:**

- `latitude` (required): Latitude (-90 to 90)
- `longitude` (required): Longitude (-180 to 180)
- `start` (optional): Start date/time in ISO 8601 format, defaults to now
- `end` (optional): End date/time in ISO 8601 format, defaults to 7 days after `start`. At most 366 days after `start`.

**Example:**

```bash
curl "http://localhost:3000/currents/events?latitude=48.406&longitude=-122.643&start=2026-06-01T00:00:00Z&end=2026-06-02T00:00:00Z"
```

```json
{
  "units": "knots",
  "floodDirection": 101.5,
  "ebbDirection": 281.5,
  "station": {
    "id": "noaa/PUG1701",
    "name": "Deception Pass (Narrows)",
    "bins": [{ "id": "noaa/PUG1701" }],
    "predictions": true
  },
  "distance": 0.02,
  "events": [
    { "time": "2026-06-01T00:03:54.936Z", "speed": 0.00005, "kind": "slack" },
    { "time": "2026-06-01T03:34:24.114Z", "speed": -5.22, "kind": "maxEbb", "direction": 281.5 }
  ]
}
```

`station` is the full station record, shortened here. `kind` is `slack`, `maxFlood`, `maxEbb`, `minFlood`, or `minEbb`. The minimum kinds identify same-sign lulls; only the maximum kinds belong in peak rankings. `direction` is in degrees true and is absent for slack, and for stations that don't publish that direction. `distance` is in kilometers.

### GET /currents/timeline

Get current samples every 10 minutes for the nearest current station. Returns `timeline: [{ time, hour, speed, magnitude, direction?, magnitudeIsKnown? }]` in place of `events`. `speed` is signed major-axis velocity; `magnitude` is nonnegative knots and `direction` is degrees true when known. Direction is absent at zero magnitude or when its bearing is unknown. `magnitudeIsKnown` identifies independently known full speed, including rotary predictions without a bearing; clients must preserve it and use a compatible engine when interpreting the samples. Without minor-axis station data, magnitude is absolute speed and direction is the published flood or ebb bearing. Flood and ebb extrema use the major axis. A slack event requires full speed to reach zero. A subordinate station's timeline is a curve drawn through its predicted events, not a harmonic sum.

**Query Parameters:** Same as `/currents/events`

### GET /currents/stations

Search current stations, find them near a location, or list all of them. Takes the same query parameters as `/tides/stations`.

Each station appears once, at its primary bin. As with `/tides/stations`, a location search returns full station records with `distance` and the other modes return summaries. Every mode includes stations whose predictions can't be served. Every current station also carries:

- `bins`: each depth bin of the station, primary first, e.g. `[{ "id": "noaa/EPT0003" }, { "id": "noaa/EPT0003@11", "bin": 11 }]`
- `predictions`: whether this API can serve predictions for the station
- `unavailable`: why not, when `predictions` is `false`
- `attribution` and `license`, as on `/tides/stations`

### GET /currents/stations/:source/:id

Get a current station by ID. An ID with no bin is the station's primary bin, the one NOAA predicts by default. Append `@N` to select bin N:

```bash
curl "http://localhost:3000/currents/stations/noaa/EPT0003"     # primary bin
curl "http://localhost:3000/currents/stations/noaa/EPT0003@11"  # bin 11
```

An unknown bin returns 404 with the bins that exist. Keep the slash between source and ID literal: `noaa%2FEPT0003` is not found. IDs without a source prefix, and former IDs such as `chs-active-pass` (now `chs/07527`), are a single path segment: `/currents/stations/chs-active-pass`.

### GET /currents/stations/:source/:id/events

### GET /currents/stations/:source/:id/timeline

Get events or a timeline for a specific station and bin. They take `start` and `end`.

Canadian Hydrographic Service stations are listed so clients can show them, but CHS terms don't allow its predictions to be redistributed. Their prediction endpoints return **451** with a link to the official CHS predictions. `/currents/events` and `/currents/timeline` use the nearest station even when it is a CHS station, and return its 451 instead of answering for a station farther away. They skip stations with no model. A station with no harmonic constituents or subordinate offsets returns **404**.

## Development

```bash
# Install dependencies
npm install

# Build
npm run build

# Run tests
npx vitest

# Run tests with coverage
npx vitest run --coverage
```

## License

MIT
