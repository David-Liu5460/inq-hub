#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .local/release
(cd server && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -tags live -ldflags="-s -w" -o ../.local/release/app .)
(cd web && VITE_LIVE=1 npm run build -- --emptyOutDir --outDir ../.local/release/public)
cp deploy/beta .local/release/
cd .local/release
chmod 750 beta app
if grep -Eq 'admin@demo.local|LumaDemo8' public/assets/*.js;then echo 'demo bundle detected';exit 1;fi
extra=()
if [[ $(uname -s) == Darwin ]]; then extra+=(--no-xattrs);fi
COPYFILE_DISABLE=1 tar "${extra[@]}" -czf ../../luma-beta-linux-amd64.tar.gz app beta public
cd ../..
shasum -a 256 luma-beta-linux-amd64.tar.gz > .local/release/SHA256SUMS
