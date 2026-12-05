---
"@slackwater/react": patch
---

`TideScrubber` takes `liveReach`, how long past its newest reading a gauge speaks for. A source whose readings arrive later than the default, `LIVE_FRESH_MS`, passes a longer time, so the lead still reads the gauge at now.
