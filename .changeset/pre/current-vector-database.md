---
"@slackwater/engine": patch
"slackwater": patch
"@slackwater/api": patch
"@slackwater/cli": patch
---

Predict magnitude and rotating direction for NOAA harmonic current stations using their published minor-axis data. Station lookups, API timelines, and CLI JSON include the vector predictions automatically. Signed speed and flood/ebb extrema still use the major axis.

The CLI applies slack-window thresholds to full current speed. The current-station API schema documents both axes.
