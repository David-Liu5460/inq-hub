# 询单云 · Order Chat

这是可独立部署的桌面 Web CRM，面向一支销售和客服团队。React + TypeScript 前端由 Go 同源提供，MySQL 8.4 保存业务数据，Redis 7.4 管理登录、限流和更新通知。每套部署隔离一个组织。默认空库，创建一个管理员和一个网站咨询渠道。

## 单页导航与公网入口

工作台使用 Hash 路由。直接打开 `/#/dashBoard`、`/#/mail_home`、`/#/communication/whatsapp_chat` 可定位到工作台、邮件、WhatsApp 对话。刷新会恢复当前模块和渠道。联系人、号码、临时筛选和未提交内容不会写入地址。业务权限仍由登录身份决定。

在 web 目录执行 `node --test tests/routes.test.mjs` 检查菜单、子页和渠道链接。新增导航项时同步更新 `web/src/routes.ts`。

当前 IP 站点的首页由 `/` 提供，旧的 `/order-chat/` 自动跳转并保留参数。静态文件、API、WebSocket 和登录 Cookie 继续使用 `/order-chat/` 前缀。为该站点更新前端时在 web 目录执行 `npm run build -- --base=/order-chat/`，先发布 assets 再原子替换 index.html。下方独立部署方式使用默认构建路径。

`deploy/promote-root` 仅用于从原双站点配置切换一次。原应用已停止，IP 证书续签仍依赖 `/opt/luma-beta/public-ops`、`config` 和 `private`，请保留原目录及续签定时器。切换前的站点配置和询单云首页保存在服务器 `/opt/order-chat/private/before-spa/`。如需撤回本次切换，先核对当前 Nginx 配置与备份中的 root.conf 一致，确认后执行 `bash /opt/order-chat/private/before-spa/promote-root rollback`。这会恢复原网站、自启动和旧版询单云首页，不覆盖业务数据库。

## 从仓库运行

需要 Docker Compose v2 或更新版本、OpenSSL、Go 1.27.5 和 Node 24。先进入 order-chat 目录。

```sh
./scripts/config.sh
./scripts/build.sh
docker compose up -d --wait app
curl -fsS http://127.0.0.1:18290/health/ready
```

在 [本机工作台](http://127.0.0.1:18290/) 使用本机 `.env` 的 ADMIN_EMAIL 和 ADMIN_PASSWORD 登录。配置脚本只在文件不存在时生成随机值。第一次建库后，修改配置文件里的管理员密码不会重置数据库密码。在团队管理中修改账号。请保管好配置文件，勿提交或发送给他人。工作台使用北京时间进行业务统计。

1. 在「管理 → 渠道连接 → 已添加渠道」打开网站咨询的访客端。可在独立浏览器窗口试发文本，从「沟通」接待并创建线索。
2. 在线索详情写跟进，转为客户。线索填写了姓名时会同步创建联系人。客户详情可新建商机。
3. 在「产品」新增 SKU，在商机详情新建报价、选择产品并填写数量。把报价状态改为已接受，转订单并登记回款。
4. 在「协同 → 任务」建立有日期的任务，返回首页，检查日历。点击工作台指标可继续查看记录。

## 云端部署

提供 Linux amd64、arm64 两种打包命令。运行 `./scripts/package.sh amd64` 或 `./scripts/package.sh arm64`。归档中已经有前端静态文件和对应架构的 Go 程序，服务器只需要 Docker Compose、OpenSSL 和可用的镜像源。运行时用 caddy:2-alpine 提供基础环境，应用进程以非 root 身份启动。Compose 另有独立的可选 Caddy 反向代理。

1. 根据云主机 CPU 选择压缩包。传到新目录，解压后在该目录执行 `./scripts/config.sh`。不要和其他项目共用目录、数据库或配置。多套部署请分别使用不同的 Compose 项目名和 APP_PORT。
2. 在首次启动前修改 `.env`，设置企业管理员邮箱、随机强密码和完整的 `PUBLIC_ORIGIN=https://crm.example.com`，替换成真实域名，不加结尾斜线。将该域名解析到主机。配置中的入口必须与浏览器请求完全一致。
3. 已有宝塔、Nginx 或负载均衡器时执行 `docker compose up -d --wait app`。为独立子域建立 HTTPS 站点，反向代理到 `http://127.0.0.1:18290`。保留原 Host，覆盖 X-Real-IP 为真实客户端地址，启用 WebSocket，并给长连接留足时间。仅代理这个新站点。MySQL 和 Redis 不映射宿主端口。
4. 新主机且 80、443 空闲时，可选择 `docker compose --profile https up -d --wait`，由 Caddy 获取和续签域名证书。与现有网关共用端口会冲突，两种入口选一种。不要将本机 HTTP 调试配置直接暴露到公网。
5. 确认 `docker compose ps` 健康、`/health/ready` 返回 true。用域名验证登录、写入、刷新、双窗口沟通和退出。再次检查真实业务账号权限、备份恢复、磁盘监控和域名证书。

已有 Nginx 的参考规则放在新站点的 HTTPS server 块内。

```nginx
location / {
    proxy_pass http://127.0.0.1:18290;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 90s;
}
```

## 沟通与 WhatsApp 扫码

「沟通」支持切换渠道和添加账号。关联设备模式默认关闭，使用非官方客户端，仅向单独授权的工作账号开放。详见[扫码与翻译使用说明](docs/05-WhatsApp网页与翻译.md)和[方案、配置与验收](docs/06-沟通渠道与WhatsApp扫码接入方案.md)。

云端翻译支持在客户来信下方显示中文、按会话开启新来信自动译中和预览中文回复的外语译文，使用千问翻译与阿里云机器翻译，可能产生费用。也可选择本机模式。详见[沟通翻译适配与部署方案](docs/08-沟通翻译适配与部署方案.md)。

## 可选渠道与邮件

默认无需任何第三方密钥。仅配置企业授权的账号，修改配置后执行 `docker compose up -d --force-recreate --no-deps app`。使用单引号包住含特殊字符的配置值。不要把访问令牌放在前端。授权、回调订阅、消息窗口及平台审核需按实际服务商完成。

- `CHANNELS` 为单行 JSON 数组，每项填 Key、Kind、Name 和 Verify。Key 取 2 至 40 位小写英文、数字、下划线或连字符，不得复用已绑定的账号标识。Verify 至少 20 个字符。回调路径为 `/hooks/<Key>`。
- WhatsApp API、Messenger、Instagram 额外填写 Account（对应号码 ID、页面 ID 或专业账号 ID）、Version（Graph API 版本）、Token、Secret。Telegram Bot 需要 Token 与平台设定一致的回调 Verify。微信客服需要 Account（open_kfid）、Corp、Secret、AES 和 Verify。凭据校验见 server/live_channels.go。网站和 Telegram 私聊的营销投递受主动订阅控制。
- 发信使用企业共享的 SMTP 账号。设置 SMTP_ADDR（例如 smtp.example.com:465，直连 TLS）、SMTP_USER、SMTP_PASSWORD、SMTP_FROM。保存草稿后需在详情确认发送。服务商接受只代表进入后续投递流程。发送结果不明确时保留待核对状态，避免自动重复发送。
- 收信由企业邮件网关转发。配置至少 32 字符的 INBOUND_MAIL_KEY，由网关对 `/hooks/inbound/mail` 发起 POST，请求头为 `Authorization: Bearer <密钥>`。JSON 字段 ID 是每封邮件在该邮箱下的唯一标识，From 是发件邮箱，To 匹配启用成员邮箱，Subject 是标题，Text 是纯文本。相同收件人和 ID 去重。暂不拉取 IMAP 历史或附件。
- 未配置真实渠道时可以测试网站会话和邮件草稿。AI 功能使用本地规则、知识条目和模板。广告投放、第三方计费与社媒发布只在工作台做记录或说明。货币兑换使用手填汇率，国际区号使用常用地区表。销售单据统一人民币，回款仅作登记。

## 维护与恢复

- `docker compose logs --tail=100 app` 查看应用状态。修改二进制后用 `docker compose up -d --force-recreate --no-deps app` 重建应用。迁移文件校验和持久化，后续变更请新增迁移文件。
- `./scripts/backup.sh` 对 MySQL 生成一致性逻辑备份，位于 `.local/backups/`。备份含业务及身份信息，请加密并定期复制到隔离存储。另行保护 .env。Redis 可重建，清空会导致重新登录。
- 恢复演练在新目录、新 Compose 项目、空卷进行。先启动 db 和 cache，再执行下列命令。检查数据和站点标识后再启动 app。**恢复的队列可能包含待发消息**，演练时清空对外渠道配置并隔离网络。
- 回退时保留旧程序包和各自配置。结构兼容时替换 release 目录并重建应用，不兼容时先从对应版本备份恢复到新项目。不要删除线上数据卷。

```sh
docker compose -p order-restore up -d --wait db cache
gzip -dc /path/to/backup.sql.gz | docker compose -p order-restore exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -uorder_app orders'
docker compose -p order-restore exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -uorder_app orders -e "SELECT COUNT(*) FROM records"'
```

## 仓库自检

在仓库目录运行 `./scripts/build.sh` 后执行 `./scripts/verify.sh`。脚本在 127.0.0.1:18293 启动随机命名的临时项目，完成后清理该项目。另运行 `./scripts/test-channels.sh` 测试五种回调和回复适配器，外部服务使用替身。需要 Python 3、Bash 和 Docker。前端开发可执行 `cd web && npm run build`。需求、实现和实测范围见 docs。
