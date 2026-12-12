---
"@slackwater/native": minor
_:
  pr: 531
---

Pass `definitions` to `Station`, `CurrentStation` or `fit` to add or override constituents. Invalid definitions throw `ConstituentDefinitionError` in Swift or `ConstituentDefinitionException` in Kotlin. Swift treats canonically equivalent Unicode names as the same key.
