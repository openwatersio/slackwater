---
"@slackwater/engine": patch
"slackwater": patch
"@slackwater/api": patch
"@slackwater/cli": patch
"@slackwater/native": patch
---

TypeScript and Kotlin now find each slack once. A slack close to midnight UTC could be listed twice or left out, and a current that reverses only briefly could lose both of its slacks. Slack times can move by a second or so, and by more where the current barely reaches zero. Swift already worked this way. A reversal whose speed turns more than once between two of the search's sample points can still be missed ([#362](https://github.com/openwatersio/slackwater/issues/362)).
