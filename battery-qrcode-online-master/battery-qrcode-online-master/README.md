# 硬蚂电池追溯查询服务

欧盟电池法规二维码追溯查询服务。技术栈：React + Ant Design + Express + MySQL。

## 功能

- 邮箱验证码注册、登录、忘记密码；多企业成员与站内信邀请。
- 创建人转移（密码验证）、编辑/删除/审核/发布独立权限。
- 产品模板、完整电池档案、Excel 模板与批量导入、审核发布流程；规格支持按语言自定义名称和值，碳足迹、环境影响、废旧电池管理及符合性声明支持安全富文本排版。
- 管理后台上传多份 PDF 检测报告与 CE/RoHS/CB 等证书，支持自定义展示名称、报告编号、有效期及 30/7/3/1 天和过期邮件提醒；公开追溯页使用 PDF.js 在线分页、缩放预览并支持下载。
- 按批次、型号、客户单号生成二维码，统计当日与累计访问量；后台提供 7/30 天访问趋势、产品筛选及 CSV 导出。
- 26 种语言公开追溯页，企业数据完全隔离；公开身份包含序列号、信息版本、主报告编号和发布日期，支持打印/另存 PDF、复制追溯链接；右下角“立即咨询”收集客户线索并邮件通知企业指定成员账号。
- 官网 `/demo` 提供可扫码访问的真实示例产品；后台编辑产品可全屏预览未保存内容的发布效果；公开页底部展示硬蚂平台、公司全称及官网。
- 首页提供 7 天免费试用、400 元/月、4000 元/年、10000 元/3 年价格方案；支付宝/微信静态收款码支持套餐金额联动并强提醒备注公司名称，付款后通过联系表单人工确认开通；新注册企业自动获得 7 天试用。
- 超级管理员可修改企业套餐与服务到期时间，支持 7 天试用、顺延 1 个月/1 年/3 年快捷操作；内部 `lifetime_free` 永久免费 SVIP 保存 NULL 到期时间且不参与续期提醒。每日北京时间 9 点在到期前 30/7/3/1 天向全部有效 owner/admin 发送续期邮件，按管理员、节点和日期去重，邮件包含公司备注与扫码续期入口。企业订阅到期后仍可登录和查看，但产品信息转为只读（禁止新增、修改、发布或重新发布），管理端显示全局提醒，续期后自动恢复；公开页方面，只有免费试用到期且未开通会员的企业会暂停已公开档案、附件与咨询入口的访问，开通过会员的企业到期后公开页继续可访问，开通会员或续期后自动恢复。
- 首页、`/demo` 与已发布 `/trace/:token` 支持选择性 SSR、首屏 CSS 内联、水合、动态 canonical/Open Graph/Twitter Card/JSON-LD、`robots.txt` 和 `sitemap.xml`；无效产品返回真实 404 + noindex，到期企业公开档案返回 403 + noindex 并排除出 sitemap，SSR 不计访问，浏览器水合只记录一次。

## 竞品调研与产品规划（2026-11-01）

调研来源均为竞对官方公开页面：

- [Circularise 电池护照](https://www.circularise.com/zh/battery-passport)：重点是多级供应商证据采集、监管链、按受众受控披露，以及二维码/API/合作伙伴访问。
- [Minespider Platform](https://www.minespider.com/platform)：覆盖采购、制造、维修、二次利用与回收，提供监管链、供应商协同、文件数据提取和 REST API。
- [OPTEL Optchain DPP](https://www.optelgroup.com/en/solution/digital-product-passport/)：强调供应商数据自动采集与验证、排放报告、KPI 仪表板和风险预警。

本产品的现有差异化基础是 26 语言公开档案、独立审核发布权限、PDF.js 报告阅读、三类追溯二维码及真实访问统计。首批已落地公开档案打印/分享、完整身份字段和访问趋势分析，均不改变既有审核发布主流程。

后续优先级：

1. **P0 — 咨询线索闭环**：后台线索列表、详情、跟进状态、负责人和 CSV 导出，让已有公开咨询入口形成销售跟进流程。
2. **P0 — 发布前完整性检查**：按电池类别展示必填项、缺失项和报告有效期，字段关联对应证明附件；检查结果辅助审核，不替代人工审核。
3. **P1 — 供应商证据协同**：无需供应商注册即可提交声明和证明文件，增加证据审核、版本与来源留痕。
4. **P1 — 受控披露与生命周期**：区分公众、合作伙伴和监管视图；记录维修、梯次利用、再制造和回收事件，并关联原始护照。
5. **P1 — 规模化集成**：开放 API、ERP/PLM 数据映射、批量赋码、SVG/ZIP 标签导出。
6. **P2 — 数据质量与可持续分析**：碳足迹核算模板、数据质量评级、审计留痕及企业级合规 KPI 看板。

## 本地运行

要求 Node.js 18+、MySQL 5.7+。

```bash
npm install
cp server/.env.example server/.env
# 修改 server/.env 的数据库、JWT 与 SMTP 配置
npm run init:db
npm run dev
```

前端为 `http://localhost:5173`，后端为 `http://localhost:7201`。Vite 开发页保持 CSR；执行 `npm run build && npm start` 后，Express 7201 提供生产 SSR。未配置 SMTP 时，开发环境邮件内容输出到后端终端。`CONTACT_EMAIL` 配置首页平台咨询接收邮箱，默认使用硬蚂官网公开邮箱。

超级管理员通过 `SUPER_ADMIN_EMAIL`、`SUPER_ADMIN_PASSWORD`、`SUPER_ADMIN_NAME` 初始化，登录后进入 `/admin`，可管理全部账号与企业、封禁/解封账号和企业、预览所有已发布产品的公开档案内容并强制下线。生产环境必须使用独立强密码。存量数据库更新执行 `npm run migrate`，新库仍使用 `npm run init:db`。

生产环境设置 `STORAGE_DRIVER=qiniu`，并配置 `QINIU_ACCESS_KEY`、`QINIU_SECRET_KEY`、`QINIU_BUCKET`、`QINIU_DOMAIN`。本地开发默认使用 `server/uploads`。

产品与公开追溯页支持欧盟 24 种官方语言、中文和挪威语，共 26 种语言。产品表单按语言维护名称、材料、安全警告和合规内容，共享规格只填写一次；Excel 模板包含“说明 + 26 个语言 Sheet”，通过 `productKey` 合并同一产品的多语言内容。存量数据库需执行 `npm run migrate` 添加 `products.translations` 字段。系统邮件标题统一带 `APP_NAME` 平台名称前缀。自定义规格与富文本排版上线前，存量数据库需执行 `npm run migrate` 应用 `004-custom-specifications` 和 `005-attachment-display-name`；富文本无需新增字段，保存和公开读取时都会按白名单清洗。企业试用功能使用 `006-company-subscription` 添加 `plan_code`、`plan_expires_at`；仅新注册企业默认写入 7 天试用，存量企业保持 NULL。`007-subscription-reminders` 新建续期邮件去重记录表，部署后由现有每日提醒任务自动执行。

## 自动翻译多语言内容

产品与模板表单的「内容语言」旁提供「自动翻译」：以已填写的中文主数据为源，按所选目标语言生成其余 25 种语言的 `translations`，结果只回填到表单，点击保存才入库。可选择「仅补充空白字段」（默认，保留人工校对内容）或「覆盖已有翻译」；HTML 排版、型号/证书编号、链接、数值与单位会作为占位符保护，富文本结果仍按白名单清洗。

后端翻译引擎链为 **Qwen-MT（阿里云百炼，按 token 计费）优先 → 阿里云机器翻译兜底**（alimt 2018-10-12，RPC 签名直连，未引入 SDK 依赖），没配 Key 的引擎自动跳过；待翻译的产品内容会发送至阿里云，请按企业数据合规要求评估；在 `server/.env` / 发布配置的 `env` 段中设置：

- `DASHSCOPE_API_KEY`：阿里云百炼 API Key（https://bailian.console.aliyun.com 创建）。配置后 Qwen-MT 成为主引擎；留空则只用阿里云机器翻译
- `DASHSCOPE_BASE_URL`：百炼 OpenAI 兼容接口地址，默认 `https://dashscope.aliyuncs.com/compatible-mode/v1`（国内站）；国际站/新加坡地域按控制台调用示例填写
- `QWEN_MT_MODEL`：默认 `qwen-mt-flash`（92 种语言，仅爱尔兰语不支持，自动交给阿里云兜底）
- `QWEN_MT_MAX_TEXT_LENGTH`、`QWEN_MT_CONCURRENCY`、`QWEN_MT_TIMEOUT_MS`：Qwen-MT 单次请求文本上限（默认 2000 字符）、并发（默认 4；北京地域限流 60 RPM / 35000 TPM）、超时（默认 120 秒）
- `TRANSLATE_PROVIDERS`：引擎顺序，默认 `qwen,aliyun`；只保留 `aliyun` 可退回纯阿里云机器翻译
- `TRANSLATE_CACHE`：跨产品翻译缓存（默认开启）——同一段中文翻成同一种语言只调用一次引擎，结果存 `translation_cache` 表；表不存在时自动关闭。同一段中文对同一语言会固定返回首次的译文，想让它重出译文需先清缓存：`TRUNCATE TABLE translation_cache`（全量）或按 `target_language`、`created_at` 条件删除部分
- `ALIYUN_MT_ACCESS_KEY_ID`、`ALIYUN_MT_ACCESS_KEY_SECRET`：阿里云机器翻译 AK（建议使用仅具 API 权限的 RAM 用户）；Qwen-MT 未配置、调用失败或语言不支持时使用。两个引擎都未配置时接口返回 503 并提示管理员
- `ALIYUN_MT_ACTION`：阿里云首选引擎，默认 `TranslateGeneral` 通用版（单价更低），可改为 `Translate` 专业版
- `ALIYUN_MT_FALLBACK_ACTION`：阿里云备用引擎，默认 `Translate` 专业版；首选引擎调用失败（欠费、未开通、超时、服务异常等）自动回退，账号级故障会熔断首选引擎 1 小时，避免每次请求都白试一次
- `ALIYUN_MT_SCENE`：专业版场景，默认 `description`（可选 title/description/communication/medical/social/finance）；通用版固定使用 `general`，不读此配置
- `ALIYUN_MT_ENDPOINT`：默认 `https://mt.aliyuncs.com`
- `TRANSLATE_TIMEOUT_MS`、`TRANSLATE_CONCURRENCY`：阿里云单次调用超时（默认 20 秒）与并发语言数（默认 6）

**翻译范围与费用控制**：默认只翻译英文——新建产品、点击「保存产品」、Excel 导入、新企业示例产品都只进入「英文补齐」后台任务（只补英文仍为空的字段，不覆盖人工英文）。其余 24 种语言在**首次发布**或产品列表点击「主动翻译」时补译，且**只补未译内容**：没有译文的语言整门翻译，已有译文的语言只补未译出的字段，已有译文不重翻；译文齐全（全部语言都有译文且无未译出字段）时不再显示「主动翻译」。手动保存只把改动的字段增量翻到已有语言。列表「语言翻译」列按真实译文显示「英文已就绪 / 已翻译 N 种语言」，后台任务失败也会保留已译出的英文。

调用策略：富文本（碳足迹说明、环境与健康影响、废旧电池管理、符合性声明）逐条翻译以保留标签；其余文本合并成批（换行分隔）翻译，行数不一致时自动逐条重试。阿里云按 4500 字符一批（单次上限 5000 字符，QPS 50），Qwen-MT 按 2000 字符一批（输入/输出上限 8192 token）。25 种目标语言全部支持（阿里云克罗地亚语映射为 `hbs`；Qwen-MT 挪威语用书面语 `Norwegian Bokmål`，爱尔兰语不支持、自动走阿里云）。费用：阿里云按字符计费，Qwen-MT 按 token 计费；跨产品缓存命中时不产生费用。小语种偶发返回 `10007`、Qwen-MT 限流返回 429，服务侧会自动重试；失败字段留空并在弹窗汇总提示，不会误存未翻译内容，稍后用「主动翻译」补译即可。生产环境 Nginx 需为 `/api/products/translate` 配置足够长的 `proxy_read_timeout`（示例配置为 600s）。机器翻译结果建议人工复核法规措辞，已发布产品还需重新提交审核与发布才会对外生效。Excel 导入只录中文主数据，导入后默认只补英文，其余语言在首次发布时自动补译。

## 构建与部署

交互式发布（推荐）：

```bash
npm run deploy
```

菜单可依次选择：

- 部署范围：前端 + 后端、仅前端、仅后端。
- 后端依赖：跳过或安装生产依赖。
- 数据库：执行增量 migrate、跳过、初始化全新数据库并 migrate。
- 迁移前备份：备份或跳过。

仅前端不会操作数据库，但会同时发布客户端与 SSR 产物并重启 Express；仅后端不会构建前端，也不会用本地旧产物覆盖线上 `server/public`、`server/ssr`。非交互发布可使用以下命令，`--yes` 表示跳过菜单和最终确认：

```bash
# 首次部署：安装生产依赖并初始化全新数据库
npm run deploy -- --company=cloudrex --install --init-db --yes
# 前后端一起发布：默认备份数据库并执行增量迁移
npm run deploy -- --company=cloudrex --yes
# 仅发布前端
npm run deploy -- --company=cloudrex --frontend-only --yes
# 仅发布后端并跳过数据库操作
npm run deploy -- --company=cloudrex --backend-only --no-migrate --yes
# 仍需迁移但已有可靠备份时，只跳过本次自动备份
npm run deploy -- --company=cloudrex --backend-only --no-db-backup --yes
# 仅查看计划，不构建、不连接服务器
npm run deploy -- --company=cloudrex --backend-only --no-migrate --dry-run --yes
```

`config/publish-config/cloudrex.yaml` 默认部署到 `47.107.172.60:/data/battery-qrcode-online`，端口 `7104`（`battery.inmark-tech.com` 与旧域名 `battery.cloudrex-energy.com` 均解析到该 IP，业务端口由 Nginx 反代至 `127.0.0.1:7104`，不对外直接开放），包含正式 SSH、数据库、SMTP、七牛和运行环境配置；该文件已被 Git 忽略。发布会自动生成并上传 `server/.env`，也可用 `SSH_PASSWORD` 环境变量覆盖 YAML 中的 SSH 密码。Nginx 需将 `battery.inmark-tech.com` 反向代理至 `http://127.0.0.1:7104`；旧域名 `battery.cloudrex-energy.com` 保留 301 跳转到新域名，兼容已印制的存量二维码。配置里的 `APP_URL` 是公开页 URL 的唯一来源，必须设为 `https://battery.inmark-tech.com`，二维码、复制链接、Excel 导出、canonical、sitemap 与邮件链接都由它生成。短链接二维码（`/t/{企业id}/{产品id}/{二维码id}`）的域名单独由 `SHORT_LINK_ORIGIN` 指定为 `https://b.inmark-tech.com`，Nginx 需将该域名与主域名一样反向代理至同一服务；未配置时短链接沿用 `APP_URL`。企业可在「成员与企业 → 企业资料 → 企业域名」设置自有域名（仅创建人可操作）：保存后由平台验证该域名的请求已转发到本平台，通过后该企业新生成的追溯二维码、短链接与标签二维码改用 `https://{企业域名}/...`；平台域名下的同一地址始终可用，已印制的二维码不受影响。平台不持有企业域名的证书，企业需在自己的服务器上配置证书并把整站请求反向代理到平台（页面内有参考配置）；验证请求只发往公网地址，不跟随跳转。注意发布脚本会用配置里的 `env` 段**整份覆盖**线上 `server/.env`：线上若手工新增过环境变量（如翻译调度参数 `TRANSLATE_*`、`LOG_DIR` 等），必须同步写入 YAML 的 `env`，否则部署后会丢失并按代码默认值运行；部署前可用 SSH 对比线上 `.env` 与配置 `env` 的键集合做零漂移校验。

增量迁移位于 `server/database/migrate/*.cjs`，执行记录保存在 `_data_migrations`，**以脚本文件名为唯一标识**（编号只用于排序和可读性），重复发布不会重复执行已登记迁移。编号被复用、脚本改名都不会再被误判为「已执行」；已发布过的迁移文件不要重命名，否则会被视为新脚本重新执行（因此迁移脚本必须写成幂等）。旧版以编号为主键的记录表会在首次执行迁移时自动升级并保留历史记录。发布脚本先上传 `.env`，默认使用 `mysqldump` 备份到远端 `backups/pre-migrate-时间戳.sql.gz` 后执行 `node server/database/migrate.js`，再重启服务；备份或迁移失败会中止发布，不执行重启。服务器需安装 `mysqldump` 和 `gzip`，备份文件需定期清理。`--init-db` 仅用于全新数据库，不能用全量 `schema.sql` 替代存量库迁移。

### 异地自动备份（全量基线 + binlog 增量，存七牛）

服务启动时注册后台定时任务，默认每 5 小时整点（0、5、10、15、20 点，北京时间）执行一次。首次运行、距上次全量超过 7 天、binlog 轮转或手动 `--full` 时做一次**全量基线**（`mysqldump --single-transaction --master-data=2`，记录一致性 binlog 位点）；其余每 5 小时只做**增量**：用 `mysqlbinlog --start-position=<上次位点> --stop-position=<当前位点>` 导出增量 SQL。两者均 gzip 后上传到七牛 `inmark` bucket 的 `battery-qrcode/` 前缀：

```
battery-qrcode/
├── full/                    # 全量基线，每日零点后首跑重做，保留 2 份
├── incr/                    # binlog 增量，每 5 小时一次，只保留最新全量之后的部分（只留当天）
├── battery-qrcode-<时间戳>-uploads.tar.gz   # 每次打包的上传附件
└── backup-state.json        # 最近一次备份的 binlog 位点
```

**备份节奏**：每 5 小时触发一次。每天零点后首跑重做一份全量基线（天然包含全部数据），同日其余触发走 binlog 增量。全量固定保留 2 份；增量只保留最新全量之后产生的部分——旧增量已被全量整合，失去恢复价值，零点全量后即清理（`since` 取最新全量时间）。因此恢复链始终为「最新全量 + 当天增量」，不会随运行时间变长。

`server/uploads` 每次都全量打包一并上传。执行结果写入系统日志，可在后台「日志查看」按「异地备份」检索；上一次没跑完时跳过本次，避免并发。本地位点文件放在 `logs/backup-state.json`（发布包排除 `logs`，不会被部署覆盖），上传成功后才跨设备安全落盘（先写目标目录临时文件再原子 rename，规避 `/tmp` 与 `/data` 跨文件系统导致的 `EXDEV`——该问题曾使本地 state 永远写不进去、增量恒为空），避免失败时推进位点。清理在上传成功之后执行，删除失败只记告警不影响本次备份。

**恢复顺序**：从七牛下载最新一份 `full/battery-qrcode-full-*.sql.gz`，解压后导入；再按文件名时间顺序依次下载导入其后的 `incr/battery-qrcode-incr-*.sql.gz`。增量 SQL 由 mysqlbinlog 生成，可直接用 `mysql` 重放。

备份目标在 `config/publish-config/cloudrex.yaml` 的 `env` 段配置，随部署下发到线上 `.env`：

| 变量 | 说明 | 本项目配置 |
| --- | --- | --- |
| `BACKUP_ENABLED` | 是否启用（`false` 关闭） | `true` |
| `BACKUP_CRON` / `BACKUP_TIMEZONE` | 执行周期与时区 | `0 */5 * * *` / `Asia/Shanghai` |
| `BACKUP_MAX_FULL` | 全量保留份数（全量按每日零点重做，不再有间隔天数配置） | `2` |
| `BACKUP_QINIU_BUCKET` / `BACKUP_QINIU_PREFIX` / `BACKUP_QINIU_ZONE` | 备份 bucket、前缀、区域 | `inmark` / `battery-qrcode` / `Zone_z2` |
| `BACKUP_QINIU_ACCESS_KEY` / `BACKUP_QINIU_SECRET_KEY` | 备份专用凭证（留空则复用 `QINIU_ACCESS_KEY` / `QINIU_SECRET_KEY`） | 留空 |
| `BACKUP_QINIU_DOWNLOAD_BASE` | 私有空间下载域名（留空用区域默认源站域名） | 留空 |

前提：MySQL 必须开启 binlog（`log_bin=ON`，线上已开启，格式 MIXED / FULL），备份账号需 `REPLICATION SLAVE` 权限（root 已具备），本机需安装 `mysqldump`、`mysqlbinlog`、`gzip`、`tar`。七牛 Key 需对 `inmark` bucket 有上传、列举和删除权限。未配置 bucket / 前缀时任务只记录告警、不会启动；本地开发 `.env` 默认 `BACKUP_ENABLED=false`。

手动执行（不等定时）：

```bash
# 按状态自动选择全量或增量
npm run backup
# 强制做一次全量基线
npm run backup -- --full
```

**后台在线恢复**：系统管理 →「数据备份与恢复」列出七牛上的全量与增量备份，选一份全量基线并按需勾选其后的增量即可在线恢复。仅主超级管理员可发起；恢复前自动把当前库快照上传到 `pre-restore/`，恢复期间站点进入维护页（恢复 API 自身放行），完成后自动退出。任务异步执行，页面每 2 秒轮询进度。选中增量必须在这份全量之后按时间连续，否则可能漏数据或重复写入；恢复完成后建议重启服务清理内存缓存。`inmark` 是私有空间、没有 CDN 域名，恢复时用七牛默认源站域名 + 私有签名 URL 下载；若默认域名不可达，用 `BACKUP_QINIU_DOWNLOAD_BASE` 指定已绑定域名（不带尾部斜杠）。

如需登录服务器单独检查或执行迁移：

```bash
cd /data/battery-qrcode-online
node server/database/migrate.js --dry-run  # 仅查看待执行迁移，不修改数据库
node server/database/migrate.js            # 实际执行增量迁移
```

`npm run build` 默认构建同源客户端、SSR bundle，并分别输出到 `server/public`、`server/ssr`。生产 `APP_URL` 必须设置为公开 HTTPS origin，用于 canonical、二维码链接、robots 和 sitemap。`npm run publish -- --company=cloudrex` 使用 `config/build-env-config/cloudrex.env` 构建 CDN 版本，先将 `client/dist` 中除 `index.html` 外的 JS、CSS 等资源上传到七牛 `battery-qrcode-online/` 前缀（CDN 构建按构建日期再分一层目录，如 `battery-qrcode-online/assets/20261102/`，便于按日期归档与回滚；可用 `config/build-env-config/<company>.env` 中的 `CDN_ASSETS_DATE` 指定固定目录名），全部成功后再将 CDN 版 `index.html` 放入部署包的 `server/public`，前后端由同一个 Express 服务提供。发布脚本重启服务时会自动注入 `CDN_ORIGIN=https://cdn.topfar-battery.com` 以允许 CSP 加载 CDN 资源；若改为其他方式手动启动，也需提供该环境变量（仅 origin，不带路径）。七牛密钥可通过 `CDN_QINIU_ACCESS_KEY`、`CDN_QINIU_SECRET_KEY` 环境变量覆盖 YAML 配置。

Nginx 配置：

仓库里的 `battery-nginx.conf` 是宝塔导出的**旧域名站点**配置，已改为纯 301：`return 301 https://battery.inmark-tech.com$request_uri`（`$request_uri` 保留 `?lang=` 等参数），并保留 `.well-known` 例外供 ACME 证书续期。旧域名证书必须保持有效，否则浏览器会在 301 生效前就报证书错误。

新域名 `battery.inmark-tech.com` 由自己的站点配置反代业务服务：

```nginx
server {
    listen 80;
    listen 443 ssl;
    server_name battery.inmark-tech.com;
    ssl_certificate     /www/server/panel/vhost/cert/battery.inmark-tech.com/fullchain.pem;
    ssl_certificate_key /www/server/panel/vhost/cert/battery.inmark-tech.com/privkey.pem;
    location ^~ / {
        proxy_pass http://127.0.0.1:7104;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_read_timeout 600s;
    }
    client_max_body_size 50m;
}
```

`battery-nginx.conf` 不被发布脚本上传，需手动同步到服务器 vhost 目录（或在宝塔面板里配置重定向），改完执行 `nginx -t && nginx -s reload`；宝塔后续修改站点设置可能覆盖手改的 vhost 文件，需重新同步。

**后端重启期间的「系统升级中」页面**：维护页由 Node 返回，但发布重启进程（或新版本启动失败）期间 nginx 连不上后端，只会回默认错误页。仓库根目录的 `nginx-backend-down.conf` 让 nginx 在连不上后端时直接返回 503 + 静态页 `server/static/maintenance.html`。在宝塔面板的站点主配置（`battery.inmark-tech.com`）里粘贴这段内容并保存，面板会自动校验并重载。**只放在这一个地方**：不要再同时放进 `extension/battery.inmark-tech.com/` 目录，否则同一个路径出现两个 location，保存时校验失败。换域名或目录时同步修改片段里的 `root`。接口请求（`/api/…`）在后端不可达时不返回维护页，而是由 nginx 返回 `503` + JSON `{ message }`，前端按普通接口报错弹出提示；片段里的 `location ^~ /api/` 是接口的独立转发规则，转发设置必须与宝塔「反向代理」生成的 `location ^~ /` 保持一致，在面板里改了反向代理目标后要同步修改。

数据库唯一真实源为 `server/database/schema.sql`，初始化脚本幂等。所有业务分页接口每页最多 10 条。
