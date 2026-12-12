---
"@slackwater/native": major
_:
  pr: 339
---

Swift apps upgrading from Neaps need the new major version. Pin the first beta with `.package(url: "https://github.com/openwatersio/slackwater.git", exact: "2.0.0-beta.0")` or use `from: "2.0.0"` once stable. Select `.product(name: "SlackwaterKit", package: "slackwater")` and replace `import Neaps` with `import SlackwaterKit`.
