---
"@slackwater/engine": minor
---

Report the exact fitted design's condition number and worst coefficient correlation, and let constituent selection apply a caller-chosen correlation bound to sparse records. Selection now refits until every retained constituent satisfies the requested SNR, even without a correlation bound; this selection change is reflected in the fit version.
