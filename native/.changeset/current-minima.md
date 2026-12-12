---
"@slackwater/native": major
_:
  pr: 527
---

Handle `minFlood` and `minEbb` in Swift and `MIN_FLOOD` and `MIN_EBB` in Kotlin when switching over current events and reading states. These mark lulls without a reversal. `maxima` now returns only peaks. Use `events` to keep the lulls when drawing a curve.
