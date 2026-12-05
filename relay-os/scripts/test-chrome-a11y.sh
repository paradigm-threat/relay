#!/usr/bin/env bash
# Static + optional Playwright chrome a11y regressions.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"

echo "==> static check_chrome_a11y.py"
python3 "$ROOT/scripts/check_chrome_a11y.py"

PW_ROOT="$REPO/relay-client-web"
if [[ -d "$PW_ROOT/node_modules/@playwright/test" ]]; then
  echo "==> playwright clevos-chrome-a11y.spec.ts"
  cd "$PW_ROOT"
  npx playwright test --config playwright-clevos-chrome.config.ts
else
  echo "==> skip playwright (no relay-client-web/node_modules/@playwright/test)"
fi

echo "test-chrome-a11y: all ran OK"
