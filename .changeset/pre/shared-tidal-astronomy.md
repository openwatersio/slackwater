---
"@slackwater/cli": patch
"@slackwater/engine": patch
"@slackwater/react": patch
---

Use Almanac for the astronomical arguments behind tide and current predictions. The engine continues to export `astro(date)`. Its argument rates are finite at J2000 noon. An invalid Date now throws a RangeError.
