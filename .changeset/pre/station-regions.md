---
"@slackwater/api": patch
"@slackwater/cli": patch
"slackwater": patch
---

On upgrade or rollback, invalidate HTTP caches for station metadata, predictions and version responses, or use versioned URLs. Responses can stay fresh for an hour by default. Then change the React data source’s `cacheKey` to reflect the deployment. The API reports its version at `GET /tides/` by default and `GET /` under `slackwater serve`. To roll back, restore the previous build or run `npm ci` with its original manifests and lockfile. Downgrading the API or CLI alone can mix station databases. In station database 1.0.5-beta.20261224, former Tubuai IDs now resolve to the REFMAR gauge in French Polynesia (Pacific/Tahiti). Fontvieille is listed under Monaco.
