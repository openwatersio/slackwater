#!/usr/bin/env bash
set -euo pipefail
if [[ -s "$RUNNER_TEMP/version.patch" ]]; then
  git apply "$RUNNER_TEMP/version.patch"
fi
