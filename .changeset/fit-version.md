---
"@slackwater/engine": minor
---

Add `fitVersion`, raised when a release moves what `fit` or `selectConstituents` returns, or the levels and extremes predicted from fitted constants, past the tolerances its test fixture records, or is meant to change them, so code that stores fits and scores from them can tell when to refit without refitting on every release. This release moves results at about 1e-12 of the levels' scale and keeps version 1.
