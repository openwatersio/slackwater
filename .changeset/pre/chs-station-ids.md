---
"slackwater": patch
"@slackwater/api": patch
"@slackwater/cli": patch
---

Read station database 1.0.5-beta.20261213. Canadian Hydrographic Service stations are now `chs/<code>`, such as `chs/07527` for Active Pass, and listings show those IDs. A station's former ID, such as `chs-active-pass`, still finds it: `findStation`, `findCurrentStation`, the API's `/stations/:id` and `/currents/stations/:id` routes and the CLI's `-s` all resolve it to the station it became. The API's `/tides/stations/:source/:id/extremes` and `/timeline` refuse a station they can't predict, 451 for CHS and 404 for one with no model, instead of answering with a flat zero tide.
