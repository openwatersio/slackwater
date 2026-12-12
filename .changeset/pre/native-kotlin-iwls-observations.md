---
"@slackwater/native": minor
_:
  pr: 624
---

Kotlin’s IWLS client resolves five-digit station codes with `station(code, series)` and fetches up to a week of observed water levels with `waterLevelObservations(stationId, window)`. Readings include `qcFlagCode` and requests share the prediction client’s pacing and retries.
