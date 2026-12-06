---
"@slackwater/api": minor
---

Tide station search, bounding-box, and full listings include each station's `astronomical_bounds`, its lowest and highest astronomical tide in meters above chart datum, as proximity listings and station lookups already did, so a list can rank stations by tide range without fetching each one. Stations the database has no bounds for leave the field out.
