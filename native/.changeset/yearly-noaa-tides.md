---
"@slackwater/native": minor
_:
  pr: 597
---

For NOAA tide constants, pass `nodeCorrections: .schureman, nodal: .yearly` in Swift or `nodeCorrections = NodeCorrections.Schureman, nodal = NodalMethod.YEARLY` in Kotlin. Each UTC year uses its January 1 equilibrium arguments and July 2 corrections.
