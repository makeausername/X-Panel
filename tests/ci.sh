#!/usr/bin/env bash
set -euo pipefail
umask 077
# Never reuse an interactive workspace or stale credentials.
[[ "${GITHUB_ACTIONS:-}" == true && ! -e .local/verify && ! -e .local/first-run-ci ]]
mkdir -p .local
export XP_FRESH_LABEL=ci
start() {
  mode=$1
  node deploy/preflight.mjs "$mode"
  node deploy/local.mjs "$mode" >.local/launcher.log 2>&1 &
  launcher=$!
  for _ in {1..180}; do
    if ! kill -0 "$launcher" 2>/dev/null; then
      echo "Launcher exited during $mode"
      grep -E '^(Database error|server stopped|node stopped|probe stopped|# xpanel.local|[a-z]+/[a-z_]+\.go:)' .local/launcher.log || true
      return 1
    fi
    if [[ -s .local/$2/runner ]] && node deploy/preflight.mjs "$mode" --running >/dev/null; then return; fi
    sleep 1
  done
  echo "Timed out waiting for $mode"
  return 1
}
stop() {
  if [[ -n "${launcher:-}" ]]; then
    kill -TERM "$launcher" 2>/dev/null || true
    wait "$launcher"
    launcher=
  fi
}
trap stop EXIT
start --test verify
npm run test:api
npm test
node tests/store.mjs
node tests/recovery.mjs
stop
start --fresh first-run-ci
node tests/onboarding.mjs
stop
