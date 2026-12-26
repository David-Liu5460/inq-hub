# 询单云域名发布

`order-chat.com` 是主入口。`www.order-chat.com` 通过 308 跳转到主入口。两条 A 记录均指向香港主机 47.76.146.191，云安全组与主机均需允许公网访问 TCP 80、443。旧入口 https://106.227.69.106/ 保留独立登录状态。

## 发布静态资源

在 order-chat 目录，使用 Node 24。构建时保持 API 和 WebSocket 路径为同源的 `/order-chat/api/v1/`。七牛配置来自本机受保护的 `.env-translate`，只使用 QINIU 开头的四项，不传到香港或客户端。

```sh
npm install --prefix .local/domain --ignore-scripts --no-audit --no-fund qiniu@7.15.2
(cd web && npm run build -- --base=/order-chat/ --outDir ../.local/domain/build --emptyOutDir)
NODE_PATH="$PWD/.local/domain/node_modules" node deploy/domain/publish.cjs .local/domain/build .local/domain/public
```

仅上传首页引用的带哈希 JS 和 CSS，按内容摘要分目录，禁止覆盖，保留旧资源。公网校验内容、类型和跨域响应后才生成带 SHA-384 完整性校验的入口。若构建增加动态加载模块或字体，须先扩展发布脚本并验证引用关系。下载失败时不要切换首页。

将生成的 `.local/domain/public/index.html` 单独传至香港主机 `/opt/order-chat-domain/stage/`。备份现有首页后，用 `install -m644 stage/index.html public/.next` 和 `mv public/.next public/index.html` 在应用目录中原子替换。回退时同样替换为上版入口。域名版与国内 IP 版需分别更新。

## 站点与验证

香港使用独立 systemd 单元 `order-chat-domain.service`，服务用户 orderfront。Caddy 2.11.9、Caddyfile 与 public 位于 `/opt/order-chat-domain/`。证书和 ACME 状态由 Caddy 在 `/var/lib/order-chat-domain/` 管理。首次签发与续签均需要外部验证。若签发失败，检查云安全组和上游防火墙，观察 `journalctl -u order-chat-domain`，不要连续重启反复申请。

站点只提供首页和指定 API 路径。香港终止 TLS，在内存中转发业务请求，通过校验证书的 HTTPS 连接国内服务器。只允许本站来源的写入和 WebSocket，转发前将来源映射到国内站点。无业务缓存或访问日志。数据库、设备库、翻译配置均仍在国内。国内入口目前将香港代理视为同一个来源 IP，正式放量前需按受信代理恢复客户端限流。变更 Caddyfile 前使用 `./caddy validate --config Caddyfile --adapter caddyfile` 校验，生效需要重启该站点服务。停用新增域名入口可执行 `systemctl disable --now order-chat-domain`，不影响原 IP 和 WhatsApp 连接服务。

验收应从公网确认主域名 HTTPS 200、www 跳转、未登录 bootstrap 401、外站 POST 403、登录后 WebSocket 101，并打开 https://order-chat.com/#/communication/whatsapp_chat 核对在线状态。服务器回环测试不能代替公网验证。
