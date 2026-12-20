#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p .local
if [ "${1:-}" = "--file" ];then
  unset MYSQL_DSN
elif [ -z "${MYSQL_DSN:-}" ];then
  ./scripts/db.sh
  . .local/db.env
  export MYSQL_DSN="luma:$DB_PASSWORD@tcp(127.0.0.1:13316)/luma?charset=utf8mb4&timeout=4s&readTimeout=20s&writeTimeout=20s"
fi
if [ "${SKIP_WEB:-}" != 1 ];then
  (cd web; [ -d node_modules ] || npm ci; npm run build)
fi
cd server
go build -o ../.local/luma .
exec ../.local/luma
