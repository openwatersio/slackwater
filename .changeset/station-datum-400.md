---
"@slackwater/api": patch
---

Asking for a datum the station has no level for, such as `datum=MLLW` at Fort Wadsworth, now answers 400 with the engine's message instead of 500. This covers `/tides/stations/:source/:id/extremes` and `/timeline`, and the position-based `/tides/extremes` and `/tides/timeline` for the nearest station. All four answer `{ message, errors }` with the `datum` path, as for other invalid parameters.
