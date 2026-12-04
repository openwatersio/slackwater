---
"@slackwater/react": minor
---

`TideScrubber` takes `live`, gauge readings in the timeline's units and datum. They draw as a white line behind now, in front of the prediction while the reader is on them, and the lead, the riding dot and the scale read them ahead of the prediction. The dot is blue on live readings and white on the prediction. Without `live` the strip is unchanged.

A tide or current strip whose host moves `now` forward keeps a reader who is resting at now on it, as a strip with its own clock already does on a return to the page.
