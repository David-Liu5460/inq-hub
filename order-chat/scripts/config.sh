#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
set -C
if [ -e .env ]; then echo '已保留原有配置'; exit 0; fi
cat > .env <<EOF
ADMIN_EMAIL=admin@order.test
ADMIN_PASSWORD=$(openssl rand -hex 18)
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)
MYSQL_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
PUBLIC_ORIGIN=http://127.0.0.1:18290
APP_PORT=18290
EOF
echo '已生成 .env，请在本机查看管理员账号与密码'
