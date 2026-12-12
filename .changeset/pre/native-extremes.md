---
"@slackwater/native": patch
_:
  pr: 448
---

Tide turns and current maxima at harmonic stations now agree across short and long searches. The engines [filter shallow turns](https://github.com/openwatersio/slackwater/pull/366) and [retain turns at midnight UTC](https://github.com/openwatersio/slackwater/pull/449). Highs and lows can still repeat after more than 32 days of sub-threshold turns. Subordinate curves use raw reference turns when filtered turns leave chart edges flat. Swift also refreshes nodal corrections on timelines with steps longer than one day.
