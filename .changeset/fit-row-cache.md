---
"@slackwater/engine": minor
---

Add the `rowCacheBytes` fit option: how much memory a fit may keep its design rows in between passes, outside JavaScript's heap. Robust fits, fits with intervals (`selectConstituents` among them) and large fits keep up to 256 MiB by default, so a 19-year robust selection now peaks near 700 MB where it took about 220 MB; set it to 0 to keep none, at two to three times the time.
