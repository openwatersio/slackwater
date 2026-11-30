---
"@slackwater/engine": minor
"@slackwater/api": patch
"@slackwater/cli": patch
"slackwater": patch
---

Use the constituent definitions and nodal corrections supplied on tide and current station records. The NOAA and Kartverket defaults take effect in Slackwater, the API and CLI with the pinned database prerelease. Records without this metadata still use IHO, and callers can override the correction set.

Prediction throws if a supplied reference does not match the subordinate station's reference ID. Foreman rejects source definitions that reproduce the catalog's incompatible Sa, S1 or OQ2 arguments, including equivalent compounds and full-turn phase offsets.
