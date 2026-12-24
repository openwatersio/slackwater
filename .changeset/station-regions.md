---
"@slackwater/api": patch
"@slackwater/cli": patch
"slackwater": patch
---

Refresh cached station metadata and predictions together on upgrade or rollback. If you use a React data source, include the API version from `GET /` or your local database version in its explicit `cacheKey`. In station database 1.0.5-beta.20261224, former Tubuai IDs now resolve to the REFMAR gauge in French Polynesia (Pacific/Tahiti). Fontvieille is listed under Monaco.
