#!/usr/bin/env bash
set -euo pipefail
if [[ -s "$RUNNER_TEMP/version.patch" ]]; then
  # Undo only the reader workaround in the disposable Actions checkout.
  if [[ -s "$RUNNER_TEMP/reader.patch" ]]; then
    git apply --reverse "$RUNNER_TEMP/reader.patch"
  fi
  git apply "$RUNNER_TEMP/version.patch"
fi
