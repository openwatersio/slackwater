---
"slackwater": patch
"@slackwater/api": patch
"@slackwater/cli": patch
---

Say when the database has withdrawn a station instead of "not found". `findStation` and `findCurrentStation` throw a `StationWithdrawnError` with the database's `issues`, the API answers 410 with the same `issues` for the station and its predictions, and the CLI prints them. IDs the database never held are still 404 "not found", and redundant IDs that resolve to a replacement still do.
