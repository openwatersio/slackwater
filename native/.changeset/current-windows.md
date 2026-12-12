---
"@slackwater/native": major
_:
  pr: 549
---

Current windows now use full speed. When a rotary current’s signed velocity crosses zero, the engines report slack only if the full speed also reaches zero. Use `currentWindows` for each low-speed interval and its `slackTimes`. In Swift, use `axisEventsForReduction(from:to:)` when sharing a reference scan across subordinate stations.
