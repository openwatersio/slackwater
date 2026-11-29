---
"@slackwater/engine": patch
---

Fit long records several times faster. A 19-year hourly fit of about 300 constituents with `robust` and `confidence` takes a fifth to a seventh of the time it did, and gives the same constants, within about 1e-12 of the levels' scale.
