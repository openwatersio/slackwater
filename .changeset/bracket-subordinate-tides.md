---
"@slackwater/native": patch
---

Swift and Kotlin tide heights and rates at subordinate stations no longer change with the window you ask for. Where high and low water are more than 15 hours apart, a request could hold one height flat (Swift only) or follow turns under 1 cm at the reference station instead of the tides themselves, by up to 0.22 m at the stations in the database. Prepared `SubordinateTideCurve` heights are fixed too. TypeScript was already correct at those stations.
