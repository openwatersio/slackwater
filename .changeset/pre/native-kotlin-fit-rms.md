---
"@slackwater/native": patch
_:
  pr: 525
---

Kotlin’s harmonic fit uses `hypot` to avoid overflow from squaring large residuals when calculating RMS error.
