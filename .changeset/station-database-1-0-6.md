---
"slackwater": patch
"@slackwater/api": patch
"@slackwater/cli": patch
---

Use the [station database](https://github.com/openwatersio/slackwater-database/releases/tag/v1.0.6-beta.20261226) made with this engine's corrected amplitude factors. Danish, Greenlandic and Faroese stations, and the German, Dutch and Hong Kong gauges whose clocks the database corrects, have newly fitted constants. Their heights usually change by about a millimetre.

Heights measured from chart datum, HAT, LAT or MLLW move at other stations too, usually by 1 to 5 mm. A few gauges move by centimetres because their datums now average a different period, such as `ticon/crms3169-crms3169-usa-crms` in Louisiana, whose heights rise by 29 mm. Stations from NOAA don't change.

`ticon/vaasa_vaskiluoto-134223-fin-fmi` in Finland is now listed. `ticon/crms0033-crms0033-usa-crms`, one of four gauges named Ponchatoula in Louisiana, is withdrawn because its tide is too small to predict.
