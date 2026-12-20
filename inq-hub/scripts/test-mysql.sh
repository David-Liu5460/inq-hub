#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
./scripts/db.sh
. .local/db.env
testdb="luma_test_$(openssl rand -hex 6)"
sql() { docker compose --env-file .local/db.env exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot' ; }
echo "CREATE DATABASE $testdb; GRANT ALL ON $testdb.* TO 'luma'@'%';" | sql
trap 'echo "DROP DATABASE $testdb;" | sql' EXIT
export MYSQL_TEST_DSN="luma:$DB_PASSWORD@tcp(127.0.0.1:13316)/$testdb?charset=utf8mb4&timeout=5s"
(cd server && go test -count=1 -race -cover -v ./...)
