#!/usr/bin/env bash
# Creates the extractor's Python environment with the headless browser (Playwright + Chromium),
# which reads pages whose player is built by JavaScript. The extractor still works without it,
# using system python3, but those pages then fail.
set -euo pipefail
cd "$(dirname "$0")"

PYTHON="${PYTHON:-python3}"
if [ ! -x .venv/bin/python ]; then
  "$PYTHON" -m venv .venv
fi
.venv/bin/python -m pip install --quiet --upgrade pip
.venv/bin/python -m pip install --quiet playwright
.venv/bin/python -m playwright install chromium
echo "Extractor ready. Set DOWNLOADER_PYTHON=extractor/.venv/bin/python in .env."
