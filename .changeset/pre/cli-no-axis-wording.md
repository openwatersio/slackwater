---
"@slackwater/cli": patch
---

`slackwater currents` text output drops the word "axis", as the Slackwater app does. Events and timeline rows say Slack instead of Axis slack, and the header no longer ends in "major-axis speed". `currents slack` and the help for `--threshold` now label the limit as full current speed in knots. JSON output is unchanged.
