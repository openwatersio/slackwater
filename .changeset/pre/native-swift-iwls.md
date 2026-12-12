---
"@slackwater/native": minor
_:
  pr: 432
---

Use the separate `SlackwaterIWLS` Swift product to fetch Canadian Hydrographic Service predictions on the device. Use [`station(code:series:)`](https://github.com/openwatersio/slackwater/pull/621) to look up a station by its five-digit public code. The client [spaces requests and retries HTTP 200 responses with empty bodies](https://github.com/openwatersio/slackwater/pull/451).
