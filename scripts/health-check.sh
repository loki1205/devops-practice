#!/usr/bin/env bash
# Checks the app's liveness and readiness endpoints. Exit code 1 if either fails.
set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"

for path in /health /ready; do
  if curl -fsS --max-time 5 "$BASE_URL$path" > /dev/null; then
    echo "$(date '+%F %T') OK   $path"
  else
    echo "$(date '+%F %T') FAIL $path" >&2
    exit 1
  fi
done