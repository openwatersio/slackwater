---
"@slackwater/native": patch
_:
  pr: 569
---

Set `magnitudeIsKnown` to `true` for a measured current speed with unknown direction to avoid a false bearing or slack. Rebuild Kotlin consumers compiled against an earlier artifact. When using `CurrentPoint.copy` to change signed speed, also supply the matching magnitude, direction and flag.
