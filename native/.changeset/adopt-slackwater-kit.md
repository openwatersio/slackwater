---
"@slackwater/native": major
_:
  pr: 339
---

Swift apps upgrading from Neaps need the new major version. Use `.package(url: "https://github.com/openwatersio/slackwater.git", from: "2.0.0")`, select `.product(name: "SlackwaterKit", package: "slackwater")`, and replace `import Neaps` with `import SlackwaterKit`.
