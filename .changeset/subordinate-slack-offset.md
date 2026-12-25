---
"@slackwater/engine": patch
"slackwater": patch
"@slackwater/api": patch
"@slackwater/cli": patch
"@slackwater/native": patch
---

TypeScript and Swift no longer give a subordinate current station's slack the wrong time near the end of a query. A slack is adjusted by one of two offsets, depending on whether flood or ebb follows it. When the following maximum was on a UTC day after the query, the flood offset was used even if ebb came next, which put some slacks hours out. Kotlin already looked far enough ahead.
