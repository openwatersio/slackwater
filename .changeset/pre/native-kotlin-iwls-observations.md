---
"@slackwater/native": major
_:
  pr: 624
---

Rebuild consumers of Kotlin’s `IwlsStation`. Java callers must pass the station code as the sixth constructor argument, or `null` if unknown. Use `station(code, series)` to look up a five-digit code and `waterLevelObservations(stationId, window)` for up to a week of readings with `qcFlagCode`. Both calls share the prediction client’s pacing and retries.
