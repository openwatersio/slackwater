---
"@slackwater/native": major
_:
  pr: 549
---

Pass both samples and events to `currentWindows` to find low-speed windows and their `slackTimes`. Windows use full speed. At a rotary current’s major-axis crossing, the engines report slack only if the minor-axis speed is below 1e-7 kn in magnitude. In Swift, use `axisEventsForReduction(from:to:)` when sharing a reference scan across subordinate stations.
