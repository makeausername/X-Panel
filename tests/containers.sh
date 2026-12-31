#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && ! -e .local/compose.env ]]
node deploy/compose-env.mjs
stack=(docker compose -p "xp-ci-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}" --env-file .local/compose.env -f deploy/compose.yaml)
compose() { "${stack[@]}" "$@"; }
trap 'compose down --volumes --remove-orphans' EXIT
compose config --quiet
compose build panel
test "$(docker image inspect -f '{{.Config.User}}' x-panel-local:0.3)" = '10001:10001'
docker image inspect -f '{{.Id}}' x-panel-local:0.3
compose up -d --no-build
query() { compose exec -T db psql -v ON_ERROR_STOP=1 -U xpanel -Atc "$1"; }
ready() {
  for _ in {1..45}; do
    if curl -fsS --max-time 2 http://127.0.0.1:4290/health >/dev/null 2>&1 &&
       [[ "$(query "SELECT count(*) FROM nodes WHERE running AND reachable AND heartbeat > now()-interval '15 seconds' AND checked > now()-interval '15 seconds'")" == 1 ]]; then
      return
    fi
    sleep 2
  done
  compose ps -a
  return 1
}
ready
for route in / /admin /dashboard /pricing /api/public/site; do
  curl --max-time 5 -fsS "http://127.0.0.1:4290$route" -o /dev/null
done
query "UPDATE settings SET name='Restart check' WHERE id=1"
# Require both agents to report again after stopping the sandbox.
compose stop
compose start db
for _ in {1..30}; do
  if compose exec -T db pg_isready -U xpanel; then break; fi
  sleep 1
done
query 'UPDATE nodes SET running=false, reachable=false'
compose up -d --no-build
ready
test "$(query 'SELECT name FROM settings WHERE id=1')" = 'Restart check'
echo 'PASS container restart, database persistence and fresh agent reports'
