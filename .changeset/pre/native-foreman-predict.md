---
"@slackwater/native": minor
_:
  pr: 564
---

For t_tide or UTide constants, use `.foreman(latitude:)` in Swift or `NodeCorrections.Foreman(latitude)` in Kotlin. Foreman changes only the nodal corrections. Add 180° to imported O2 phases. For M7, compare the equilibrium arguments at the source fit’s reference time and add the difference (0° or 180°). If the reference time is unknown or the source used per-sample arguments, refit M7.
