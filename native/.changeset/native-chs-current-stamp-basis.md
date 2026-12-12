---
"@slackwater/native": major
_:
  pr: 537
---

`ChsCurrentFit.stamp` in Swift and `ChsCurrentFit.STAMP` in Kotlin also change when the catalog changes a basis line's speed, argument or nodal members, and this release changes them because M3 is in the basis. Treat CHS current fits saved under an earlier stamp as unfitted and fit them again.
