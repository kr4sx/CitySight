#!/usr/bin/env bash
set -euo pipefail
cd /workspace/CitySight
export npm_config_cache="${TMPDIR:-/tmp}/citysight-npm-cache"
export NEXT_TELEMETRY_DISABLED=1
npm ci --no-fund --no-audit
npm ci --prefix ops/cloud --no-fund --no-audit
npm run typecheck
npm test
npm run build
