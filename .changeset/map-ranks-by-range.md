---
"@slackwater/react": patch
---

When stations share a pin's cell on `StationsMap`, a harmonic station still wins over a subordinate, and between two of the same type the one with the larger tide range now wins, read from the listing's `astronomical_bounds`. Current stations and tide stations listed without bounds come after those with a range, then by station ID as before. Within each label layer (names, gauge readings, and other readings), labels that would overlap give way in the same order. An older `@slackwater/api` or an injected data source that leaves the field out keeps the order by ID.
