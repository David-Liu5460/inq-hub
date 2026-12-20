# 澄信 · 多渠道客户工作台

[公网 IP 入口与证书维护](docs/06-公网入口.md) 记录现有服务器的 HTTPS 和恢复配置。

**服务器内测版** 使用独立的编译选项、关系型表和 Redis。查看 [内测运维与渠道接入](docs/05-内测运维与渠道接入.md) 和 [数据表](server/migrations/001_core.sql)。运行 `scripts/build-beta.sh` 构建内测包。`scripts/run.sh` 和下文的 18180 端口仍用于演示。

## 本地演示版

基于 SaleSmartly 登录后可见界面和业务行为独立实现的本地 CRM。React + TypeScript、Go 与 MySQL 8.4。业务数据均为合成数据，不需要原站账号。仅用于本机演示和继续开发，内置演示用户，勿直接公开部署。

|交付件|内容|
|---|---|
|[功能分析](docs/01-功能分析.md)|原站入口、菜单、字段、业务推断与未验证项|
|[产品需求](docs/02-PRD.md)|用户、目标、操作、规则和验收场景|
|[技术方案](docs/03-技术方案.md)|领域关系图、实体、状态变化、接口、事务和演进|
|[实际 MySQL DDL](docs/schema.sql)|12 张表的结构，无数据|
|[验收与差异](docs/04-验收记录.md)|测试结果、复验路径和外部依赖边界|
|[前端](web/src/)、[后端](server/)|源码，含演示数据和自动化测试|

## 本地运行

访问 [工作台](http://127.0.0.1:18180/)。选管理员、运营或客服，再点「进入工作台」。三个本地演示身份分别为 admin@demo.local、ops@demo.local 和 agent@demo.local，初始密码为 `LumaDemo8`。无需输入原站凭据。

已经启动时直接访问。新环境需要 Go 1.27.5 或兼容版本、Node.js 24、npm。默认数据库还需要 Docker Compose 和 openssl。首次运行需联网下载依赖。在项目根目录执行以下命令。

```sh
./scripts/run.sh
```

脚本创建本地随机数据库口令文件 .local/db.env，启动 Docker 容器，首次执行 npm ci，构建 React 与 Go，再监听 127.0.0.1:18180。数据库端口仅绑定本地 13316，库名与应用用户名均为 luma。已有空数据库时可以通过环境变量 MYSQL_DSN 提供 go-sql-driver/mysql 格式的连接串。若 Docker 不可用，可用独立文件库。

```sh
./scripts/run.sh --file
```

端口被占用时可执行 `CRM_PORT=18181 ./scripts/run.sh --file` 启动独立文件版。文件模式将状态保存在 .local/state.json。两种模式互不迁移。首次创建库时生成演示数据，后续重启继续使用当前数据。停止前台应用用 Ctrl+C，停止容器可执行 `docker compose --env-file .local/db.env stop`。请保留 .local/db.env 与数据库卷，避免丢失访问口令。

## 五分钟双端体验

1. 管理员进入「连接 → 已添加渠道」，点击聊天插件行的「访客端」。保持两个页签打开。
2. 访客填写虚构昵称，发送「旅行背包可以批发吗？」。工作台在 5 秒内同步，打开新会话。窄屏点右上角资料按钮查看负责人和「批发客户」标签。
3. 在内部备注记录跟进事项，再切回回复，插入话术或手动发送。访客页每 2 秒更新，只有公开回复可见。
4. 在「工作流 → 执行记录」检查规则命中。可在「设置 → 会话设置」打开结束时生成邀评。结束会话后从访客页评分，再从「客户 → 邀评列表」查看结果。
5. 进入「营销 → 群发计划」创建草稿，选择渠道与标签，预览受众并确认模拟执行。点击计划名模拟已读，通过目标联系人「模拟进线」检验七天回复归因。所有发送仅写入本地库。

## 开发与测试

```sh
# 保持 Go 服务运行，单独启动 Vite 的热更新页面
(cd web && npm run dev)

# 编译、静态检查和单元测试
(cd web && npm ci && npm run build)
(cd server && go vet ./... && go test -race ./...)

# 建立随机名称的临时 MySQL 库并执行含存储回读的完整测试
./scripts/test-mysql.sh
```

Vite 将 /api 代理至本机 Go 服务。服务与页面使用相同主机名 127.0.0.1。若使用默认 MySQL 模式且 Docker Hub 网络受限，可预先准备同版本的 mysql:8.4 本地镜像，或直接选择文件模式。

## 主要代码入口

- [工作台及请求管理](web/src/main.tsx)、[会话](web/src/inbox.tsx)、[独立访客端](web/src/widget.tsx)、[联系人](web/src/customers.tsx)
- [内容与表单](web/src/catalog.tsx)、[营销和工作流](web/src/automation.tsx)、[报告及系统管理](web/src/admin.tsx)
- [HTTP 和登录](server/main.go)、[模型与数据权限](server/model.go)、[业务指令](server/commands.go)、[接待和自动化](server/engine.go)
- [访客隔离](server/widget.go)、[持久化](server/store.go)、[演示数据](server/seed.go)、[测试](server/crm_test.go)
# inq-hub
