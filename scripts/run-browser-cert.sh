#!/usr/bin/env bash
set -euo pipefail

RESULT_DIR="artifacts/browser-certification"
RESULT_FILE="$RESULT_DIR/RESULT.json"
mkdir -p "$RESULT_DIR"
# Invalidate any previous pass before dependency checks or an interrupted run.
printf '%s\n' '{"status":"running","passed":false}' > "$RESULT_FILE"
SOURCE_SHA="$(node scripts/browser-evidence.mjs source)"

if ! npm ls @playwright/test --depth=0 >/dev/null 2>&1; then
  cat > "$RESULT_FILE" <<'JSON'
{
  "status": "blocked",
  "passed": false,
  "reason": "Browser certification dependencies are not installed. Install @playwright/test and browser binaries, then re-run.",
  "blockerType": "external_dependency",
  "missing": "@playwright/test"
}
JSON
  echo "[Browser Cert] Missing @playwright/test. Wrote failing RESULT.json"
  exit 1
fi

# Force a fresh test server instead of silently reusing a different build.
if ! CI=true npx playwright test --config tests/browser-cert/playwright.config.ts; then
  cat > "$RESULT_FILE" <<'JSON'
{
  "status": "failed",
  "passed": false,
  "reason": "Playwright browser certification suite failed. Inspect artifacts/browser-certification/report."
}
JSON
  echo "[Browser Cert] Playwright suite failed. Wrote failing RESULT.json"
  exit 1
fi

if [[ -z "$SOURCE_SHA" || "$SOURCE_SHA" != "$(node scripts/browser-evidence.mjs source)" ]]; then
  SOURCE_SHA=""
  echo "[Browser Cert] Diagnostic run only. No stable clean local source to certify."
fi

cat > "$RESULT_FILE" <<JSON
{
  "status": "passed",
  "sourceSha": "$SOURCE_SHA",
  "passed": true,
  "suites": [
    "tests/browser-cert/specs/field-campaign.spec.ts",
    "tests/browser-cert/specs/public-guide.spec.ts",
    "tests/browser-cert/specs/offline-sync.spec.ts",
    "tests/browser-cert/specs/decision-alerts.spec.ts",
    "tests/browser-cert/specs/hidden-animal-sync.spec.ts",
    "tests/browser-cert/specs/service-worker-isolation.spec.ts"
  ],
  "executedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON

echo "[Browser Cert] Passed. Updated $RESULT_FILE"
