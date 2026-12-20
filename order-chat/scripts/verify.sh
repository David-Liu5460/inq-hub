#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p .local
project=order-qa-$(openssl rand -hex 6)
envfile=".local/$project.env"
test -x release/app || ./scripts/build.sh
cat > "$envfile" <<EOF
ADMIN_EMAIL=qa@order.test
ADMIN_PASSWORD=$(openssl rand -hex 20)
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 20)
MYSQL_PASSWORD=$(openssl rand -hex 20)
REDIS_PASSWORD=$(openssl rand -hex 20)
INBOUND_MAIL_KEY=$(openssl rand -hex 24)
SMTP_ADDR=127.0.0.1:1
SMTP_FROM=qa@order.test
SMTP_USER=qa
SMTP_PASSWORD=$(openssl rand -hex 20)
PUBLIC_ORIGIN=http://127.0.0.1:18293
APP_PORT=18293
CHANNELS=
EOF
set -a
. "$envfile"
set +a
compose_qa() { docker compose --env-file "$envfile" -p "$project" "$@"; }
cleanup_qa() { compose_qa down -v; rm -f "$envfile"; }
trap cleanup_qa EXIT
compose_qa up -d --wait app
QA_ONLY=disposable python3 scripts/check.py
compose_qa restart app
compose_qa up -d --wait app
QA_ONLY=disposable python3 scripts/check.py --persistence
