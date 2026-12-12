---
"@slackwater/native": patch
_:
  pr: 596
---

Swift current stations give each slack the same time whatever window `events(from:to:)` or `slacks(from:to:)` searches, so a short search for a widget or complication agrees with a search over the whole day. A short search also finds a slack close to its end that it could miss before. A slack at midnight UTC is listed once, and a current that reverses for only a few minutes keeps both of its slacks, which a search spanning both could miss before. A reversal whose speed turns more than once between two of the search's sample points can still be missed ([#362](https://github.com/openwatersio/slackwater/issues/362)).
