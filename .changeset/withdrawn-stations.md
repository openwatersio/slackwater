---
"slackwater": minor
"@slackwater/api": minor
"@slackwater/cli": patch
---

Say when the database has withdrawn a station, and why. `findStation` and `findCurrentStation` throw a `StationWithdrawnError` with the database's `reason`, `issues` and any `redundant` replacement, the API answers 410 with the same fields for the station and its predictions, and the CLI prints them. The message still starts with "Station not found". IDs the database never held are still 404 "not found", and redundant IDs that resolve to a replacement still do.
