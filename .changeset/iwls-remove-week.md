---
"@slackwater/native": minor
---

Swift: `IwlsChunkCache.remove(_:stationID:chunk:grid:)` forgets one cached week, so the next request fetches it again. A week with both endpoints is cached without an expiry even when samples are missing between them. Call this when such a gap makes a fit unusable, and CHS's later correction reaches the next attempt.
