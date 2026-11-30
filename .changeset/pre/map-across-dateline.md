---
"@slackwater/react": patch
---

`StationsMap` lists only the stations in view when the map crosses the dateline, instead of every station in that latitude band around the world. These views send one `bbox` whose west longitude is greater than its east longitude. `@slackwater/api` lists both sides of such a box from 1.0.0-beta.4; an older self-hosted API, or an injected data source that assumes west ≤ east, returns no stations for it, so update those before this client.
