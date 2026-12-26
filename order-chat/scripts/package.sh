#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
arch=${1:-amd64}
dest=.local/pkg-$arch
file=order-chat-linux-$arch.tar.gz
mkdir -p "$dest/release" "$dest/scripts" "$dest/docs"
cp docs/05-*.md docs/06-*.md docs/08-*.md "$dest/docs/"
(cd server && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -ldflags="-s -w" -o "../$dest/release/app" .)
(cd web && npm ci --no-audit --no-fund --prefer-offline && npm run build -- --outDir "../$dest/release/public" --emptyOutDir)
cp compose.yaml compose.whatsapp.yaml Caddyfile README.md "$dest/"
cp scripts/config.sh scripts/backup.sh "$dest/scripts/"
chmod -R a+rX "$dest"
COPYFILE_DISABLE=1 tar -czf "$file" -C "$dest" compose.yaml compose.whatsapp.yaml Caddyfile README.md docs/05-WhatsApp网页与翻译.md docs/06-沟通渠道与WhatsApp扫码接入方案.md docs/08-沟通翻译适配与部署方案.md scripts/config.sh scripts/backup.sh release/app release/public
shasum -a 256 "$file"
