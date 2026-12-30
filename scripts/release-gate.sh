#!/usr/bin/env bash
set -euo pipefail

SOURCE_SHA="$(node scripts/browser-evidence.mjs verify)"
printf "[Gate] Running runtime/API checks...\n"
npm run check >/dev/null
npm run build >/dev/null
npm run test:cert >/dev/null

# Reject changes to source or evidence during the gate itself.
node scripts/browser-evidence.mjs verify "$SOURCE_SHA" >/dev/null
printf "[Gate] Release gate passed for %s.\n" "$SOURCE_SHA"
