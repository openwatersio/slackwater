---
"@slackwater/engine": minor
---

Add `fitVersion`, raised when a release moves what `fit` or `selectConstituents` returns past the tolerances its test fixture records, or is meant to change fits, so code that stores fits can tell when to refit without refitting on every release. This release moves results at about 1e-12 of the levels' scale and keeps version 1.
