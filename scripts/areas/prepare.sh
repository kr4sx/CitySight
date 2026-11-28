#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../.."
mkdir -p data/bangkok
# One writer across processes on the shared operator staging volume. Kernel releases on exit.
exec flock --exclusive --timeout 180 --conflict-exit-code 75 data/bangkok/.prepare.lock ./node_modules/.bin/tsx scripts/areas/prepare.ts "$@"
