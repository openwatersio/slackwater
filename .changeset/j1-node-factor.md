---
"@slackwater/engine": patch
"@slackwater/native": patch
---

Refit saved models that were fitted with the default IHO corrections and include J1 or a line that takes its correction from J1: chi1, phi1, theta1, NJ1, KJ2, their aliases, or your own definitions with J1 as a member. The fitted amplitudes of the built-in lines are 7 to 10% too small for the corrected engine.

- In TypeScript, `fitVersion` is now 4. Swift and Kotlin have no equivalent, so check the names in any saved `fit` result.
- `ChsTideFit` includes J1 and has no stamp. Refit every saved model.
- `ChsCurrentFit` includes J1 too. Its stamp is now `46d5b8ac4338` and also tracks changes to each basis line's nodal formula. Refit models saved under an earlier stamp, and regenerate any bundled validation results tied to it.

J1's IHO amplitude factor was 8 to 11% too large, in predictions and fits, because the IHO list transposes two digits of its constant: 1.1029 for 1.0129. Predictions from published constants now give these lines the right size.
