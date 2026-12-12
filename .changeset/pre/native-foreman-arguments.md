---
"@slackwater/native": patch
_:
  pr: 580
---

For t_tide’s Sa, S1 and OQ2, use the [Kartverket variants](https://github.com/openwatersio/slackwater/pull/340) `SA_KV`, `S1_KV` and `OQ2_KV` respectively. The catalog now recognizes Kartverket’s `ALP1` and `BET1` too. Foreman predictions reject the catalog’s Sa, S1 and OQ2 even under aliases, equivalent compounds or whole-turn phase shifts. For H1 and H2, use `alpha2` and `M(KS)2` unless you supply your own definitions.
