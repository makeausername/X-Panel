#!/usr/bin/env bash
# No application database is ever a restore target.
set -euo pipefail
umask 077
unset DOCKER_HOST DOCKER_CONTEXT
[[ $EUID = 0 && $# = 4 ]] || { echo '用法 / Usage: drill.sh save|verify INSTANCE IMAGE DIRECTORY' >&2; exit 1; }
[[ $2 =~ ^[a-z][a-z0-9-]{0,24}$ && $4 =~ ^/var/lib/xp-drill-[a-z0-9-]+$ ]] || exit 1
dir=$4
image=$3
vault(){ docker run -i --rm --network none --read-only --cap-drop ALL -v "$dir/key:/run/vault-key:ro" "$image" vault "$1"; }
if [[ $1 = save ]];then
 mkdir -m700 "$dir"
 head -c32 /dev/urandom > "$dir/key"
 chown 10001:10001 "$dir/key"
 docker exec "xpstage-$2-db-1" pg_dump -U postgres -Fc --no-owner --no-acl -d xpanel_stage | vault seal > "$dir/backup.tmp"
 mv "$dir/backup.tmp" "$dir/backup.xpb"
elif [[ $1 != verify ]];then exit 1;fi
db=$(docker run -d --network none --tmpfs /var/lib/postgresql/data:rw,size=512m -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17.12-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8 -c listen_addresses='')
trap 'docker rm -fv "$db" >/dev/null' EXIT
for _ in {1..45};do
 if docker exec "$db" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres' >/dev/null;then break;fi
 sleep 1
done
vault open < "$dir/backup.xpb" | docker exec -i "$db" pg_restore -U postgres --exit-on-error --no-owner --no-acl -d postgres
docker exec "$db" psql -U postgres -v ON_ERROR_STOP=1 -Atc "SELECT (SELECT count(*) FROM accounts),(SELECT count(*) FROM orders),(SELECT count(*) FROM ledger),(SELECT count(*) FROM usage_batches),(SELECT count(*) FROM storefront),(SELECT count(*) FROM nodes);"
echo '隔离恢复成功 / Isolated restore passed'
