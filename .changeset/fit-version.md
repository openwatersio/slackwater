---
"@slackwater/engine": minor
---

Add `fitVersion`, raised only when a release can change what `fit` or `selectConstituents` returns, so code that stores fits can tell when to refit without refitting on every release.
