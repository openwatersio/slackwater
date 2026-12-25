---
"slackwater": patch
"@slackwater/api": patch
---

`stationsNear` leaves out tide stations with no model, such as CHS ports. `nearestStation` and the predictions that use it skip a station that merely lacks constituents instead of returning a flat zero tide; CHS ports have their own rule, described separately. `findStation` still finds all of them by id. The `/tides/stations` listing by coordinates no longer includes them.
