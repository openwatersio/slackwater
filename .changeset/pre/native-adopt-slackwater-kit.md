---
"@slackwater/native": major
_:
  pr: 339
---

Swift apps upgrading from Neaps should use `https://github.com/openwatersio/slackwater.git`. In SwiftPM, use `from: "2.0.0"` for stable releases or `exact:` with the tag’s version, omitting the leading `v`, to pin a beta. Select `.product(name: "SlackwaterKit", package: "slackwater")` and replace `import Neaps` with `import SlackwaterKit`.
