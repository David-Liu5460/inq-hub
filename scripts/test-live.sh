#!/usr/bin/env bash
# Only operates on disposable, randomly named containers created here.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
mkdir -p .local
work=$(mktemp -d "$PWD/.local/test.XXXXXXXX")
dbid="" cacheid="" pid=""
cleanup(){
 if [[ -n $pid ]];then kill "$pid" 2>/dev/null || true;wait "$pid" 2>/dev/null||true;fi
 if [[ -n $dbid ]];then docker rm -fv "$dbid" >/dev/null;fi
 if [[ -n $cacheid ]];then docker rm -fv "$cacheid" >/dev/null;fi
 rm -rf "$work"
}
trap cleanup EXIT
for name in admin mysql root redis;do openssl rand -hex 24 >"$work/$name";done
echo "requirepass $(cat "$work/redis")" >"$work/cache.conf"
# Docker Desktop maps these individual, disposable secrets into the containers.
chmod 444 "$work/mysql" "$work/root" "$work/cache.conf"
dbid=$(docker run -d -p 127.0.0.1::3306 -v "$work/mysql:/pass:ro" -v "$work/root:/rootpass:ro" -e MYSQL_DATABASE=crm_check -e MYSQL_USER=work -e MYSQL_PASSWORD_FILE=/pass -e MYSQL_ROOT_PASSWORD_FILE=/rootpass mysql:8.4)
cacheid=$(docker run -d -p 127.0.0.1::6379 -v "$work/cache.conf:/etc/redis.conf:ro" redis:7.4-alpine redis-server /etc/redis.conf)
export MYSQL_USER=work MYSQL_DATABASE=crm_check ADMIN_EMAIL=admin@beta.invalid
export MYSQL_PASSWORD_FILE=$work/mysql ADMIN_PASSWORD_FILE=$work/admin REDIS_PASSWORD_FILE=$work/redis
export MYSQL_ADDR REDIS_ADDR LIVE_ADDR
MYSQL_ADDR=$(docker port "$dbid" 3306/tcp)
REDIS_ADDR=$(docker port "$cacheid" 6379/tcp)
LIVE_ADDR=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print("127.0.0.1:"+str(s.getsockname()[1]))')
export PUBLIC_ORIGIN=http://$LIVE_ADDR
unset CHANNELS CHANNELS_FILE WEB_DIR MYSQL_TLS TRUST_PROXY
(cd server && go test ./... && go vet -tags live ./... && go build -tags live -o "$work/app" .)
for _ in {1..90};do if docker exec "$dbid" sh -c 'MYSQL_PWD=$(cat /pass) mysql --protocol=tcp -h127.0.0.1 -uwork crm_check -e "SELECT 1"' >/dev/null 2>&1;then break;fi;sleep 1;done
"$work/app" migrate
"$work/app" migrate
"$work/app" init
(cd server && CRM_INTEGRATION=1 go test -race -count=1 -tags live -v ./...)
"$work/app" >"$work/service.log" 2>&1 &
pid=$!
for _ in {1..20};do if "$work/app" probe;then break;fi;sleep 1;done
"$work/app" probe
python3 scripts/check-live.py
