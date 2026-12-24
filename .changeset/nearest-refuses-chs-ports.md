---
"slackwater": major
"@slackwater/api": major
"@slackwater/cli": major
---

Tide predictions by position no longer answer for a different place when the nearest port is a Canadian Hydrographic Service one, whose terms don't allow its predictions to be redistributed. A station Slackwater can predict still answers when there is one within 2 km of that port. Otherwise `nearestStation` returns the CHS port, and its prediction methods, along with `getExtremesPrediction`, `getTimelinePrediction` and `getWaterLevelAtTime`, throw the reason. The API's `/tides/extremes` and `/tides/timeline` return 451, and the CLI's `extremes` and `timeline` fail with `--near` and `--ip`, each with a link to the official CHS predictions. Before, they answered for the nearest station with a model, however far away it was. Code that calls `nearestStation` can check the result with `hasTideModel`.
