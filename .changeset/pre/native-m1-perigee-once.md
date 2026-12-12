---
"@slackwater/native": major
_:
  pr: 552
---

Predictions with the M1 constituent no longer drift out of phase in the Swift and Kotlin engines. M1's nodal correction counted the lunar perigee twice. A caller's own M1 defined without the perigee in its argument keeps the formula as written. Refit any M1 phase fitted with an earlier engine.
