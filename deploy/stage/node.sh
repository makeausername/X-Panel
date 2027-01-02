#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
fail(){ echo "$*" >&2; exit 1; }
[[ $EUID = 0 && $# = 5 ]] || fail '用法 / Usage: sudo bash node.sh validate|build|start|reenroll|status EDGE API PORTAL REV'
export XP_EDGE_HOST="$2" XP_API="$3" XP_PORTAL="$4" XP_REV="$5" XP_HOME=/var/lib/xp-edge-test
[[ "$XP_REV" =~ ^[0-9a-f]{40}$ ]] || fail '提交号无效 / Invalid commit'
unset DOCKER_CONTEXT DOCKER_HOST
python3 -B - "$2" "$3" "$4" <<'PY'
from install import domain
import sys
if len(set(sys.argv[1:])) != 3 or not all(map(domain,sys.argv[1:])):
    sys.exit("域名错误 / Invalid domains")
PY
files=(-f node.yaml)
if [[ ${XP_NATIVE:-0} = 1 ]]; then
   python3 -B runtime.py check
   files+=(-f native.yaml)
fi
dc(){ docker compose --env-file /dev/null -p xp-edge-test "${files[@]}" "$@"; }
validate_gateway(){
   local image
   dc config --quiet
   image=$(dc config --images gateway)
   [[ "$image" =~ ^caddy:[^[:space:]]+@sha256:[a-f0-9]{64}$ ]] || fail '网关镜像未固定 / Unpinned gateway image'
   docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
     --user 10001:10001 --tmpfs /config --tmpfs /data -e XP_EDGE_HOST \
     -v "$PWD/NodeCaddyfile:/etc/caddy/Caddyfile:ro" "$image" \
     caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
}
case "$1" in
 validate)
   validate_gateway
   ;;
 build)
   validate_gateway
   dc build node
   if [[ ! -e "$XP_HOME" ]]; then
      mkdir -m700 "$XP_HOME"
      install -d -m700 -o 10001 -g 10001 "$XP_HOME"/{node,certs,config}
      printf '%s\n' "$2" "$3" "$4" > "$XP_HOME/hosts"
   fi
   ;;
 start|reenroll)
   cmp -s "$XP_HOME/hosts" <(printf '%s\n' "$2" "$3" "$4") || fail '域名变更 / Host mismatch'
   if [[ "$1" = reenroll || ( ! -s "$XP_HOME/node/identity" && ! -s "$XP_HOME/node/enroll" ) ]]; then
     [[ ! -t 0 ]] || fail '请通过标准输入提供注册码 / Supply enrollment on stdin'
     python3 -B -c 'import os,re,sys,tempfile
v=sys.stdin.read(128).strip()
if not re.fullmatch("[0-9a-f]{64}",v):sys.exit("Invalid code / 注册码无效")
folder="/var/lib/xp-edge-test/node"
with tempfile.NamedTemporaryFile(dir=folder,mode="w",delete=False) as f:
    os.fchown(f.fileno(),10001,10001)
    f.write(v)
os.replace(f.name,folder+("/replace" if sys.argv[1]=="reenroll" else "/enroll"))' "$1"
     if [[ "$1" = reenroll ]]; then
       dc up -d --no-build --force-recreate node
     fi
   fi
   dc up -d --no-build
   ;;
 status)
   dc ps
   curl --fail --silent --show-error --max-time 8 "https://$2/health" >/dev/null
   echo 'HTTPS 正常 / HTTPS ready'
   ;;
 *) fail '命令无效 / Invalid command';;
esac
