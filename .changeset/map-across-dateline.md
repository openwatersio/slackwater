---
"@slackwater/react": patch
---

`StationsMap` lists only the stations in view when the map crosses the dateline, instead of every station in that latitude band around the world. Injected data sources receive these views as a `bbox` whose west longitude is greater than its east longitude.
