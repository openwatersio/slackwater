---
"@slackwater/native": minor
_:
  pr: 460
---

Fetch IWLS samples on the fitting recipe’s grid. Permanent caching requires both weekly endpoints but allows interior gaps. Empty weeks expire after 24 hours. Android bounds request resources and retries potentially truncated transfers.

Move Swift chunk persistence and fetch-through caching into `SlackwaterIWLS`. Applications configure the cache directory and request cleanup.
