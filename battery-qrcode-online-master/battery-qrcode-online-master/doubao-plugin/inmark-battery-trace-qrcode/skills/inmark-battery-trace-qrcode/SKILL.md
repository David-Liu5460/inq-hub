---
name: inmark-battery-trace-qrcode
description: 电池追溯查询服务 —— 通过自然语言搜索与管理电池产品、查看版本历史、批量修改规格、新建与关联子产品、触发多语言翻译、发布到公开页。当用户提到查电池产品、改产品参数、产品二维码、子产品/客户版本、多语言翻译、发布产品到公开页、产品版本回滚时使用本技能。
metadata:
  display_name: 电池追溯查询服务
  display_description: 查询和管理电池追溯产品、二维码、子产品与发布状态，修改前先预览确认。
  icon: ./assets/icon.png
---

# 电池追溯查询服务 Skill

本 Skill 覆盖 `inmark-battery-trace-qrcode` MCP 服务暴露的全部 12 个工具。通过它可以用自然语言查询和管理电池追溯产品、二维码与发布状态。

## 一、认证与权限前置

- 本插件使用**用户自填访问令牌**：用户首次连接时填写一次，豆包按敏感信息安全保存，连接时自动注入请求头，**你不需要也不应在任何工具参数中传递令牌或服务地址**。
- 令牌以 `bpat_` 开头，绑定创建人及其所属企业；调用以创建人身份执行，权限不会超过创建人本人。**无需在调用时指定企业**，令牌只能操作其绑定企业的产品。
- 令牌权限分三级，能力依次递进：

  | 权限 | 可用工具 |
  |------|----------|
  | `read` 只读 | 所有查询类工具（list_companies / search_products / get_product / list_child_products / list_product_revisions） |
  | `write` 可修改 | 只读工具 + update_products / create_products / create_child_products / attach_child_products / translate_products / restore_product_revision |
  | `publish` 可发布 | 以上全部 + publish_products，以及 create_products 的 `publish=true` |

- 企业需开通「高级功能包」令牌才能创建并使用；令牌过期、被吊销或企业高级功能包到期时连接会失败，此时应提示用户到后台「AI 访问令牌」页检查令牌状态，不要重试。
- 权限不足时工具返回明确错误（如「当前访问令牌没有发布权限」），按提示告知用户升级令牌或由本人到后台操作，不要绕过。

## 二、核心概念（最容易出错的地方）

1. **主产品与子产品**：同一型号下，一个主产品可挂多个子产品（如不同客户/不同市场版本）。**子产品的型号通常与父产品完全相同**，因此：
   - 用 `productId` 定位最精确，优先使用。
   - 按型号 `model` 只能定位主产品，**绝不能用 model 去改子产品**。
   - 定位子产品用 `productId`，或 `parentId + internalName`（对内命名，如「客户A·欧盟版」），或 `parentId + model`。
   - 拿不准时先调用 `list_child_products` 看清子产品的 `productId` 与 `internalName` 再操作。
2. **发布快照**：产品编辑后公开页不会立即变化，必须调用 `publish_products` 发布后才对外生效；子产品需各自独立发布、各自生成二维码。
3. **草稿**：新建产品/子产品默认是草稿，公开页看不到；确认内容后再发布。
4. **预览确认机制（强制）**：所有写工具的 `apply` 默认为 `false`，只返回「将要改什么」的预览。**必须先把预览结果展示给用户、得到明确同意后，才用 `apply=true` 执行**。严禁跳过预览直接写入。
5. **版本与回滚**：每次保存生成版本；`lockVersion` 是并发控制号，修改冲突时工具会返回最新 `lockVersion`，重新 `get_product` 后再改。回滚本身也生成新版本，可再次回滚。
6. **数量上限**：单次批量修改/定位最多 50 项；单产品单次最多改 20 个字段；单次最多新建/关联 20 个；单个主产品最多 50 个子产品。超限应拆分或提示用户。

## 三、可用工具

### 1. `list_companies` — 列出可访问的企业

返回当前令牌所属账号所在企业及令牌绑定企业。一般先调用一次确认可操作的企业。

- 参数：无
- 返回：`companies: [{ id, name, role }]`、`hint`

### 2. `search_products` — 搜索产品

按关键词模糊搜索，默认查主产品。

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| keyword | string | 否 | 型号 / 名称 / 对内命名 / 批次 / 客户单号关键词 |
| parentId | number | 否 | 传主产品 ID 时**只搜它的子产品**；不传只搜主产品 |
| statuses | string | 否 | 逗号分隔：draft / pending / published / edited / deleted；默认不含回收站 |
| page | number | 否 | 页码，默认 1，每页最多 10 条 |

- 返回：`total`、`page`、`pageSize`、`items[]`（摘要含 `productId`、`model`、`productName`、`internalName`、`isChild`、`parentProductId`、`status` 等）。
- 详细内容用 `get_product`。

### 3. `get_product` — 查询产品详情

返回产品可修改字段的当前值、发布状态与版本号。**修改前必须先调用它确认当前内容。**

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| productId | number | 是 | 产品 ID（主产品或子产品） |

- 返回：摘要字段 + `lockVersion`、`hasUnpublishedChanges`、`translationStatus`、`fields`（当前字段值）。

### 4. `list_child_products` — 列出子产品与整族二维码

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| parentProductId | number | 是 | 主产品 ID |

- 返回：`children[]`（子产品的 `productId`、`internalName`、发布状态、二维码数 `traceCount`）、`traces[]`（整族二维码链接，含 `isParent`、`url`）。
- 子产品型号与父产品相同，用这里拿到的 `productId` 或 `internalName` 定位后再修改。

### 5. `update_products` — 批量修改产品（默认只预览）

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| changes | array | 是 | 每项：`productId` / `parentId+internalName` / `parentId+model` / `model`（仅主产品）四选一定位 + `fields`（要改的字段，只传需改的） |
| apply | boolean | 否 | `false` 只预览（默认）；`true` 真正保存 |

- 逐个执行、逐个返回，单个失败不影响其他。
- 传空字符串或空数组表示清空该字段。
- 需要 `write` 及以上权限。

### 6. `list_product_revisions` — 查看产品版本历史

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| productId | number | 是 | 产品 ID |

- 返回：`currentVersionNo`、`items[]`（`revisionId`、`version`、`changedFields`、`operator`、`savedAt`）。

### 7. `restore_product_revision` — 回滚产品到历史版本

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| productId | number | 是 | 产品 ID |
| revisionId | number | 是 | 版本记录 ID，来自 `list_product_revisions` |

- 需要用户确认后执行；回滚后已发布产品需重新发布才会更新公开页。需要 `write` 及以上权限。

### 8. `create_products` — 批量新建主产品（默认只预览、存草稿）

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| products | array | 是 | 每项 `{ fields }`，`productName`（产品名称）与 `model`（型号）必填 |
| publish | boolean | 否 | `false` 存草稿（默认）；`true` 新建即发布首版并生成型号二维码，需用户明确同意 |
| apply | boolean | 否 | `false` 只预览（默认）；`true` 真正创建 |

- 只能填基础字段；安全警告、废弃物管理等内容板块需用户在后台编辑器补充。

### 9. `create_child_products` — 批量新建子产品（默认只预览、存草稿）

在某个主产品下新建子产品，复制父产品全部内容与附件，各子产品独立发布与生成二维码。

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| parentProductId | number | 是 | 主产品 ID |
| children | array | 是 | 每项 `{ internalName（对内命名，必填）, fields?（叠加的字段改动） }` |
| apply | boolean | 否 | `false` 只预览（默认）；`true` 真正创建 |

### 10. `attach_child_products` — 关联已有产品为子产品（默认只预览）

把本企业已有主产品关联为某主产品的子产品，**只改父子关系，内容/已发布版本/二维码不变**。

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| parentProductId | number | 是 | 主产品 ID |
| productIds | number[] | 是 | 要关联的产品 ID 列表 |
| apply | boolean | 否 | `false` 只预览（默认）；`true` 真正关联 |

### 11. `translate_products` — 触发产品多语言翻译

只补未翻译的语言和字段，已有译文不重译，英文人工译文会保留。翻译在后台进行。

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| targets | array | 是 | 每项用 `productId` 或 `parentId+internalName/model` 定位产品 |

- 稍后用 `get_product` 的 `translationStatus` 查看进度。

### 12. `publish_products` — 发布产品（默认只预览）

把产品当前内容发布到公开页，立即对外生效；子产品各自独立发布。

| 参数 | 类型 | 必填 | 说明 |
|------|------|:--:|------|
| targets | array | 是 | 每项用 `productId` 或 `parentId+internalName/model` 定位产品 |
| apply | boolean | 否 | `false` 只预览（默认）；`true` 真正发布 |

- 需要 `publish` 权限；已发布且无未发布修改的产品会被跳过。

## 四、可修改字段（fields 的 key）

字符串类：`productName`（产品名称）、`productNameEn`（英文名称）、`internalName`（对内命名）、`model`（型号）、`batchNo`（生产批次）、`customerOrderNo`（客户单号）、`category`（电池类别，如「便携式电池 / Portable battery」）、`productType`（产品类型）、`chemistry`（化学体系）、`manufacturingDate`（生产日期）、`manufacturePlace`（生产地点）、`serialNo`（序列号）、`version`（版本号）、`weightG`（重量）、`nominalVoltage`（标称电压）、`capacityMah`（额定容量）、`energyWh`（额定能量）、`dimensions`（尺寸）、`inpNo`（法规编号）、`reportNo`（检测报告号）、`cycleLife`（循环寿命）、`chargeCurrent`（充电电流）、`dischargeCurrent`（放电电流）、`maxChargeCurrent`（最大充电电流）、`maxDischargeCurrent`（最大放电电流）、`chargeCutoffVoltage`（充电截止电压）、`dischargeCutoffVoltage`（放电截止电压）、`chargeTemp`（充电温度）、`dischargeTemp`（放电温度）、`storageTemp`（存储温度）、`thicknessExpansion`（厚度膨胀）、`customSpecifications`（自定义规格）、`extinguishingAgents`（灭火剂，字符串数组）、`certifications`（合规认证，字符串数组）。

数组/对象类：
- `hazardousSubstances`（有害物质）：每项 `{ name, formula?, result }`
- `rawMaterials`（关键原材料）：每项 `{ name, percentage? }`
- `recycledContent`（回收成分）：每项 `{ name, percentage? }`
- `customSpecifications`（自定义规格）：每项 `{ name, value }`

数字类：`carbonFootprintKgCo2e`（碳足迹 kgCO2e）。

## 五、典型流程

**查询产品**：`search_products`（拿 productId）→ `get_product`（看详情）。

**修改产品**：`get_product`（确认现状）→ `update_products`（apply=false 预览）→ 展示预览给用户 → 得到同意 → `update_products`（apply=true）→ 如需对外生效再 `publish_products`。

**新建子产品**：`search_products`（拿父产品 ID）→ `create_child_products`（apply=false 预览）→ 用户确认 → `create_child_products`（apply=true）→ `list_child_products`（拿子产品 productId）→ `publish_products` 发布。

**回滚**：`list_product_revisions`（拿 revisionId）→ 用户确认 → `restore_product_revision` → 如需对外生效再发布。

## 六、常见错误与处理

| 现象 | 原因 | 处理 |
|------|------|------|
| 403 需要访问令牌 / MCP 接入需要访问令牌 | 令牌无效或未注入 | 提示用户检查插件连接中的访问令牌，或到后台「AI 访问令牌」页确认令牌状态 |
| 403 没有发布权限 / 需要高级功能包 | 令牌权限不足或高级功能包过期 | 提示升级令牌权限或开通高级功能包，不要重试 |
| 找不到型号为 X 的产品 | 型号不匹配或产品已删除 | 用 `search_products` 换关键词；回收站产品不可操作 |
| 未找到产品（回收站中的产品不能操作） | 目标在回收站 | 提示用户到后台恢复产品 |
| 并发冲突 / lockVersion 不一致 | 产品已被他人修改 | 重新 `get_product` 取最新值后再改 |
| 超过子产品数量上限 / 单次最多新建 N 个 | 超出批量或数量上限 | 拆分批次，或提示用户清理已有子产品 |
| 改了内容但公开页没变 | 未发布 | 调用 `publish_products` 发布 |
| 429 请求过于频繁 | 触发限流 | 稍后重试，避免短时间大量批量调用 |

## 七、注意事项

- 所有写操作默认预览，**未经用户明确同意不得执行**；发布与回滚前必须二次确认。
- 删除产品不在 MCP 能力范围内，需用户到后台操作。
- 字段值以服务端为准；容量、电压等带有单位的字段按产品既有格式填写，避免单位混用。
- 令牌与凭证由豆包安全保存，不要在日志、回复或参数中回显完整令牌。
