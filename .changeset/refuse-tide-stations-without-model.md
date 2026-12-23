---
"slackwater": patch
"@slackwater/cli": patch
---

`findStation` returns a tide station without a model, such as a CHS port, with prediction methods that throw the reason instead of predicting a flat zero tide, as `findCurrentStation` already does for current stations. `slackwater extremes -s chs/08074` and `slackwater timeline -s chs/08074` now print that reason and exit with an error.
