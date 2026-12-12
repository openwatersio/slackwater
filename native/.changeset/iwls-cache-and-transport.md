---
"@slackwater/native": minor
_:
  pr: 460
---

Keep incomplete IWLS weeks out of permanent caches, remember empty weeks for a day, and fetch on the fitting recipe’s sample grid. Bound Android request resources and retry truncated transfers.

Move Swift chunk persistence and fetch-through caching into `SlackwaterIWLS`. Applications configure the cache directory and request cleanup.
