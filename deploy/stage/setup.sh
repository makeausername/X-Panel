#!/usr/bin/env bash
# Run locally on the target host only. Never connect to a remote Docker context.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin
cd -- "$(dirname -- "$0")"
fail() { printf '%s\n' "$*" >&2; exit 1; }
if [[ ${1:-} == --help || $# == 0 ]]; then
  echo '检查 / Check: sudo bash deploy/stage/setup.sh check --site shop.test'
  echo '安装 / Install: sudo bash deploy/stage/setup.sh install --site shop.test'
  echo '状态 / Health: sudo bash deploy/stage/setup.sh status --site shop.test'
  echo '其他选项 / Optional: --instance NAME --portal HOST --admin HOST --api HOST'
  echo '仅明确授权的公网测试 / Public opt-in: --public --public-ip IPV4'
  exit 0
fi
[[ $EUID == 0 ]] || fail '请使用 sudo / Run with sudo'
[[ $(uname -m) == x86_64 ]] || fail '系统不受支持 / Require amd64'
source /etc/os-release
case "$ID-$VERSION_ID" in
  debian-12|debian-13) ;;
  *) fail "请使用 Debian 12/13 / Debian 12 or 13 required" ;;
esac
prepare() {
  export DEBIAN_FRONTEND=noninteractive
  local missing=() package
  for package in ca-certificates curl python3; do
    if ! dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q 'install ok installed'; then
      missing+=("$package")
    fi
  done
  if ((${#missing[@]})); then
    apt-get update -o APT::Update::Error-Mode=any
    apt-get install --no-install-recommends -y "${missing[@]}"
  fi
  # Leave a pre-existing host runtime under its operator's control.
  if command -v docker >/dev/null; then return; fi
  for package in podman-docker containerd runc docker.io docker-compose; do
    if dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q 'install ok installed'; then
      fail "请先核对已有组件 / Review existing package: $package"
    fi
  done
  local key=/etc/apt/keyrings/xpanel-docker.asc
  local source=/etc/apt/sources.list.d/xpanel-docker.list
  local hash=1500c1f56fa9e26b9b8f42452a553675796ade0807cdce11975eb98170b3a570
  local repo="deb [arch=amd64 signed-by=$key] https://download.docker.com/linux/debian $VERSION_CODENAME stable"
  local suffix="~debian.$VERSION_ID~$VERSION_CODENAME"
  if [[ ! -e $key ]]; then
    local tmp
    tmp=$(mktemp)
    curl -fsS --retry 3 --max-time 60 https://download.docker.com/linux/debian/gpg -o "$tmp"
    echo "$hash  $tmp" | sha256sum -c -
    install -Dm644 "$tmp" "$key"
    unlink "$tmp"
  fi
  echo "$hash  $key" | sha256sum -c -
  if [[ -e $source ]]; then
    [[ $(cat "$source") == "$repo" ]] || fail "软件源冲突 / Repository conflict"
  else
    printf '%s\n' "$repo" > "$source"
  fi
  apt-get update -o APT::Update::Error-Mode=any
  apt-get install --no-install-recommends -y \
    "docker-ce=5:29.10.2-1$suffix" "docker-ce-cli=5:29.10.2-1$suffix" \
    "containerd.io=2.4.3-1$suffix" "docker-buildx-plugin=0.39.1-1$suffix" \
    "docker-compose-plugin=5.8.1-1$suffix"
}
case "$1" in
  prepare) prepare; exit 0 ;;
  install)
    [[ " $* " == *" --site "* ]] || fail '请指定域名 / Missing --site'
    prepare ;;
  check|status) ;;
  *) fail '操作无效 / Expected check, prepare, install or status' ;;
esac
command -v python3 >/dev/null || fail '请先运行 prepare / Run prepare first'
exec python3 -I -B -u install.py "$@"
