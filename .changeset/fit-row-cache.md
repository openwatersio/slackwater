---
"@slackwater/engine": minor
---

Add the `rowCacheBytes` fit option: how much memory a fit may keep its design rows in between passes, outside JavaScript's heap. Robust fits, fits with intervals and large fits keep up to 256 MiB by default; 0 keeps none.
