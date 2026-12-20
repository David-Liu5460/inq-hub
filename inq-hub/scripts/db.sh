#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p .local
if [ ! -f .local/db.env ]; then
  printf 'DB_PASSWORD=%s\nROOT_PASSWORD=%s\n' "$(openssl rand -hex 18)" "$(openssl rand -hex 22)" > .local/db.env
fi
docker compose --env-file .local/db.env up -d --wait
