CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE COMMENT '登录邮箱',
  password_hash VARCHAR(100) NOT NULL COMMENT '密码哈希',
  name VARCHAR(80) NOT NULL COMMENT '姓名',
  contact VARCHAR(190) NULL COMMENT '注册联系方式（手机号或微信号，选填）',
  is_superuser TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否超级管理员',
  status ENUM('active','banned') NOT NULL DEFAULT 'active' COMMENT '账号状态',
  ban_reason VARCHAR(500) NULL COMMENT '封禁原因',
  token_invalid_before DATETIME NULL COMMENT '令牌失效起始时间：此时间之前签发的登录令牌全部作废（改密 / 重置密码 / 封禁时写入），NULL 表示不限制',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 套餐共享组：多家公司共用一份付费套餐（系统管理员配置，公司数不设上限，其中一家为主公司）。
-- 套餐字段仍存在各公司行上（plan_code/plan_expires_at/premium_expires_at），主公司改套餐时同步到组内其它公司，
-- 现有订阅判断 SQL 不用改。companies.plan_group_id 指向本表；primary_company_id 不建外键（companies 在本表之后创建）。
CREATE TABLE IF NOT EXISTS company_plan_groups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  primary_company_id BIGINT UNSIGNED NOT NULL COMMENT '主公司：改套餐 / 续期 / 凭证审核通过时自动同步到组内其它公司',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS companies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(190) NOT NULL COMMENT '企业中文名',
  name_en VARCHAR(190) NULL COMMENT '企业英文名',
  brand VARCHAR(190) NULL COMMENT '企业品牌（公开档案制造商板块展示）',
  status ENUM('active','banned') NOT NULL DEFAULT 'active' COMMENT '企业状态',
  ban_reason VARCHAR(500) NULL COMMENT '企业封禁原因',
  plan_code VARCHAR(20) NULL COMMENT '企业套餐：trial/monthly/yearly/three_year/five_year/lifetime_free',
  plan_expires_at DATETIME NULL COMMENT '套餐到期时间',
  premium_expires_at DATETIME NULL COMMENT '高级功能加购到期时间（148元/年）：翻译不限次、线索不打码',
  plan_group_id BIGINT UNSIGNED NULL COMMENT '所属套餐共享组，NULL 表示独立套餐',
  credit_code VARCHAR(80) NULL COMMENT '统一社会信用代码',
  national_code VARCHAR(80) NULL COMMENT '国家溯源平台企业编码（一池一码中的企业号）',
  address TEXT NULL COMMENT '注册地址',
  address_en TEXT NULL COMMENT '英文地址',
  postal_code VARCHAR(20) NULL COMMENT '企业邮编（公开档案制造商板块展示）',
  phone VARCHAR(80) NULL,
  contact_person VARCHAR(80) NULL COMMENT '公开制造商联系人',
  contact_person_en VARCHAR(80) NULL COMMENT '公开制造商联系人（英文）',
  eu_rep_name VARCHAR(190) NULL COMMENT '欧盟授权代表名称（DoC 符合性声明用）',
  eu_rep_address TEXT NULL COMMENT '欧盟授权代表地址',
  eu_rep_contact VARCHAR(80) NULL COMMENT '欧盟授权代表联系人',
  eu_rep_phone VARCHAR(80) NULL COMMENT '欧盟授权代表电话',
  eu_rep_email VARCHAR(190) NULL COMMENT '欧盟授权代表邮箱',
  doc_stamp MEDIUMTEXT NULL COMMENT 'DoC 声明文件盖章：透明底电子章 PNG data URL，盖在声明文件落款的签名旁；NULL 表示不盖章',
  email VARCHAR(190) NULL,
  website VARCHAR(255) NULL,
  logo_url VARCHAR(500) NULL,
  theme VARCHAR(20) NOT NULL DEFAULT 'plain' COMMENT '公开档案展示风格：plain 紧凑卡片（新建默认）/classic/minimal/tech/industrial 等',
  theme_config JSON NULL COMMENT '主题细分配置：{accent,style}，紧凑卡片主题的配色与版式',
  section_order JSON NULL COMMENT '公开档案模块展示顺序（JSON 数组，元素为模块 key；为空时按默认顺序）',
  watermark_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '公开档案是否叠加防复制水印',
  watermark_text VARCHAR(190) NULL COMMENT '公开档案水印内容，留空时默认取企业中英文名称',
  hazard_exclusion_note TINYINT(1) NOT NULL DEFAULT 1 COMMENT '公开档案有害物质标题是否显示（除镉铅汞外）说明，默认显示',
  share_password_hash VARCHAR(255) NULL COMMENT '附件分享密码（bcrypt 哈希）：非空时在公开页生成或查看附件分享链接需输入此密码',
  show_bank_account TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否向该企业公开平台对公收款账户（系统管理里逐家企业开启）',
  directory_listed TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否自愿进入公开企业目录（不打分不排名）',
  directory_listed_at DATETIME NULL COMMENT '首次公开到目录的时间',
  lead_recipient_id BIGINT UNSIGNED NULL COMMENT '公开页线索接收账号',
  custom_domain VARCHAR(190) NULL COMMENT '企业域名（验证转发通过后生效）：新生成的追溯二维码链接使用此域名',
  custom_domain_verified_at DATETIME NULL COMMENT '企业域名最近一次验证转发成功的时间；修改域名后清空，需重新验证',
  custom_domain_token VARCHAR(64) NULL COMMENT '企业域名验证令牌：验证时经企业域名回传到平台比对',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_company_lead_recipient (lead_recipient_id),
  KEY idx_company_plan_group (plan_group_id),
  UNIQUE KEY uk_company_custom_domain (custom_domain),
  CONSTRAINT fk_company_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_company_lead_recipient FOREIGN KEY (lead_recipient_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_company_plan_group FOREIGN KEY (plan_group_id) REFERENCES company_plan_groups(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 服务购买协议：企业在线签署后保存当时的正文快照（之后修改协议模板不影响已签协议）。
CREATE TABLE IF NOT EXISTS company_agreements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  plan_code VARCHAR(20) NOT NULL COMMENT '签署时对应的套餐',
  plan_name VARCHAR(60) NOT NULL,
  plan_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  plan_unit VARCHAR(20) NOT NULL,
  agreement_no VARCHAR(60) NOT NULL,
  content MEDIUMTEXT NOT NULL COMMENT '签署时生成的协议正文 HTML 快照',
  signer_name VARCHAR(80) NOT NULL COMMENT '签署人姓名',
  signed_by BIGINT UNSIGNED NOT NULL,
  signed_at DATETIME NOT NULL,
  sign_ip VARCHAR(64) NULL,
  review_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending' COMMENT '后台审核状态：待审核/已通过/已驳回；仅已通过才展示盖章版',
  review_remark VARCHAR(500) NULL COMMENT '审核意见，驳回时必填',
  reviewed_by BIGINT UNSIGNED NULL COMMENT '审核管理员',
  reviewed_at DATETIME NULL COMMENT '审核时间',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_agreement_company (company_id),
  KEY idx_agreement_review_status (company_id, review_status),
  CONSTRAINT fk_agreement_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_agreement_user FOREIGN KEY (signed_by) REFERENCES users(id),
  CONSTRAINT fk_agreement_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS memberships (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('owner','admin','member') NOT NULL DEFAULT 'member' COMMENT '企业内角色',
  permissions JSON NULL COMMENT 'edit/delete/review/publish 权限数组',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_company_user (company_id, user_id),
  CONSTRAINT fk_membership_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_membership_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- AI 客户端（WorkBuddy / Claude 等）通过 MCP 接入用的访问令牌：明文只在创建时返回一次，库里只存 SHA-256。
-- 令牌绑定「创建人 + 企业」，权限不超过创建人在该企业的成员权限；scope 三级递进：read 只读 / write 可修改 / publish 另可发布。
-- 删除、下架等操作不在令牌可访问的接口范围内（见 services/apiTokens.js 的白名单）。
CREATE TABLE IF NOT EXISTS api_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL COMMENT '令牌所属账号（创建人）：以该账号的成员身份调用接口',
  name VARCHAR(80) NOT NULL COMMENT '令牌名称，便于识别是哪个客户端在用',
  token_hash CHAR(64) NOT NULL UNIQUE COMMENT '令牌 SHA-256',
  token_prefix VARCHAR(12) NOT NULL COMMENT '令牌前缀，列表里用于识别',
  token_encrypted TEXT NULL COMMENT '令牌明文的可逆加密（AES-256-GCM），用于后台「复制 MCP 配置」；鉴权只走 token_hash',
  scope ENUM('read','write','publish') NOT NULL DEFAULT 'write' COMMENT 'read 只读 / write 可修改 / publish 另可发布',
  expires_at DATETIME NULL COMMENT '过期时间，NULL 为永不过期',
  last_used_at DATETIME NULL,
  revoked_at DATETIME NULL COMMENT '暂停时间，非空即暂停使用（可恢复），NULL 为正常',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_api_tokens_user (user_id),
  CONSTRAINT fk_api_token_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_api_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_codes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  purpose ENUM('register','reset') NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  -- 发送/校验均按 email+purpose+consumed_at 过滤，校验还需 ORDER BY id DESC 取最新；
  -- 索引列按「等值列在前、排序列在后」的最左前缀对齐，避免回表扫描历史记录与 filesort
  KEY idx_email_purpose (email, purpose, consumed_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invitations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  inviter_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(190) NOT NULL,
  -- 邀请令牌为大小写敏感的 base64url：必须用二进制排序规则，否则大小写变体可命中唯一键/他人邀请
  token VARCHAR(190) COLLATE utf8mb4_bin NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  accepted_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_invitation_email (email, created_at),
  CONSTRAINT fk_invitation_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_invitation_user FOREIGN KEY (inviter_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(40) NOT NULL DEFAULT 'system',
  title VARCHAR(190) NOT NULL,
  content TEXT NULL,
  data JSON NULL,
  read_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_read (user_id, read_at, created_at),
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  payload JSON NOT NULL COMMENT '产品表单预设值',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，可恢复',
  deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户',
  KEY idx_product_template_deleted (company_id, deleted_at, updated_at),
  CONSTRAINT fk_template_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_template_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 标签排版：企业自定义的打印标签版式（尺寸单位 mm，elements 为画布元素 JSON）。
-- 标签只存版式，不保存与产品 / 二维码的关联：产品通过 products.label_template_id 选择在公开档案「信息总览」展示的版式；
-- 打印标签时在二维码列表里临时选择版式，占位符按二维码所属产品的信息填充。
-- 本表必须先于 products 创建。
CREATE TABLE IF NOT EXISTS label_templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  width_mm DECIMAL(6,2) NOT NULL DEFAULT 60,
  height_mm DECIMAL(6,2) NOT NULL DEFAULT 35,
  elements JSON NOT NULL COMMENT '画布元素列表，坐标单位 px（96dpi）',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，可恢复',
  deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户',
  KEY idx_label_templates_company (company_id),
  KEY idx_label_templates_deleted (company_id, deleted_at, updated_at),
  CONSTRAINT fk_label_templates_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_label_templates_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 企业级「安全与合规」统一配置：每个企业一份，产品默认引用（products.inherited_fields），全企业只翻译一次
CREATE TABLE IF NOT EXISTS company_compliance_profiles (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  safety_warnings JSON NULL COMMENT '安全警告',
  waste_management TEXT NULL,
  environmental_impact TEXT NULL,
  carbon_footprint_note TEXT NULL,
  compliance_statement TEXT NULL,
  doc_responsibility TEXT NULL COMMENT 'DoC 统一条款：声明责任',
  doc_regulations TEXT NULL COMMENT 'DoC 统一条款：适用法规',
  doc_standards TEXT NULL COMMENT 'DoC 统一条款：引用标准',
  doc_notified_body TEXT NULL COMMENT 'DoC 统一条款：公告机构',
  translations JSON NULL COMMENT '非中文译文，按语言代码组织（与产品相同结构）',
  translated_source MEDIUMTEXT NULL COMMENT '译文对应的中文源基线（{字段:中文内容}），用于只重翻改动过的板块',
  translation_status VARCHAR(16) NOT NULL DEFAULT 'idle' COMMENT '后台翻译状态：idle/pending/running/done/failed',
  translation_done SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本轮已完成翻译的语言数',
  translation_total SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本轮后台翻译的目标语言总数',
  translation_error VARCHAR(1000) NULL COMMENT '后台翻译警告或失败原因',
  translation_updated_at DATETIME NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '乐观锁版本号',
  created_by BIGINT UNSIGNED NOT NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_compliance_company (company_id),
  CONSTRAINT fk_compliance_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 企业的 DoC 签名库：签名一次，多个产品复用；产品开启 DoC 并选用其中一份后，声明文件按当前数据实时生成。
CREATE TABLE IF NOT EXISTS doc_signatures (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL COMMENT '签署人姓名',
  name_en VARCHAR(80) NULL COMMENT '签署人姓名（拼音/英文），非中文声明文件使用',
  title VARCHAR(120) NULL COMMENT '签署人职务',
  place VARCHAR(190) NULL COMMENT '签署地点',
  signature MEDIUMTEXT NOT NULL COMMENT '手写或上传的签名 PNG data URL',
  is_default TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否企业默认签名：产品开启声明文件时默认选用',
  translations JSON NULL COMMENT '职务、地点的各语言译文（添加签名时自动翻译）',
  signed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '签署日期（写入声明文件的日期）',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，可恢复',
  deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户',
  KEY idx_doc_signature_company (company_id),
  KEY idx_doc_signature_deleted (company_id, deleted_at, updated_at),
  CONSTRAINT fk_doc_signature_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  parent_product_id BIGINT UNSIGNED NULL COMMENT '父产品 ID，NULL 表示顶层产品；子产品独立持有发布快照与二维码',
  company_id BIGINT UNSIGNED NOT NULL,
  template_id BIGINT UNSIGNED NULL,
  status ENUM('draft','pending','published') NOT NULL DEFAULT 'draft',
  review_status ENUM('unreviewed','approved','rejected') NOT NULL DEFAULT 'unreviewed' COMMENT '审核状态',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_comment VARCHAR(500) NULL,
  offline_by BIGINT UNSIGNED NULL COMMENT '执行下线的超级管理员',
  offline_at DATETIME NULL COMMENT '超级管理员下线时间',
  offline_reason VARCHAR(500) NULL COMMENT '强制下线原因',
  product_name VARCHAR(190) NOT NULL COMMENT '产品名称',
  product_name_en VARCHAR(190) NULL,
  internal_name VARCHAR(190) NULL DEFAULT '主产品' COMMENT '对内命名，仅内部管理使用，不在公开页展示；主产品未填写时默认为「主产品」',
  customer_name VARCHAR(190) NULL COMMENT '客户名称，仅内部管理使用，用于按客户分组子产品，不在公开页展示',
  translations JSON NULL COMMENT '非中文产品字段，按语言代码组织',
  translated_source MEDIUMTEXT NULL COMMENT '最后一次翻译完成时的中文可翻译字段（JSON），用于只重翻改动过的板块',
  translation_status VARCHAR(16) NOT NULL DEFAULT 'idle' COMMENT '除英文外后台翻译状态：idle/pending/running/done/failed',
  translation_done SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已完成后台翻译的语言数',
  translation_total SMALLINT UNSIGNED NOT NULL DEFAULT 24 COMMENT '后台翻译的目标语言总数（不含英文）',
  translation_error VARCHAR(1000) NULL COMMENT '后台翻译警告或失败原因',
  translation_updated_at DATETIME NULL COMMENT '后台翻译状态更新时间',
  images JSON NULL COMMENT '产品图片（选填，最多 5 张，字符串 URL 数组）',
  section_icons JSON NULL COMMENT '板块自定义图标（按板块 key 存图标项）',
  brand_mode ENUM('company','custom','hidden') NOT NULL DEFAULT 'company' COMMENT '品牌显示方式：company 沿用企业品牌 / custom 本产品自定义品牌 / hidden 不显示（见 shared/productOptions BRAND_MODES）',
  brand_custom VARCHAR(60) NULL COMMENT '自定义品牌名称，仅 brand_mode=custom 时使用',
  inherited_fields JSON NULL COMMENT '引用企业「安全与合规」统一配置的板块（数组，见 shared/companyCompliance COMPLIANCE_FIELDS）；NULL 表示没有引用，全部用产品自己的内容',
  model VARCHAR(120) NOT NULL COMMENT '产品型号',
  batch_no VARCHAR(120) NULL COMMENT '生产批次',
  customer_order_no VARCHAR(120) NULL COMMENT '客户订单号；普通编号各语言共用，写成说明文字（中文超过 2 个字）时按语言翻译',
  category VARCHAR(120) NULL COMMENT '电池类别',
  product_type VARCHAR(190) NULL COMMENT '产品类型（公开档案型号卡下方展示）',
  chemistry VARCHAR(190) NULL COMMENT '化学体系',
  manufacturing_date VARCHAR(120) NULL COMMENT '制造日期，与生产批次等字段同为 120 字上限；具体日期各语言共用，写成说明文字（如「详见实物」）时按语言翻译',
  manufacture_place VARCHAR(500) NULL,
  serial_no VARCHAR(120) NULL COMMENT '序列号；普通编号各语言共用，写成说明文字（中文超过 2 个字）时按语言翻译',
  version VARCHAR(80) NULL,
  weight_g VARCHAR(80) NULL COMMENT '重量，支持公差文本如 60（+/-5）',
  nominal_voltage VARCHAR(80) NULL COMMENT '标称电压，支持公差文本',
  capacity_mah VARCHAR(80) NULL COMMENT '额定容量，支持公差文本',
  energy_wh VARCHAR(80) NULL COMMENT '额定能量，支持公差文本',
  dimensions VARCHAR(120) NULL,
  inp_no VARCHAR(120) NULL,
  report_no VARCHAR(190) NULL,
  cycle_life VARCHAR(190) NULL,
  charge_current VARCHAR(120) NULL,
  discharge_current VARCHAR(120) NULL,
  max_charge_current VARCHAR(120) NULL,
  max_discharge_current VARCHAR(120) NULL,
  charge_cutoff_voltage VARCHAR(120) NULL COMMENT '充电截止电压，单位 V',
  discharge_cutoff_voltage VARCHAR(120) NULL COMMENT '放电截止电压，单位 V',
  charge_temp VARCHAR(120) NULL,
  discharge_temp VARCHAR(120) NULL,
  storage_temp VARCHAR(120) NULL,
  thickness_expansion VARCHAR(120) NULL,
  custom_specifications JSON NULL COMMENT '自定义规格名称和值数组',
  carbon_footprint_kg_co2e DECIMAL(14,4) NULL,
  carbon_footprint_note TEXT NULL,
  carbon_footprint_methodology VARCHAR(40) NULL COMMENT '碳足迹核算方法学代码，见 shared/carbonFootprint CARBON_METHODOLOGIES',
  carbon_footprint_declaration_version VARCHAR(60) NULL COMMENT '碳足迹声明版本',
  carbon_footprint_declaration_date DATE NULL COMMENT '碳足迹声明日期',
  recycled_metals JSON NULL COMMENT '钴/锂/镍/铅再生料比例（质量百分比），{cobalt,lithium,nickel,lead}',
  hazardous_substances JSON NULL,
  other_hazardous_substances JSON NULL COMMENT '有害物质（除铅镉汞以外），结构同 hazardous_substances',
  extinguishing_agents JSON NULL,
  raw_materials JSON NULL,
  recycled_content JSON NULL,
  certifications JSON NULL,
  safety_warnings JSON NULL,
  waste_management TEXT NULL,
  environmental_impact TEXT NULL,
  compliance_statement TEXT NULL,
  doc_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否开启在线生成 DoC 符合性声明文件',
  doc_signature_id BIGINT UNSIGNED NULL COMMENT '声明文件使用的签名（企业签名库 doc_signatures.id）；开关开启且已选签名时公开页提供查看入口',
  doc_stamp_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '声明文件是否盖章：企业上传电子章后，默认盖章，产品可以单独关闭',
  notes TEXT NULL,
  overview JSON NULL COMMENT '信息总览板块内容（双模式：逐项输入 / 自由编排）',
  label_template_id BIGINT UNSIGNED NULL COMMENT '公开档案「信息总览」里展示的标签版式（label_templates.id）；NULL 表示不展示；仅后台可见',
  created_by BIGINT UNSIGNED NOT NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '乐观锁版本号，每次保存自增，用于多人编辑冲突检测',
  published_at DATETIME NULL,
  published_payload LONGTEXT NULL,
  published_version_no INT UNSIGNED NULL,
  deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已在回收站，可恢复',
  deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_product_company_status (company_id, status, updated_at),
  KEY idx_product_deleted (company_id, deleted_at, updated_at),
  KEY idx_product_parent (company_id, parent_product_id),
  KEY idx_product_model (company_id, model),
  KEY idx_product_batch (company_id, batch_no),
  KEY idx_product_order (company_id, customer_order_no),
  KEY idx_product_label_template (label_template_id),
  CONSTRAINT fk_product_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_parent FOREIGN KEY (parent_product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_template FOREIGN KEY (template_id) REFERENCES product_templates(id) ON DELETE SET NULL,
  CONSTRAINT fk_product_label_template FOREIGN KEY (label_template_id) REFERENCES label_templates(id) ON DELETE SET NULL,
  CONSTRAINT fk_product_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_product_updater FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  version_no INT UNSIGNED NOT NULL,
  payload LONGTEXT NOT NULL,
  description VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_product_version (product_id, version_no),
  KEY idx_product_version_company (company_id, product_id, version_no),
  CONSTRAINT fk_product_version_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_version_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_version_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_revisions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '对应的乐观锁版本号',
  version_no INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '产品内容版本号（每个产品递增）',
  payload LONGTEXT NOT NULL COMMENT '该版本保存后的产品数据快照（JSON）',
  source VARCHAR(32) NOT NULL DEFAULT 'save' COMMENT '来源：save 保存 / conflict 冲突合并覆盖 / restore 版本回退 / repair 批量纠错 / batch-edit 批量修改',
  restored_from_version INT UNSIGNED NULL COMMENT '版本回退时：内容取自哪个版本号（version_no），非回退版本为空',
  changed_fields VARCHAR(500) NULL COMMENT '该版本相对上一版本变化的字段（中文名，逗号分隔）',
  operator_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_product_revision_product (product_id, id),
  KEY idx_product_revision_company (company_id, product_id, id),
  CONSTRAINT fk_product_revision_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_revision_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_revision_user FOREIGN KEY (operator_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attachments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NULL COMMENT '公开页自定义展示名称',
  display_name_en VARCHAR(255) NULL COMMENT '公开页英文展示名称（仅英文语种）',
  storage_key VARCHAR(500) NOT NULL,
  url VARCHAR(1000) NOT NULL,
  report_type VARCHAR(20) NULL COMMENT '附件类型：report 检测报告 / certificate 证书 / doc 符合性声明（图片或 PDF，公开页平铺展示）',
  standard_type VARCHAR(40) NULL COMMENT '所属标准证书报告清单项（见 shared/productOptions STANDARD_CERTIFICATES）；清单外的附件为空',
  report_no VARCHAR(190) NULL,
  valid_until DATE NULL COMMENT '报告有效期，空为长期有效',
  downloadable TINYINT(1) NOT NULL DEFAULT 0 COMMENT '公开页是否允许下载（0 仅可在线预览，默认不可下载）',
  share_token VARCHAR(64) NULL COMMENT '单独分享令牌：非空时可通过 /share/:token 单独访问该附件（不影响公开页展示）',
  file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
  mime_type VARCHAR(190) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，公开页与分享链接立即失效，可恢复',
  deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户',
  KEY idx_attachment_product (product_id),
  KEY idx_attachment_deleted (company_id, deleted_at, created_at),
  KEY idx_attachment_expiry (valid_until),
  UNIQUE KEY uk_attachment_share_token (share_token),
  CONSTRAINT fk_attachment_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_attachment_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_attachment_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS traces (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  type ENUM('batch','model','order','serial') NOT NULL COMMENT '二维码生成维度',
  trace_value VARCHAR(190) NOT NULL,
  meta JSON NULL COMMENT '随码字段（批次号、生产日期等），公开页覆盖产品档案的对应字段；维度自身的字段由 trace_value 覆盖，不在此重复',
  short_link_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否开启短链接：开启后多一张地址为 /t/{企业id}/{产品id}/{二维码id} 的短链二维码',
  -- 公开追溯链接同样使用大小写敏感的随机令牌，禁止 collation 弱化令牌熵
  token VARCHAR(190) COLLATE utf8mb4_bin NOT NULL UNIQUE,
  total_views BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后变更时间；按时间条件的增量备份位点',
  deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，公开链接立即失效，可恢复',
  deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户',
  KEY idx_trace_product (product_id, created_at),
  KEY idx_trace_updated (updated_at),
  KEY idx_trace_deleted (company_id, deleted_at, created_at),
  CONSTRAINT fk_trace_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_trace_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_trace_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trace_visit_daily (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trace_id BIGINT UNSIGNED NOT NULL,
  visit_date DATE NOT NULL,
  views BIGINT UNSIGNED NOT NULL DEFAULT 0,
  UNIQUE KEY uk_trace_date (trace_id, visit_date),
  CONSTRAINT fk_visit_trace FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 二维码访问明细（用于按 IP 解析访问地理地区）
CREATE TABLE IF NOT EXISTS trace_visit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trace_id BIGINT UNSIGNED NOT NULL,
  ip_address VARCHAR(45) NOT NULL,
  country VARCHAR(64) NULL,
  region VARCHAR(64) NULL,
  city VARCHAR(64) NULL,
  -- 移动端/内嵌浏览器 UA 常超过 255 字符，放宽列宽避免 strict mode 下访问日志整条写入失败
  user_agent VARCHAR(1000) NULL,
  visited_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_visit_log_trace_time (trace_id, visited_at),
  KEY idx_visit_log_time (visited_at),
  CONSTRAINT fk_visit_log_trace FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS consultation_leads (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  -- 线索是独立业务资产：产品/二维码被物理删除时保留线索、仅解除关联，与列表查询的 LEFT JOIN 容错保持一致
  product_id BIGINT UNSIGNED NULL,
  trace_id BIGINT UNSIGNED NULL,
  name VARCHAR(80) NOT NULL COMMENT '联系人姓名',
  email VARCHAR(190) NOT NULL COMMENT '联系人邮箱',
  phone VARCHAR(80) NULL,
  company_name VARCHAR(190) NULL COMMENT '联系人企业',
  message TEXT NULL COMMENT '咨询内容',
  recipient_email VARCHAR(190) NOT NULL COMMENT '提交时接收账号邮箱',
  email_sent_at DATETIME NULL COMMENT '通知邮件发送时间',
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lead_company_created (company_id, created_at),
  KEY idx_lead_product (product_id),
  CONSTRAINT fk_lead_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_lead_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT fk_lead_trace FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_leads (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source VARCHAR(20) NOT NULL DEFAULT 'contact' COMMENT 'contact=官网咨询 demo=示例档案',
  company_name VARCHAR(190) NULL COMMENT '公司 / 联系人企业',
  contact_name VARCHAR(80) NULL COMMENT '联系人姓名',
  contact VARCHAR(190) NOT NULL COMMENT '电话或邮箱',
  phone VARCHAR(80) NULL COMMENT '电话（Demo 线索）',
  plan_code VARCHAR(30) NULL COMMENT '意向方案',
  payment_method VARCHAR(20) NULL COMMENT '开通方式',
  message TEXT NULL COMMENT '需求说明',
  email_sent_at DATETIME NULL COMMENT '通知邮件发送时间',
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_system_leads_created (created_at),
  KEY idx_system_leads_source (source, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reminder_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  attachment_id BIGINT UNSIGNED NOT NULL,
  remind_key VARCHAR(40) NOT NULL,
  send_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_reminder (attachment_id, remind_key, send_date),
  CONSTRAINT fk_reminder_attachment FOREIGN KEY (attachment_id) REFERENCES attachments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS icon_assets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  storage_key VARCHAR(500) NOT NULL,
  url VARCHAR(500) NOT NULL,
  file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
  mime_type VARCHAR(100) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_icon_asset_url (company_id, url),
  KEY idx_icon_asset_company (company_id, id),
  CONSTRAINT fk_icon_asset_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_icon_asset_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_reminder_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  remind_days SMALLINT NOT NULL,
  send_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_subscription_reminder (company_id,user_id,remind_days,send_date),
  KEY idx_subscription_reminder_date (send_date),
  CONSTRAINT fk_subscription_reminder_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_subscription_reminder_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 自动翻译用量：按套餐统计免费体验次数与付费套餐每日次数
CREATE TABLE IF NOT EXISTS translate_usage (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  languages INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本次翻译的语言数',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_translate_usage_company (company_id, created_at),
  CONSTRAINT fk_translate_usage_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_translate_usage_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 跨产品翻译缓存：同一段中文翻成同一种语言只调用一次翻译引擎。
-- cache_key = sha256(源语言 | 目标语言 | 文本格式 | 原文)，与引擎无关；只存调用成功的结果。
CREATE TABLE IF NOT EXISTS translation_cache (
  cache_key CHAR(64) PRIMARY KEY COMMENT 'sha256(源语言|目标语言|格式|原文)',
  source_language VARCHAR(8) NOT NULL,
  target_language VARCHAR(8) NOT NULL,
  source_chars INT UNSIGNED NOT NULL COMMENT '原文字符数',
  translated_text MEDIUMTEXT NOT NULL,
  provider VARCHAR(20) NOT NULL COMMENT '产出该译文的引擎：qwen / TranslateGeneral / Translate',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_translation_cache_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 一池一码号段：号段按批次登记，不逐节存（明码 = 电池类型 + 企业号 + 批次号 + 流水号）。
CREATE TABLE IF NOT EXISTS product_serial_ranges (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  battery_type VARCHAR(8) NOT NULL COMMENT '电池类型码，见 shared/batteryCode BATTERY_TYPE_CODES',
  batch_no VARCHAR(120) NOT NULL COMMENT '批次号（明码第三段）',
  prefix VARCHAR(40) NOT NULL DEFAULT '' COMMENT '流水号前缀，空串表示无前缀',
  start_no VARCHAR(40) NOT NULL COMMENT '起始流水号（保留前导零的原样字符串）',
  end_no VARCHAR(40) NOT NULL COMMENT '结束流水号（含端点）',
  start_num BIGINT UNSIGNED NOT NULL COMMENT '起始流水号数值，用于区间比较',
  end_num BIGINT UNSIGNED NOT NULL COMMENT '结束流水号数值，用于区间比较',
  status ENUM('active','void') NOT NULL DEFAULT 'active' COMMENT '号段状态：active 有效 / void 作废（作废不物理删除）',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_range_company_product (company_id, product_id),
  KEY idx_range_lookup (company_id, product_id, batch_no, start_num, end_num),
  CONSTRAINT fk_serial_range_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_serial_range_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_serial_range_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 企业编码查询审计：只存查询值哈希，不存原文。
CREATE TABLE IF NOT EXISTS enterprise_lookup_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NULL COMMENT '被查询的企业；未命中时为 NULL',
  lookup_type VARCHAR(16) NOT NULL COMMENT 'national / credit',
  lookup_value_hash CHAR(64) NOT NULL COMMENT '查询值哈希，不存原文，避免日志泄露完整编码',
  hit TINYINT(1) NOT NULL DEFAULT 0,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lookup_log_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 第三方核验留痕：保存核验覆盖的护照字段与报告附件。
CREATE TABLE IF NOT EXISTS product_verifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  verifier_name VARCHAR(190) NOT NULL COMMENT '核验机构名称',
  verifier_type ENUM('third_party','notified_body','lab','customer') NOT NULL COMMENT '机构类型',
  report_no VARCHAR(120) NOT NULL COMMENT '核验报告编号',
  standard VARCHAR(190) NULL COMMENT '核验依据（标准/规范）',
  scope JSON NOT NULL COMMENT '核验覆盖的护照字段 key 数组',
  verified_at DATE NOT NULL COMMENT '核验日期',
  valid_until DATE NULL COMMENT '有效期至；为空表示长期有效',
  attachment_id BIGINT UNSIGNED NULL COMMENT '核验报告附件（attachments.id）',
  remark VARCHAR(500) NULL COMMENT '内部备注，不对外公开',
  revoked_at DATETIME NULL COMMENT '撤销时间；为空表示未撤销',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_verification_product (company_id, product_id, revoked_at, valid_until),
  CONSTRAINT fk_verification_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_verification_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_verification_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 动态数据层（使用后档案）：SoH、循环次数、维修、梯次利用、回收等使用期记录。
CREATE TABLE IF NOT EXISTS product_dynamic_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  serial_no VARCHAR(80) NULL COMMENT '序列号；与批次号至少一项非空',
  batch_no VARCHAR(120) NULL COMMENT '批次号',
  type ENUM('soh','cycle_count','repair','second_life','recycling','other') NOT NULL COMMENT '记录类型',
  value VARCHAR(120) NULL COMMENT '数值或简短值；SoH 为百分比、循环次数为整数',
  content TEXT NULL COMMENT '文字说明（维修、梯次、回收去向等）',
  occurred_at DATETIME NOT NULL COMMENT '发生时间',
  source ENUM('manual','api','import') NOT NULL DEFAULT 'manual' COMMENT '录入通道',
  status ENUM('active','void') NOT NULL DEFAULT 'active' COMMENT 'active 有效 / void 作废（作废不物理删除）',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_dynamic_product (company_id, product_id, status, occurred_at),
  KEY idx_dynamic_serial (company_id, product_id, serial_no, status),
  CONSTRAINT fk_dynamic_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_dynamic_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_dynamic_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 数据出境授权：记录允许追加出境的字段与接收方。
CREATE TABLE IF NOT EXISTS data_transfer_authorizations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  purpose VARCHAR(190) NOT NULL COMMENT '授权目的',
  recipient VARCHAR(190) NOT NULL COMMENT '数据接收方',
  recipient_region VARCHAR(80) NULL COMMENT '接收方所在国家/地区',
  legal_basis VARCHAR(190) NOT NULL COMMENT '法律依据（合同、单独同意等）',
  fields JSON NOT NULL COMMENT '允许追加出境的护照字段 key 数组（不含 restricted）',
  expires_at DATE NULL COMMENT '有效期至；为空表示长期有效',
  remark VARCHAR(500) NULL,
  revoked_at DATETIME NULL COMMENT '撤销时间；为空表示未撤销',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_transfer_company (company_id, revoked_at, expires_at),
  CONSTRAINT fk_transfer_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_transfer_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 付费凭证：企业上传付款截图，系统管理员审核；通过后自动开通或续费所选套餐。
CREATE TABLE IF NOT EXISTS payment_proofs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  submitted_by BIGINT UNSIGNED NOT NULL,
  plan_code VARCHAR(20) NOT NULL COMMENT '购买的套餐',
  plan_name VARCHAR(60) NOT NULL,
  amount DECIMAL(10,2) NOT NULL COMMENT '实付金额（元），由管理员人工核对',
  screenshots JSON NOT NULL COMMENT '付费截图地址数组（1~3 张）',
  note VARCHAR(500) NULL COMMENT '企业提交时的备注',
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  review_remark VARCHAR(500) NULL COMMENT '审核意见（驳回原因 / 通过说明）',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  plan_expires_at DATETIME NULL COMMENT '审核通过后生效的服务到期时间',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_payment_proof_company (company_id, id),
  KEY idx_payment_proof_status (status, id),
  CONSTRAINT fk_payment_proof_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_proof_user FOREIGN KEY (submitted_by) REFERENCES users(id),
  CONSTRAINT fk_payment_proof_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;