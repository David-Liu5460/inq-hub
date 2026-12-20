#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p .local/backups
name=.local/backups/orders-$(date +%Y%m%d-%H%M%S).sql
docker compose exec -T db sh -ec 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump --single-transaction --no-tablespaces --set-gtid-purged=OFF --hex-blob --skip-lock-tables -uorder_app orders' > "$name.tmp"
test -s "$name.tmp"
mv "$name.tmp" "$name"
gzip "$name"
echo "$name.gz"
