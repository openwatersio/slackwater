---
"@slackwater/native": minor
_:
  pr: 432
---

Add the separate `SlackwaterIWLS` Swift product to fetch Canadian Hydrographic Service predictions on the device. Use [`station(code:series:)`](https://github.com/openwatersio/slackwater/pull/621) to look up a station by its five-digit public code. The client [spaces requests and retries responses with a zero-byte body](https://github.com/openwatersio/slackwater/pull/451).
