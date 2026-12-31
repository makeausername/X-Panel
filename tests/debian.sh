#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]]
case "$1" in
  12) image=debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c ;;
  13) image=debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 ;;
  *) exit 1 ;;
esac
# No daemon socket, privileged mode, host installation or remote access.
docker run --rm -v "$PWD/deploy/stage:/stage:ro" "$image" bash -euc '
  bash /stage/setup.sh prepare
  bash /stage/setup.sh prepare
  docker --version
  docker compose version
  docker buildx version
  python3 -I -B /stage/install.py --help
  test ! -e /var/lib/xpstage-default
'
