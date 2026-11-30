---
"@slackwater/engine": patch
---

Fit long records several times faster. A 19-year hourly fit of about 300 constituents with `robust` and `confidence` takes about a fifth of the time it did with the default `rowCacheBytes`, and a seventh with 512 MiB. Its constants agreed with the earlier ones to about 1e-11 of the levels' scale in every case measured; that is a measurement, not a bound. A large plain fit whose columns are near dependent takes about a tenth longer, since the faster solver is tried first.
