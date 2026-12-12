---
"@slackwater/react": minor
---

Show each station's credit wherever its predictions appear. `<NearbyStations>` and `<StationSearch>` print the distinct credits of the stations they show once under the cards, `<TideConditions>` prints its station's credit under the widget (pass `attribution` with the data props), and `<StationsMap>` includes the selected station and other visible stations in its attribution control. `<StationCredits>` does the same for cards you lay out yourself. `StationSummary` carries `attribution` and `license`, with the new `StationLicense` type.
