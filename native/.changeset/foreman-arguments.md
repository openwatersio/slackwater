---
"@slackwater/native": patch
_:
  pr: 580
---

Foreman predictions reject the catalog’s Sa, S1 and OQ2 arguments even when supplied as aliases, equivalent compounds or phases shifted by whole turns. For t_tide’s lines of those names, use the [Kartverket variants](https://github.com/openwatersio/slackwater/pull/340) `SA_KV`, `S1_KV` and `OQ2_KV` respectively. For t_tide’s H1 and H2, use `alpha2` and `M(KS)2` unless you supply your own definitions.
