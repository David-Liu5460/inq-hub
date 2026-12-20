#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
arch=${1:-$(go env GOARCH)}
case "$arch" in amd64|arm64) ;; *) echo '仅支持 amd64 或 arm64'; exit 1;; esac
mkdir -p release
(cd server && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -ldflags="-s -w" -o ../release/app.next .)
(cd web && npm ci --no-audit --no-fund --prefer-offline && npm run build -- --outDir ../release/public --emptyOutDir)
mv release/app.next release/app
chmod -R a+rX release
echo "Linux $arch 构建完成"
