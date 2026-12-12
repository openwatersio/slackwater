---
"@slackwater/native": major
_:
  pr: 569
---

Rebuild Kotlin consumers because `CurrentPoint.copy` changed. When copying a point with a new signed speed, supply the matching magnitude, direction and `magnitudeIsKnown` flag. In both engines set `magnitudeIsKnown` to `true` for a measured current speed with unknown direction to avoid a false bearing or slack.
