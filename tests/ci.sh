#!/usr/bin/env bash
set -euo pipefail
umask 077
# Never reuse an interactive workspace or stale credentials.
[[ "${GITHUB_ACTIONS:-}" == true && ! -e .local/verify && ! -e .local/first-run-ci ]]
mkdir -p .local
export XP_FRESH_LABEL=ci
start() {
  mode=$1
  instance=$2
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
    local pid=$launcher
    launcher=
    if [[ -s .local/$instance/runner ]] && kill -0 "$pid" 2>/dev/null; then
      node deploy/stop.mjs "$mode"
      wait "$pid"
    else
      kill -TERM "$pid" 2>/dev/null || true
      wait "$pid" || true
    fi
  fi
}
trap stop EXIT
start --test verify
node tests/scenario.mjs
# Preserve the database across processes. Each suite gets its own API rate window.
stop
start --test verify
node tests/operations.mjs
stop
start --test verify
npm test
node tests/store.mjs
node tests/recovery.mjs
stop
python3 -B deploy/stage/runtime.py install
export XP_BOX="$PWD/.local/runtime/sing-box"
export XP_XRAY="$PWD/.local/runtime/xray"
go test -tags=nomsgpack -count=1 ./node -run TestCompanionConfig
start --test verify
node tests/business.mjs
stop
start --test verify
node tests/trading.mjs
node tests/scale.mjs
stop
unset XP_XRAY XP_BOX
start --fresh first-run-ci
node tests/onboarding.mjs
stop
