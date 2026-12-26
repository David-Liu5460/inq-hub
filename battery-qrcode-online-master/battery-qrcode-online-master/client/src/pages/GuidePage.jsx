import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { message } from 'antd';
import {
  ArrowRightOutlined, BarChartOutlined, BellOutlined, BookOutlined,
  CheckCircleFilled, CheckOutlined, CloseOutlined, DashboardOutlined, DownloadOutlined,
  EditOutlined, EyeOutlined, FileExcelOutlined, FileProtectOutlined, FileTextOutlined, GlobalOutlined, HistoryOutlined, InfoCircleOutlined,
  LinkOutlined, MailOutlined, MenuOutlined, MessageOutlined, PlusOutlined, ProductOutlined, QrcodeOutlined, RobotOutlined, RollbackOutlined,
  SafetyCertificateOutlined, SearchOutlined, SettingOutlined, SwapOutlined, TagOutlined, TeamOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { IcpFiling } from '../components/FloatingActions';
import {
  ContentBlockShot, DashboardShot, LanguageShot, ProductsShot, ProductFormShot,
  PublishShot, QrGenerateShot, ReportAttachmentShot, TracesShot,
} from '../components/GuideShots';
import {
  DemoCreateChild, DemoCreateProduct, DemoCreateQr, DemoPreviewProduct, DemoPublishProduct,
} from '../components/GuideDemos';
import {
  DemoAnalytics, DemoCreateCompany, DemoInviteMember, DemoLeads, DemoMemberPermission,
  DemoThemeSettings, DemoTranslation,
} from '../components/GuideDemos2';
import {
  DemoCompanyProfile, DemoExcelImport, DemoNotification, DemoProductLifecycle,
  DemoReportReminder, DemoTransferOwner, DemoUseTemplate,
} from '../components/GuideDemos3';
import {
  DemoApiTokens, DemoCompliance, DemoComplianceTools, DemoDoc, DemoEuQr, DemoLabels, DemoLookup,
} from '../components/GuideDemos4';
import './landing.css';
import LandingMobileNav from '../components/LandingMobileNav';
import './faq.css';
import './guide.css';

const chapters = [
  { id: 'overview', title: '平台概览与快速上手', icon: BookOutlined, group: '开始使用' },
  { id: 'dashboard', title: '工作台', icon: DashboardOutlined, group: '功能模块' },
  { id: 'products', title: '产品信息', icon: ProductOutlined, group: '功能模块' },
  { id: 'compliance', title: '安全与合规（企业统一配置）', icon: SafetyCertificateOutlined, group: '功能模块' },
  { id: 'doc', title: '在线 DoC 声明文件', icon: FileTextOutlined, group: '功能模块' },
  { id: 'labels', title: '标签管理与打印', icon: TagOutlined, group: '功能模块' },
  { id: 'compliance-tools', title: '合规工具箱', icon: FileProtectOutlined, group: '功能模块' },
  { id: 'lookup', title: '公开查询与企业目录', icon: SearchOutlined, group: '功能模块' },
  { id: 'create', title: '创建产品（详细）', icon: PlusOutlined, group: '重点教程' },
  { id: 'create-flow', title: '· 从零到扫码五步', icon: ThunderboltOutlined, group: '重点教程', sub: true },
  { id: 'create-editor', title: '· 编辑器与模板', icon: EditOutlined, group: '重点教程', sub: true },
  { id: 'create-tabs', title: '· 五个内容标签页', icon: FileTextOutlined, group: '重点教程', sub: true },
  { id: 'create-i18n', title: '· 多语言与翻译', icon: GlobalOutlined, group: '重点教程', sub: true },
  { id: 'create-blocks', title: '· 内容区块与图片', icon: FileProtectOutlined, group: '重点教程', sub: true },
  { id: 'create-save', title: '· 保存、预览与发布', icon: SafetyCertificateOutlined, group: '重点教程', sub: true },
  { id: 'eu-qr', title: '· 欧盟电池二维码页面必备信息', icon: SafetyCertificateOutlined, group: '重点教程', sub: true },
  { id: 'create-child', title: '· 创建子产品', icon: TeamOutlined, group: '重点教程', sub: true },
  { id: 'templates', title: '产品模板', icon: FileTextOutlined, group: '功能模块' },
  { id: 'traces', title: '访问统计', icon: BarChartOutlined, group: '功能模块' },
  { id: 'leads', title: '线索收集', icon: MailOutlined, group: '功能模块' },
  { id: 'members', title: '成员与企业', icon: TeamOutlined, group: '功能模块' },
  { id: 'api-tokens', title: 'AI 访问令牌', icon: RobotOutlined, group: '功能模块' },
  { id: 'notifications', title: '站内信', icon: BellOutlined, group: '功能模块' },
];

const modules = [
  {
    id: 'dashboard', icon: DashboardOutlined, title: '工作台', path: '/dashboard',
    lead: '登录后的首页，让企业的产品数据、报告预警和发布进度一目了然。',
    points: [
      ['四张数据卡', '产品档案（含已发布数）、追溯二维码数、今日访问（含累计）、报告预警数。'],
      ['报告有效期预警', '列出 30 天内到期或已过期的报告，含产品、报告名称、编号、有效期与状态；点击「去处理」直接跳转到对应产品的高亮附件。'],
      ['最近更新', '按更新时间展示产品及「已发布 / 待发布 / 草稿」状态。'],
      ['发布流程引导', '三步卡片：建立产品档案 → 直接发布 → 生成追溯二维码。'],
    ],
    tip: '建议每次登录先看「报告预警」区，及时更新即将过期的检测报告并重新发布。',
  },
  {
    id: 'products', icon: ProductOutlined, title: '产品信息', path: '/products',
    lead: '整个平台的核心页面：维护全部电池产品档案、发布、复制、导入导出，并从这里生成二维码。',
    points: [
      ['新建 / 编辑', '有「编辑信息」权限的成员可点击「新建产品」打开编辑抽屉；列表操作列提供预览、编辑、复制产品（需填新的产品名称与型号；有多家企业时可选择「目标企业」直接复制过去）。'],
      ['新建时自动预填', '点「新建产品」会自动套用模板把规格、材料、安全与合规等内容填好，只需改成实际产品的名称、型号、批次和规格。默认用系统预置的「聚合物锂离子电池模板」；在抽屉顶部选过别的模板后，下次新建会沿用该模板；清空模板选择则下次从空白开始。预填的是通用参数，保存前请逐项核对。'],
      ['搜索与筛选', '按型号、名称、批次或客户单号搜索；状态可多选「草稿 / 待发布 / 已编辑 / 已发布 / 已删除」。'],
      ['发布与版本', '「直接发布」立即更新公开档案，仅保留最近 3 个发布版本；支持回退公开版本、回退历史版本、下架发布。'],
      ['行展开面板', '点击产品行的空白处展开（按钮 / 链接不会触发展开），分「发布二维码」「子产品」两个标签管理该产品的二维码与子产品。'],
      ['二维码', '按型号 / 批次号 / 客户单号生成，「一键补齐」可批量生成；每张二维码可「查看二维码」下载图片，或点「打印标签」选一个版式按该产品的信息打印。'],
      ['子产品', '「添加子产品」下拉：新建子产品（以主产品当前内容与附件为模板）或关联已有产品（把其它主产品转为它的子产品）；单个产品最多 50 个子产品。'],
      ['批量操作', '批量发布（失败项可重试）、批量导出、Excel 批量导入。批量导出最多选 200 个主产品，勾选主产品时会连同它的子产品及各自全部二维码一起导出，Excel 含「产品清单」「二维码明细」两个工作表，并附主二维码图片；产品清单增加「产品层级 / 所属主产品 / 对内命名」列，单次二维码图片上限 5000 张，超过时请分批导出。批量操作栏仅创建人 / 管理员或有「发布信息」权限的成员可见。'],
      ['翻译进度', '列表「语言翻译」列展示补齐英文 / 已翻译 N 种语言进度；首次发布会自动翻译其余 24 种语言，也可点击「主动翻译」。'],
    ],
    tip: '删除主产品会进入回收站，附件、二维码与访问统计一并保留，公开页立即关闭；在状态筛选勾选「已删除」可恢复。子产品的删除是永久删除，不进回收站。',
  },
  {
    id: 'compliance', icon: SafetyCertificateOutlined, title: '安全与合规', path: '/compliance',
    lead: '全企业共用一份安全与合规内容：产品默认引用，改一次全部产品的公开页立即生效，并且只翻译一次。需要「编辑信息」权限才能查看和修改。',
    points: [
      ['五个板块', '安全警告、废旧电池预防与管理、有害物质的环境与健康影响、碳足迹核算说明、符合性声明。新企业已预置常用内容与固定译文，碳足迹核算说明留空由企业自己填写。'],
      ['内容语言', '顶部「内容语言」切换语种：中文下可改条目、顺序与模式，其它语言只能修改文字，不能改结构。'],
      ['保存', '改动过的板块自动重译英文和已翻译的语言；没改动的板块只补英文空缺。若他人先保存过，会提示「该配置已被他人更新」，需要重新加载。'],
      ['翻译全部语言', '按钮始终显示，只补尚未翻译的语言和未译出的字段，已有译文不会重翻；翻译进行中不能保存，完成后提示「翻译完成，全部产品的公开页已更新」。'],
      ['谁能编辑', '创建人、管理员，以及拥有「编辑信息」权限的成员；没有该权限的成员看不到这个页面。'],
    ],
    tip: '生效范围：所有「使用企业统一配置」的产品立即更新，不需要重新发布。个别产品需要专属内容时，到产品表单的「安全与合规」页签打开该板块的「自定义内容」开关。',
  },
  {
    id: 'doc', icon: FileTextOutlined, title: '在线 DoC 声明文件', path: '/doc-config',
    lead: '按 EU 2023/1542 附件 IX 格式实时生成符合性声明：产品与企业资料自动填入，条款、签名和电子章由企业统一维护，不需要逐个产品制作 PDF。',
    points: [
      ['DoC 统一配置', '在「安全与合规 → DoC 统一配置」维护全企业共用的声明条款（中文保存后自动翻译，其它语言也可直接修改）、欧盟联系人（欧盟授权代表、欧盟代理联系人）、签名库与电子章。产品型号、企业资料由系统自动填入，不在这里维护。'],
      ['签名库', '在「签名管理」里新增手写签名，可设一份为企业默认签名。多个签署人可各存一份；产品开启在线 DoC 时默认选用默认签名，也可以单独改选。签署日期取添加当天，写在声明文件落款处。'],
      ['电子章', '在「盖章」页上传透明底 PNG / WebP 电子章，全企业声明文件默认都会把电子章盖在签名上；白底或纯色底图片会自动去背景。上传即生效，不需要逐个产品设置。'],
      ['产品端开关', '在产品编辑页「安全与合规」页签开启「在线生成 DoC 声明文件」并选择签名；企业已上传电子章时，个别不需要盖章的产品可以关闭「声明文件盖章」。公开护照页会出现「查看声明文件」入口，支持多语言与打印 / 另存为 PDF。'],
    ],
    tip: '声明文件按当前产品与企业数据实时生成：企业条款、签名或电子章改动后立即反映到声明文件；产品资料、认证信息等改动仍需按产品发布规则重新发布，才会更新公开页与公开声明。',
  },
  {
    id: 'labels', icon: TagOutlined, title: '标签管理', path: '/labels',
    lead: '设计可打印的产品标签：文字、二维码、法规图标、方框、图片自由排版，按毫米尺寸打印或导出 PDF；标签管理只保存版式，打印和展示时再用产品信息动态生成标签图片。',
    points: [
      ['新建与排版', '选预设尺寸（如 60 × 35 mm、60 × 45 mm 多信息标签、A6）或自定义 10–300 mm；占位符按所选产品或已锁定的二维码填充；点击元素可拖拽，方向键微调。'],
      ['打印与导出', '「打印」「导出 PDF」；「按流水号批量导出」用扫码枪逐个扫描或粘贴流水号，每个流水号生成一张标签，单次最多 5000 个，超过 1000 张自动分成多个文件。'],
      ['打印某一张二维码的标签', '在「产品信息」展开面板的二维码列表点「打印标签」，选一个版式即可预览、打印或导出 PDF：型号、名称、企业信息取所属产品与企业资料，批次号 / 客户单号按这张二维码的维度值自动填充，标签上的追溯链接就是这张二维码的链接。'],
      ['展示在信息总览', '在产品编辑页「识别与制造」页签打开「在信息总览展示标签」并选择版式：扫码打开的公开档案会在信息总览上方显示按该产品信息渲染的标签图片，保存后实时生效，不需要重新发布。'],
      ['限制与权限', '每个企业最多保存 30 个排版，单个排版最多 200 个元素；保存与选择版式需「编辑信息」权限，删除需「删除信息」权限。'],
    ],
    tip: '标签排版与「下载二维码」是两条独立路径：只需要一张二维码图片时，用二维码弹窗里的「下载二维码」即可。',
  },
  {
    id: 'templates', icon: FileTextOutlined, title: '产品模板', path: '/templates',
    lead: '把常用电池体系的规格、材料与合规说明沉淀为模板，新建产品时一键自动填写。',
    points: [
      ['新建模板', '填写模板名称与说明，并配置完整的档案字段（模板场景所有字段均非必填）。'],
      ['手动保存', '编辑内容不会自动写入草稿，核对后点「保存模板」才会保存。'],
      ['删除安全', '删除模板不影响已创建的产品。'],
    ],
    tip: '建议按电池体系（如「聚合物锂电池」「磷酸铁锂电池」）各建一个模板，并在模板里改成自己产品的常用规格。新建产品时会自动按上次选的模板预填内容，改名称、型号与批次即可。',
  },
  {
    id: 'traces', icon: BarChartOutlined, title: '访问统计', path: '/traces',
    lead: '统计公开档案的浏览量与访问来源。二维码的生成、查看与下载已统一收口到「产品信息」的展开面板。',
    points: [
      ['访问趋势', '可选近 7 / 30 / 90 天、近半年、近 1 年，按产品筛选；折线 + 面积图展示周期访问量、日均、有访问天数，可导出 CSV。'],
      ['来源地区', '按 IP 解析国家 / 省份 / 城市，展示地区分布占比与最近访问明细（地区、IP、时间）。'],
      ['节流刷新', '5 分钟内不重复回源，可点「刷新」强制更新，页面重新可见时过期会自动刷新。'],
    ],
    tip: '要生成或下载二维码，请到「产品信息」→ 展开产品行 →「二维码」标签。',
  },
  {
    id: 'leads', icon: MailOutlined, title: '线索收集', path: '/leads',
    lead: '客户在产品公开追溯页点击「立即咨询」提交的咨询，会集中记录在这里。',
    points: [
      ['线索列表', '展示产品 / 追溯、联系人（姓名 / 邮箱 / 电话）、联系人企业、咨询内容、邮件状态与提交时间。'],
      ['权限与配置', '需具备「线索收集」权限才显示菜单；接收账号由管理员在「成员与企业 → 线索设置」中维护，默认创建人。'],
      ['高级功能', '加购高级功能后可查看客户完整邮箱与电话，便于直接跟进。'],
    ],
    tip: '线索菜单只对拥有 leads 权限的成员显示；如需开通，请联系企业管理员。',
  },
  {
    id: 'members', icon: TeamOutlined, title: '成员与企业', path: '/members',
    lead: '仅创建人 / 管理员可见：邀请成员、分配权限、维护企业资料与公开档案风格，并查看套餐与签署服务购买协议。',
    points: [
      ['成员与权限', '「成员与权限」页签：邀请成员（系统识别邮箱是否注册，邀请有效期 7 天）；为成员分配编辑 / 删除 / 发布 / 线索 / 管理等 6 项权限，勾选即时保存；支持重置密码、移出企业、转移创建人（需验证当前密码）。'],
      ['企业资料', '维护中英文名称、品牌、统一社会信用代码、联系人、官网与地址；品牌、邮编、联系人会展示在公开档案的制造商板块。同一页签内可开启「加入公开企业目录」、公开页防复制水印，并统一设置全部已发布产品公开页的主题、配色与版式。企业创建人还可以在同一页签设置「企业域名」：在企业自己的服务器上配置证书与反向代理并验证通过后，新生成的二维码链接使用企业域名，平台域名下的原有链接继续可用。'],
      ['套餐与服务协议', '所有成员都可查看当前套餐与到期时间；套餐价格、服务购买协议正文与付费凭证仅企业创建人可见。「在线签署协议」由创建人填写签署人并手写电子签名，提交后先进入待审核：平台后台核对通过才会加盖电子章，企业侧才能查看 / 打印盖章版；驳回时不会盖章，可按原因修改后重新签署。「上传付费凭证」由创建人提交，平台管理员审核通过后自动开通或续费。'],
      ['线索设置', '指定公开页「立即咨询」的接收账号，默认创建人。'],
    ],
    tip: '创建人转移需验证登录密码，转移后原创建人变为普通成员，请谨慎操作。套餐价格、签署服务购买协议与上传付费凭证仅企业创建人可见可操作，管理员与其它成员不可见。',
  },
  {
    id: 'api-tokens', icon: RobotOutlined, title: 'AI 访问令牌', path: '/api-tokens',
    lead: '创建访问令牌，让 WorkBuddy、Claude 等 AI 客户端通过 MCP 查询、批量修改、新建和发布本企业的产品。创建人 / 管理员默认可用，其它成员需管理员在「成员与企业」里授予「AI 访问令牌」权限。MCP 属于高级功能，需要企业加购「高级功能包」后使用。',
    points: [
      ['谁能使用', '创建人与管理员默认可用。其它成员由管理员在「成员与企业 → 成员与权限」里勾选「AI 访问令牌」；每位成员只能管理自己创建的令牌，管理员收回该权限后，其已有令牌随之失效。'],
      ['开通高级功能', 'MCP 属于高级功能，需要额外付费：在「成员与企业」里加购「高级功能包」后才能创建令牌、接入 AI 客户端；高级功能到期后，已有令牌也会失效，续费后自动恢复。'],
      ['创建令牌', '填写名称、权限与有效期。权限三级递进：只读（只能查询）、可修改（新建草稿、批量修改、翻译、回滚）、可修改并发布（另能把产品发布到公开页）。明文只在创建时显示一次，请立即保存。'],
      ['在 WorkBuddy 里接入', '打开 WorkBuddy，点左侧「助理」下的「专家 / 技能 / 连接器」，切到顶部「连接器」页签，搜索「电池追溯查询服务」，找到「电池追溯查询服务」卡片后点右侧开关启用。在「连接配置」里，「AI 访问令牌」填本页创建的访问令牌（令牌所在行点「复制令牌」），「服务地址」填本站主域名（不带 https:// 和路径），点「保存并连接」。回到对话框输入 @，选中「电池追溯查询服务」即可开始使用，不需要手工粘贴配置。'],
      ['其它 AI 工具', '在令牌所在行点「复制配置」，可以直接复制带真实令牌的 MCP 配置（mcpServers 格式），粘贴到 Claude、Cursor 等工具的 MCP 配置文件即可使用；WorkBuddy 里搜不到该连接器时，也可以点右上角「自定义连接器」粘贴这段配置。令牌吊销或过期后不能再复制。'],
      ['权限边界', '令牌以创建人的身份调用，权限不超过创建人本人，且只能操作创建时所属的企业。没有「编辑信息」权限的成员只能创建只读令牌，没有「发布信息」权限的创建不了「可修改并发布」令牌。令牌不能删除产品，也不能修改企业设置；可修改的令牌修改已发布的产品后，仍需重新发布才会更新公开页。'],
      ['先预览、后执行', 'AI 批量修改、新建、发布时默认只返回「将要做什么」的预览，不会写库；你确认后它才会真正执行。新建的产品默认是草稿，不会直接对外公开；触发翻译会直接执行，但只补未译出的内容，不会重译已有译文。改错了可以让 AI 查看版本历史并回滚。'],
      ['管理与吊销', '列表显示每个令牌的权限、状态、过期时间与最近使用时间。不用了就点「吊销」，使用该令牌的客户端立即失效。建议先用只读令牌试用，确认无误后再逐级放开。'],
    ],
    tip: '所有通过令牌进行的操作都会记入操作日志，并标出「免登」与令牌名称，可以区分本人登录操作与 AI 代操作。',
  },
  {
    id: 'notifications', icon: BellOutlined, title: '站内信', path: '/notifications',
    lead: '企业邀请与系统消息集中在这里，顶栏铃铛的未读数量与此同步。',
    points: [
      ['消息列表', '展示标题、未读标记、内容与时间；按类型提供「处理邀请」（跳转邀请页）或「查看」按钮。'],
      ['已读同步', '打开消息即标记为已读并同步顶栏未读角标，支持「全部标为已读」。'],
    ],
    tip: '收不到邀请邮件时，可先到站内信查看，或让管理员确认邮箱后重新邀请。',
  },
];

const productTabs = [
  {
    no: '01', title: '识别与制造', icon: ProductOutlined,
    intro: '定义产品身份与制造信息，公开页的型号卡、制造商板块主要取自这里。',
    rows: [
      ['信息总览', '选填', '展现在型号卡与制造商之间。支持「逐项输入」（一行一条，写「标签：值」即按键值对排版）、「自由编排」富文本、「轮播图 + 文案」三种模式。'],
      ['对内命名', '选填', '仅后台可见，用于区分同一产品下不同客户的子产品，默认「主产品」；不会出现在公开页、二维码或任何对外内容中。'],
      ['产品名称', '中文必填', '按语言维护，公开页优先展示当前语言的名称。'],
      ['产品型号', '必填', '共享字段；应与检测报告保持一致。同一型号不能重复建立主产品，多客户请用「添加子产品」。'],
      ['品牌显示方式', '选填', '三选一：使用企业品牌 / 自定义品牌 / 不显示品牌；自定义品牌为共享字段。保存后实时生效，无需重新发布。'],
      ['电池类别', '选填', '下拉预设 6 类，也可选「自定义类别…」自行填写，如「无人机电池」。'],
      ['产品类型', '选填', '按语言维护，展示在公开页型号卡下方，与「化学体系」相互独立。'],
      ['生产批次', '选填', '填写批次号时各语言共用；填写说明文字（中文超过 2 个字，或较长的英文句子）时按语言翻译。生成二维码时可直接填写其他批次覆盖此默认值。'],
      ['订单号 / 序列号', '选填', '与生产批次相同：填写编号时各语言共用，填写说明文字（中文超过 2 个字）时按语言翻译。订单号即客户单号，生成二维码时可覆盖。'],
      ['法规信息版本', '选填', '共享字段，默认「(EU) 2023/1542」。'],
      ['制造日期 / 制造地点', '选填', '日期为自由格式（如「2026/10」），各语言共用；写成说明文字（如「详见实物」）时按语言翻译，地点按语言维护。'],
      ['产品图片', '选填', '最多 5 张，PNG / JPG / WEBP，单张 ≤5MB，所有语言共享。'],
    ],
  },
  {
    no: '02', title: '规格与运行', icon: SettingOutlined,
    intro: '填写电气与机械参数。标注「共享」的数值字段所有语言共用一份；带单位的字段系统会自动补全单位，只需填数字。',
    rows: [
      ['重量 / 标称电压', '选填', '共享，单位 g / V，支持公差写法，如「60±5」「3.7±0.2」。'],
      ['额定容量 / 额定能量', '选填', '共享，单位 mAh / Wh，支持「4000（+5/-10）」「14.8±0.4」。'],
      ['尺寸', '选填', '共享，按「厚 × 宽 × 长」填写。'],
      ['循环寿命', '选填', '按语言维护，含文字说明，如「≥300 次，容量保持率 80%」。'],
      ['INP 编号 / 主报告编号', '选填', '共享字段，与法规识别和检测报告对应。'],
      ['充放电电流（C）', '选填', '标准充电 / 放电、最大充电 / 最大放电 4 项，系统自动加单位 C，占位示例 0.2 / 1.0 / 1.5。'],
      ['充放电截止电压（V）', '选填', '充电截止 / 放电截止电压，共享字段，系统自动加单位 V，占位示例 4.2 / 2.75。'],
      ['厚度膨胀', '选填', '共享，单位 ≤%，占位示例 8。'],
      ['温度范围', '选填', '充电 / 放电 / 储存温度，输入「起始 ℃ ～ 上限 ℃」区间。'],
      ['自定义规格', '选填', '按当前语言添加系统内置字段之外的参数（如「防水等级 / IP67」），中文下填写「名称 + 值」并可增删条目；非中文语言只填译文。'],
    ],
  },
  {
    no: '03', title: '材料与环境', icon: GlobalOutlined,
    intro: '记录化学体系、物质组成、再生材料与碳足迹，是欧盟电池法规数字档案的关键部分。标注「共享」的字段所有语言共用，不参与翻译。',
    rows: [
      ['化学体系', '选填', '共享字段，建议只写化学式或英文缩写（如 LiFePO₄、NMC）。数字自动转下标，也可选内置预设；填写后自动填充空白的有害物质与关键原材料，可点标题右侧按钮按当前化学体系重新生成并覆盖。'],
      ['有害物质', '选填', '逐条填写物质名称（中文必填）、化学式（共享）、检测结果 / 说明；默认含「六氟磷酸锂 LiPF₆ 含有」，可增删并配置板块图标。'],
      ['关键原材料（含量 >0.1%）', '选填', '逐条填写材料名称（必填）与质量占比（共享，%），占比支持单值或范围（如 2.5、1-5），可配置板块图标。'],
      ['再生材料含量', '选填', '逐条填写材料名称（必填）与再生含量（共享，%），支持单值或范围。'],
      ['钴 / 锂 / 镍 / 铅再生料比例', '选填', '共享，分别填写 0 至 100 的质量百分比，最多两位小数；未申报的金属留空。'],
      ['适用灭火剂', '选填', '按语言维护标签，输入后回车或用逗号分隔，默认「水、干砂」。'],
      ['碳足迹', '选填', '共享，数字 ≥0，单位 kg CO₂e。'],
      ['碳足迹核算方法学', '选填', '共享，下拉选择：PEFCR 电池产品环境足迹类别规则 / ISO 14067 / GHG Protocol 产品标准 / ISO 14040/14044 生命周期评价 / 其他（在核算说明中注明）。'],
      ['碳足迹声明版本 / 声明日期', '选填', '共享；版本为自由文本（如 v1.2），日期按 YYYY-MM-DD 填写。'],
    ],
  },
  {
    no: '04', title: '安全与合规', icon: SafetyCertificateOutlined,
    intro: '五个板块（安全警告、废旧电池预防与管理、有害物质的环境与健康影响、碳足迹核算说明、符合性声明）默认使用企业统一配置；需要产品专属内容时再在本产品自定义。',
    rows: [
      ['五个引用板块', '选填', '默认「使用企业统一配置」：板块只读预览企业配置的内容，点「使用企业统一配置 ›」可直达配置页修改，本产品不重复翻译。打开该板块的「自定义内容」开关后，会先用企业配置的内容与各语言译文填充，再按需修改；关回去即恢复引用。'],
      ['自定义内容的编辑', '选填', '三模式内容区块（自由编排 / 逐项输入 / 轮播图+文案）。条目增删、排序与图标在中文下维护，其它语言只改文字。'],
      ['合规认证', '选填', '共享字段，所有语言共用同一份标准编号，不参与翻译，如「CE、RoHS、IEC 62133-2、UN38.3」，默认「CE、RoHS」。'],
      ['在线生成 DoC 声明文件', '选填', '开启后按 EU 2023/1542 附件 IX 格式实时生成符合性声明：产品与企业资料自动填入，条款来自企业「DoC 统一配置」，签名从企业签名库选择。公开护照页会出现「查看声明文件」入口，支持多语言与打印。'],
      ['声明文件签名 / 盖章', '选填', '签名库里的签名一次维护、多个产品复用；企业上传电子章后默认盖在签名上，个别不需要盖章的产品可在本产品关闭「声明文件盖章」。详见上方「在线 DoC 声明文件」章节。'],
      ['内部备注', '选填', '共享的多行文本，仅内部可见，不会出现在公开页。'],
    ],
  },
  {
    no: '05', title: '检测报告与合规附件', icon: FileProtectOutlined,
    intro: '上传 PDF 检测报告与证书。每份报告独立填写信息，可一次选择多个 PDF，保存产品时自动上传，最多 20 份。',
    rows: [
      ['展示名称 / 英文名称', '选填', '留空默认取文件名；英文名称用于公开档案英文环境优先展示。'],
      ['附件类型', '选填', '「检测报告」或「证书」，默认检测报告。'],
      ['报告 / 证书编号', '选填', '如「IEC-2026-001」。'],
      ['有效期至', '选填', '留空表示长期有效；系统会在到期前 30 / 7 / 3 / 1 天发送邮件提醒，过期后每天提醒（同一企业当天的多份报告合并成一封邮件）。'],
      ['允许下载', '选填', '默认关闭（仅在线预览），公开页只提供「在线查看」；开启后公开档案提供下载入口。在附件列表勾选多份后可用「设置下载权限」批量应用。修改后需重新发布才对外生效。'],
      ['PDF 文件', '上传时必填', '仅支持 .pdf，单个 ≤30MB；已发布产品修改附件后需重新发布才会对外更新。'],
    ],
  },
];

async function copyAnchorLink(anchorId, label) {
  const url = `${window.location.origin}${window.location.pathname}#${anchorId}`;
  try {
    await navigator.clipboard.writeText(url);
    message.success(`${label}链接已复制，可直接发给客户`);
  } catch {
    message.error('复制失败，请手动复制浏览器地址栏链接');
  }
}

function Section({ id, icon: Icon, eyebrow, title, lead, children }) {
  const anchorId = `guide-${id}`;
  return (
    <section className="guide-chapter" id={anchorId}>
      <div className="guide-chapter-heading">
        <span className="guide-chapter-icon"><Icon /></span>
        <div>
          {eyebrow && <span className="guide-eyebrow">{eyebrow}</span>}
          <h2>{title}<button type="button" className="anchor-copy" aria-label={`复制「${title}」章节链接`} title="复制本节链接" onClick={() => copyAnchorLink(anchorId, '本节')}><LinkOutlined /></button></h2>
          {lead && <p>{lead}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function FieldTable({ rows }) {
  return (
    <div className="guide-table-wrap">
      <table className="guide-table">
        <thead><tr><th>字段</th><th>必填</th><th>填写说明</th></tr></thead>
        <tbody>
          {rows.map(([field, required, desc]) => (
            <tr key={field}>
              <td className="guide-field-name">{field}</td>
              <td><span className={`guide-required ${required.includes('必填') ? 'yes' : ''}`}>{required}</span></td>
              <td>{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModuleCard({ icon: Icon, title, path, lead, points, tip }) {
  return (
    <div className="guide-module-card">
      <div className="guide-module-head">
        <span className="guide-module-icon"><Icon /></span>
        <div>
          <h3>{title}</h3>
          <code>{path}</code>
        </div>
        <Link to={path} className="guide-module-go">前往模块 <ArrowRightOutlined /></Link>
      </div>
      <p className="guide-module-lead">{lead}</p>
      <ul className="guide-point-list">
        {points.map(([name, desc]) => <li key={name}><b>{name}</b><span>{desc}</span></li>)}
      </ul>
      {tip && <div className="guide-callout"><InfoCircleOutlined /><span>{tip}</span></div>}
    </div>
  );
}

function Step({ n, title, desc, children }) {
  return (
    <div className="guide-step">
      <div className="guide-step-num">{n}</div>
      <div className="guide-step-body"><h4>{title}</h4><p>{desc}</p>{children}</div>
    </div>
  );
}

export default function GuidePage() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [highlightedSection, setHighlightedSection] = useState(null);

  useEffect(() => {
    document.title = '使用教程｜硬蚂电池追溯查询服务平台';
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = '硬蚂电池追溯平台完整使用教程：工作台、产品信息、产品模板、访问统计、线索收集、成员管理等模块功能介绍，以及创建企业、成员邀请与权限、建档、多语言翻译、风格设置、报告提醒、发布、二维码与访问统计的动态演示。';
  }, []);

  useEffect(() => {
    const onScroll = () => {
      let current = 'overview';
      chapters.forEach(({ id }) => {
        const el = document.getElementById(`guide-${id}`);
        if (el && el.getBoundingClientRect().top <= 160) current = id;
      });
      setActive(current);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN');
  const visibleChapters = chapters.filter(({ title, group }) => !normalizedQuery || `${title} ${group}`.toLocaleLowerCase('zh-CN').includes(normalizedQuery));
  // 支持 /guide?section=api-tokens 与 /guide#guide-api-tokens（也接受 #api-tokens）两种直达写法
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const hash = decodeURIComponent(location.hash.replace(/^#/, ''));
  const hashSection = hash.startsWith('guide-') ? hash.slice('guide-'.length) : hash;
  const targetSection = searchParams.get('section') || (chapters.some(({ id }) => id === hashSection) ? hashSection : null);
  useEffect(() => {
    if (!targetSection || !chapters.some(({ id }) => id === targetSection)) return undefined;
    const timer = setTimeout(() => {
      document.getElementById(`guide-${targetSection}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHighlightedSection(targetSection);
    }, 80);
    const clearTimer = setTimeout(() => setHighlightedSection(null), 3600);
    return () => { clearTimeout(timer); clearTimeout(clearTimer); };
  }, [targetSection, location.hash]);
  useEffect(() => {
    document.querySelectorAll('.guide-chapter.anchor-target').forEach((el) => el.classList.remove('anchor-target'));
    if (highlightedSection) document.getElementById(`guide-${highlightedSection}`)?.classList.add('anchor-target');
  }, [highlightedSection]);
  const scrollTo = (id) => {
    navigate({ pathname: location.pathname, search: location.search, hash: `#guide-${id}` });
    document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setMenuOpen(false);
  };

  const closeMenu = () => setMenuOpen(false);
  // 桌面横排导航与移动端左侧抽屉共用同一份链接与操作区
  const brand = <Link to="/" className="landing-brand"><span className="landing-brand-mark">B</span><span>硬蚂电池追溯<small>电池法规追溯服务</small></span></Link>;
  const navLinks = (
    <>
      <Link to="/guide" onClick={closeMenu}>使用教程</Link>
      <Link to="/faq" onClick={closeMenu}>常见问题</Link>
      <Link to="/demo" onClick={closeMenu}>查看示例</Link>
      <a href="/#contact" onClick={closeMenu}>联系我们</a>
    </>
  );
  const actions = <><Link to="/login" className="landing-login">登录</Link><Link to="/login?mode=register" className="landing-button small">免费注册 <ArrowRightOutlined /></Link></>;

  return <main className="landing-page guide-page">
    <header className="landing-header is-scrolled"><div className="landing-nav">
      {brand}
      <nav>{navLinks}</nav>
      <div className="landing-actions">{actions}</div>
      <button className="landing-menu-button" aria-label={menuOpen ? '关闭导航' : '打开导航'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <CloseOutlined /> : <MenuOutlined />}</button>
    </div></header>
    <LandingMobileNav open={menuOpen} onClose={closeMenu} brand={brand} footer={actions}>{navLinks}</LandingMobileNav>

    <section className="guide-hero">
      <div className="landing-container">
        <div className="faq-breadcrumb"><Link to="/">首页</Link><span>/</span><b>使用教程</b></div>
        <div className="faq-hero-content">
          <span className="landing-overline">USER GUIDE · 使用教程</span>
          <h1>从建档到扫码，<br />一步步用好电池数字护照</h1>
          <p>按模块梳理平台每一项功能，并用动态演示带你走通「创建企业、成员与权限、模板与导入、建档与翻译、预览发布、二维码、报告提醒、统计与线索」的全过程。<br />无论首次上手还是查漏补缺，都能在这里找到对应操作。</p>
        </div>
        <label className="faq-search"><SearchOutlined /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索章节，例如：创建企业、权限、翻译、导入、二维码、标签、企业统一配置、线索……" aria-label="搜索教程章节" />{query && <button type="button" onClick={() => setQuery('')} aria-label="清空搜索"><CloseOutlined /></button>}</label>
        <div className="faq-hero-meta"><span><b>11 个</b>功能模块</span><i /><span><b>19 个</b>动态演示</span><i /><span><b>26 种</b>公开页语言</span><i /><span>内容更新至 <b>2026 年 12 月</b></span></div>
      </div>
    </section>

    <section className="guide-main"><div className="landing-container guide-layout">
      <aside className="guide-sidebar">
        <span>教程目录</span>
        <nav>{visibleChapters.map(({ id, title, icon: Icon, sub }) => (
          <button type="button" key={id} className={`${active === id ? 'is-active' : ''} ${sub ? 'is-sub' : ''}`} onClick={() => scrollTo(id)}><Icon /><span>{title}</span>{active === id && <ArrowRightOutlined />}</button>
        ))}</nav>
        <div className="guide-sidebar-help"><MessageOutlined /><b>需要进一步协助？</b><p>预约演示、开通会员或咨询企业合作。</p><Link to="/faq">查看常见问题 <ArrowRightOutlined /></Link></div>
      </aside>

      <div className="guide-content">
        {!visibleChapters.length && <div className="faq-empty"><SearchOutlined /><h2>没有找到相关章节</h2><p>可以尝试「产品」「发布」「成员」「报告」等关键词。</p><button type="button" onClick={() => setQuery('')}>清空搜索</button></div>}

        {(!normalizedQuery || '平台概览与快速上手 开始使用'.includes(normalizedQuery)) && <Section id="overview" icon={BookOutlined} eyebrow="GETTING STARTED" title="平台概览与快速上手" lead="硬蚂电池追溯是面向欧盟电池法规（EU）2023/1542 的二维码追溯查询服务：维护产品数字档案，发布后生成追溯二维码，让客户扫码即可查看合规信息。">
          <div className="guide-overview-grid">
            <div className="guide-overview-card"><span><CheckCircleFilled /></span><b>1 · 注册并创建企业</b><p>用邮箱验证码注册登录，在引导页「创建企业」；新企业自动获得 7 天免费试用，各企业数据完全隔离。</p></div>
            <div className="guide-overview-card"><span><CheckCircleFilled /></span><b>2 · 邀请成员并分配权限</b><p>到「成员与企业」邀请同事，独立配置编辑、删除、发布、线索等权限；创建人拥有全部权限。</p></div>
            <div className="guide-overview-card"><span><CheckCircleFilled /></span><b>3 · 建立产品数字档案</b><p>用模板或 Excel 批量导入快速建档，也可手动新建并逐项填写规格、材料、安全与报告。</p></div>
            <div className="guide-overview-card"><span><CheckCircleFilled /></span><b>4 · 直接发布</b><p>有发布权限的成员点击「直接发布」即可更新公开档案；修改内容需重新发布才会对外生效。</p></div>
            <div className="guide-overview-card"><span><CheckCircleFilled /></span><b>5 · 生成二维码并查看数据</b><p>在产品行展开面板按型号 / 批次 / 客户单号生成二维码，再到「访问统计」查看浏览趋势与来源。</p></div>
            <div className="guide-overview-card"><span><CheckCircleFilled /></span><b>6 · 收集客户咨询</b><p>公开页「立即咨询」提交的线索汇入「线索收集」，管理员可指定接收账号，便于销售跟进。</p></div>
          </div>
          <h3 className="guide-demo-title"><PlusOutlined /> 创建企业</h3>
          <DemoCreateCompany />
          <div className="guide-callout strong"><InfoCircleOutlined /><span>想先体验效果？无需注册即可访问 <Link to="/demo">/demo</Link> 查看真实的示例电池数字档案，体验语言切换、报告预览与咨询流程。</span></div>
        </Section>}

        {modules.map((m) => (
          (!normalizedQuery || `${m.title} ${m.lead}`.toLocaleLowerCase('zh-CN').includes(normalizedQuery)) &&
          <Section key={m.id} id={m.id} icon={m.icon} eyebrow="MODULE" title={m.title} lead={m.lead}>
            <ModuleCard {...m} />
            {m.id === 'dashboard' && <><DashboardShot /><h3 className="guide-demo-title"><FileProtectOutlined /> 报告到期提醒处理</h3><DemoReportReminder /></>}
            {m.id === 'products' && <>
              <ProductsShot />
              <h3 className="guide-demo-title"><FileExcelOutlined /> Excel 批量导入</h3>
              <DemoExcelImport />
              <h3 className="guide-demo-title"><RollbackOutlined /> 版本与生命周期</h3>
              <DemoProductLifecycle />
            </>}
            {m.id === 'compliance' && <><h3 className="guide-demo-title"><SafetyCertificateOutlined /> 安全与合规统一配置</h3><DemoCompliance /></>}
            {m.id === 'doc' && <><h3 className="guide-demo-title"><FileTextOutlined /> 在线生成 DoC 声明文件</h3><DemoDoc /></>}
            {m.id === 'labels' && <><h3 className="guide-demo-title"><TagOutlined /> 标签模板与批量打印</h3><DemoLabels /></>}
            {m.id === 'templates' && <><h3 className="guide-demo-title"><FileTextOutlined /> 使用产品模板建档</h3><DemoUseTemplate /></>}
            {m.id === 'traces' && <><TracesShot /><DemoAnalytics /></>}
            {m.id === 'leads' && <DemoLeads />}
            {m.id === 'lookup' && <><h3 className="guide-demo-title"><SearchOutlined /> 公开查询与验真</h3><DemoLookup /></>}
            {m.id === 'api-tokens' && <><h3 className="guide-demo-title"><RobotOutlined /> AI 访问令牌调用</h3><DemoApiTokens /></>}
            {m.id === 'members' && <>
              <h3 className="guide-demo-title"><MailOutlined /> 邀请成员</h3>
              <DemoInviteMember />
              <h3 className="guide-demo-title"><SafetyCertificateOutlined /> 成员权限设置</h3>
              <DemoMemberPermission />
              <h3 className="guide-demo-title"><SettingOutlined /> 产品风格设置</h3>
              <DemoThemeSettings />
              <h3 className="guide-demo-title"><TeamOutlined /> 企业资料维护</h3>
              <DemoCompanyProfile />
              <h3 className="guide-demo-title"><SwapOutlined /> 创建人转移</h3>
              <DemoTransferOwner />
            </>}
            {m.id === 'notifications' && <><h3 className="guide-demo-title"><BellOutlined /> 处理企业邀请</h3><DemoNotification /></>}
          </Section>
        ))}

        <Section id="compliance-tools" icon={FileProtectOutlined} eyebrow="MODULE" title="合规工具箱" lead="围绕电池护照的四项配套能力：号段登记与验真、使用后档案、数据出境授权、第三方核验留痕。所有成员都可以查看；登记、作废、撤销需要「编辑信息」权限，订阅到期后只读。">
          <div className="guide-cards-2">
            <div className="guide-mini-card"><h4><QrcodeOutlined /> 一池一码号段</h4><p>按「产品 + 批次」登记合法流水号起止区间，供公开页「编码号段验真」核对一个明码是否落在有效号段内。号段不生成二维码，与追溯二维码互不影响。</p><ul><li>单段最多 1,000,000 个流水号，起止必须是非负整数。</li><li>同产品同批次的号段不得重叠，端点相等也算重叠。</li><li>登记后只能「作废」，作废后不再命中，不能恢复。</li></ul></div>
            <div className="guide-mini-card"><h4><HistoryOutlined /> 使用后档案</h4><p>记录电池投放市场后的动态数据：健康状态 SoH、循环次数、维修记录、梯次利用与回收去向。</p><ul><li>序列号与批次号至少填一项；SoH 为 0 至 100 的百分比。</li><li>支持粘贴文本批量导入，单次最多 500 条，整批校验，任一条失败则整批不写入。</li><li>更正通过「作废 + 新记录」完成；记录只在后台，不进入公开档案。</li></ul></div>
            <div className="guide-mini-card"><h4><SwapOutlined /> 数据出境授权</h4><p>登记向外部接收方提供产品数据的授权：授权目的、接收方及所在国家 / 地区、法律依据、有效期与允许追加的字段。</p><ul><li>「导出预览」可核对凭该授权会输出哪些字段，只读，不产生任何对外传输。</li><li>没有有效授权时，只包含公开可见字段。</li><li>授权记录是可审计的过滤口径，不是法律意见；撤销后不可恢复。</li></ul></div>
            <div className="guide-mini-card"><h4><SafetyCertificateOutlined /> 第三方核验留痕</h4><p>在产品列表的行操作里登记核验机构、机构类型、报告编号、核验依据、核验日期与有效期，覆盖哪些护照字段。</p><ul><li>可随时「撤销」；内部备注不会公开。</li><li>核验留痕只做记录，不代表本平台认证。</li></ul></div>
          </div>
          <h3 className="guide-demo-title"><FileProtectOutlined /> 四类合规能力操作演示</h3>
          <DemoComplianceTools />
          <div className="guide-callout strong"><InfoCircleOutlined /><span><b>关于一池一码：</b>编码由「电池类型 + 企业编码 + 批次号 + 流水号」组成，属于结构化、可预测的信息。号段验真只说明编码是否落在登记的有效区间内，是溯源辅助，不构成真伪或质量结论；防伪需要另外配合独立的暗码使用。</span></div>
        </Section>

        <Section id="lookup" icon={SearchOutlined} eyebrow="MODULE" title="公开查询与企业目录" lead="面向外部访客、无需登录的两个公开页面，入口在官网顶部「查询服务」与页脚。">
          <div className="guide-cards-3">
            <div className="guide-mini-card"><h4>企业编码查询</h4><p>输入企业编码（统一社会信用代码），查询企业主动公开的主体信息：名称、品牌、地址、电话与网站。</p></div>
            <div className="guide-mini-card"><h4>编码号段验真</h4><p>输入完整明码「电池类型-企业号-批次号-流水号」，只返回「在有效号段内」或「未查询到有效号段」，不泄露企业与号段细节。每个 IP 10 分钟内最多 20 次。</p></div>
            <div className="guide-mini-card"><h4>企业目录</h4><p>自愿加入的企业列表。在「成员与企业 → 企业资料」开启「加入公开企业目录」即可加入，可随时退出。</p></div>
          </div>
          <div className="guide-callout"><InfoCircleOutlined /><span>企业服务到期后，对外视同不存在：编码查不到企业，号段也验不了，并自动从企业目录中移出。号段需先在「合规工具箱 → 一池一码号段」登记后才能验真。</span></div>
        </Section>

        <Section id="create" icon={PlusOutlined} eyebrow="重点教程 · CREATE A PRODUCT" title="创建产品（详细教程）" lead="本章是平台最核心的操作。产品档案以「编辑抽屉」形式呈现，分为 5 个内容标签页，支持 26 种语言与 PDF 报告上传。建议按下面顺序填写。">
          <div className="guide-callout strong"><ThunderboltOutlined /><span>核心概念：标注「共享」的字段所有语言共用一份数据；其余字段按当前「内容语言」分别维护。公开页回退顺序为「目标语言 → 英文 → 中文」，因此填好中文和英文最重要。</span></div>
        </Section>

        <Section id="create-flow" icon={ThunderboltOutlined} eyebrow="CREATE · FLOW" title="从零到扫码：完整五步" lead="先看下面的动态演示了解整体操作，再回看每个标签页的字段细节。演示可暂停、重播，也可点击底部步骤跳转。">
          <DemoCreateProduct />
          <div className="guide-flow">
            <Step n="01" title="进入新建" desc="在「产品信息」页点击右上角「新建产品」（需编辑权限）；若已有合适模板，也可先到「产品模板」建好模板再回来新建。">
              <p className="guide-inline-code">产品信息 → 新建产品 → 打开「新建产品信息」抽屉</p>
            </Step>
            <Step n="02" title="选择模板（可选）" desc="在抽屉顶部「从产品模板快速开始」下拉选择模板，可自动填入大部分通用内容。选好后重点补齐批次、订单号等本次产品的关键内容。">
              <p className="guide-inline-code">提示：已应用模板「X」，请填写批次等关键内容</p>
            </Step>
            <Step n="03" title="填写五个标签页" desc="依次完成「识别与制造 → 规格与运行 → 材料与环境 → 安全与合规 → 检测报告与合规附件」。中文为必填基准，其他语言稍后通过翻译补齐。" />
            <Step n="04" title="上传图片与报告" desc="产品图片最多 5 张；PDF 报告每份独立填写名称、编号、有效期与下载权限，最多 20 份。粘贴到正文里的图片会先自动转存，等上传完成再保存。" />
            <Step n="05" title="保存 → 发布 → 二维码" desc="点击「保存产品」写入服务器（同时自动补英文）；有发布权限的成员在列表点「直接发布」，再到展开面板生成二维码，扫码即可看到公开档案。需要打印时，在二维码弹窗里下载图片，或在二维码列表点「打印标签」。" />
          </div>
        </Section>

        <Section id="create-editor" icon={EditOutlined} eyebrow="CREATE · EDITOR" title="编辑器与模板快速开始" lead="新建/编辑都在一个宽抽屉中完成，顶部有一条操作栏和保存状态提示；窗口足够宽时，右侧还会显示随输入实时更新的手机预览。">
          <ProductFormShot />
          <div className="guide-cards-2">
            <div className="guide-mini-card"><h4>抽屉顶部操作栏</h4><ul><li><b>实时预览</b>：窗口宽度不小于 1280px 时显示的开关，默认开启并记住选择。开启后右侧栏按手机版式实时显示公开页效果，语言跟随表单的「内容语言」；附件显示的是已保存的内容，新上传的附件会在点「保存产品」后出现。电脑版式请用「预览发布效果」。</li><li><b>版本历史</b>：查看最近 20 个快照，最新一条标为「当前版本」，标有「版本回退」的版本会写明内容回退自哪个版本；可「回退到此版本」。</li><li><b>预览发布效果</b>：用公开页样式预览未保存内容，不保存不发布。</li><li><b>取消 / 保存产品</b>：编辑内容不会自动写入服务器，需手动点「保存产品」才会落库。</li></ul></div>
            <div className="guide-mini-card"><h4>编辑时的智能提示</h4><ul><li>编辑子产品时，顶部显示「子产品 · 对内命名「X」」，提示「该档案独立发布，修改不会影响主产品或其它子产品」。</li><li>保存状态：已保存（含时间）/ 保存失败；关闭抽屉前请确认已点「保存产品」，未保存的改动会丢失。</li><li>型号重复时会提示改用「添加子产品」，避免重复建主产品。</li></ul></div>
          </div>
          <div className="guide-callout"><InfoCircleOutlined /><span>编辑器采用乐观锁：若他人同时修改同一产品，系统会按字段合并改动并提示「已合并他人改动并保存」，无需手动处理冲突。</span></div>
        </Section>

        <Section id="create-tabs" icon={FileTextOutlined} eyebrow="CREATE · FIELDS" title="五个内容标签页逐项详解" lead="以下是每个标签页的字段清单与填写要点。带「必填」标记的在中文环境下必须填写（产品名称、产品型号为硬性必填）。">
          {productTabs.map((tab) => (
            <div className="guide-tab-block" key={tab.no}>
              <div className="guide-tab-head">
                <span className="guide-tab-no">{tab.no}</span>
                <span className="guide-tab-icon"><tab.icon /></span>
                <div><h4>{tab.title}</h4><p>{tab.intro}</p></div>
              </div>
              <FieldTable rows={tab.rows} />
            </div>
          ))}
          <ReportAttachmentShot />
          <div className="guide-callout"><CheckCircleFilled /><span>未填写的板块不会出现在公开页：系统只展示有实际内容的规格、材料、安全、合规与报告区域，避免空标题。</span></div>
        </Section>

        <Section id="create-i18n" icon={GlobalOutlined} eyebrow="CREATE · I18N" title="多语言与自动翻译" lead="公开档案支持欧盟 24 种官方语言、中文和挪威语，共 26 种。表单顶部「内容语言」下拉用于切换当前编辑语种。">
          <LanguageShot />
          <h3 className="guide-demo-title"><GlobalOutlined /> 语言翻译流程</h3>
          <DemoTranslation />
          <div className="guide-point-panel">
            <div><b>切换语言不清空内容</b><p>切换后只显示当前语言的数据；未翻译字段在公开页优先回退为英文，英文也缺失时才显示中文。</p></div>
            <div><b>保存即补英文</b><p>点击「保存产品」会自动发起英文补齐后台任务：只填英文仍为空的字段，不覆盖人工译文。表单「内容语言」旁会显示进度（排队第 N 位、正在翻译 N/M）；约 25 种语言由机器翻译自动生成，结果只回填表单，保存才入库。</p></div>
            <div><b>首次发布自动翻译</b><p>产品首次发布时自动按当前中文内容翻译其余 24 种语言，人工英文译文会保留；后续修改中文保存时会自动更新已有译文，尚未翻译的语言可在产品列表点击「主动翻译」重新翻译。</p></div>
            <div><b>主动翻译</b><p>在产品列表点击「主动翻译」为全量重翻：按当前中文内容重新翻译其余 24 种语言并覆盖现有译文，不会跳过已翻译的语言和字段；上传的认证文件如果文件名是中文，会一并翻译成英文展示名。已人工填写的英文会保留。已发布产品有未发布修改时需重新发布，公开页才会更新。编辑器开着时后台翻译完成，预览会自动换成新译文，并在预览区提示。子产品有自己的一份译文，主产品重新翻译后不会跟着更新：展开产品行，可在子产品列表逐个翻译，或点「翻译全部子产品」。</p></div>
            <div><b>看懂翻译状态</b><p>列表「语言翻译」列：「补齐英文 / 后台翻译 N/M」表示进行中，「已翻译 N 种语言」表示完成，「部分未译出」表示有语言缺字段（发布后新增的内容只自动补英文）或板块仍是中文，可点「主动翻译」全量重翻修正，「翻译失败」可稍后重试。</p></div>
            <div><b>引用企业配置的板块</b><p>使用企业统一配置的安全警告等板块不在本产品里重复翻译，译文随「安全与合规」页面的企业配置一起更新。</p></div>
            <div><b>翻译范围与费用</b><p>富文本按 HTML 翻译保留排版；型号、证书编号、链接、法规与标准编号、带单位的数值作为占位符保护。机器翻译结果建议人工复核法规措辞，后台翻译完成后会自动同步到公开版本快照。</p></div>
          </div>
          <div className="guide-callout"><GlobalOutlined /><span>产品型号、批次、尺寸、重量、电压、容量、碳足迹等数值与代码型字段为「共享」，无需按语言重复填写；化学体系、合规认证、自定义品牌也是共享字段，不参与翻译。标注「按语言维护」的字段包括名称、类型、循环寿命、材料说明、灭火剂等。</span></div>
        </Section>

        <Section id="create-blocks" icon={FileProtectOutlined} eyebrow="CREATE · CONTENT" title="内容区块与产品图片" lead="信息总览、核算说明、环境与健康影响、安全警告、废旧电池管理、符合性声明等长文本，使用统一的「三模式内容区块」。">
          <ContentBlockShot />
          <div className="guide-cards-3">
            <div className="guide-mini-card"><h4>自由编排</h4><p>Quill 富文本，支持标题、字号、粗斜体、颜色、列表、对齐、链接与图片，可图文混排；图片可拖动调整大小与对齐。</p></div>
            <div className="guide-mini-card"><h4>逐项输入</h4><p>一行一条，可上移 / 下移 / 删除并配置图标，支持 emoji；适合「标称电压：3.7V」这类键值信息或安全警告清单。最多 10 条，单条 500 字。</p></div>
            <div className="guide-mini-card"><h4>轮播图 + 文案</h4><p>图片组与文案组相互独立、分别排序；适合产品展示与图文说明。最多 3 张图、10 段文案。</p></div>
          </div>
          <div className="guide-callout"><InfoCircleOutlined /><span>三种模式的内容会同时保留，切换模式不会丢失。条目增删、排序、图标、轮播图片与布局请在中文内容中维护；其他语言只需修改文字。</span></div>
          <div className="guide-sub-block"><h4><ProductOutlined /> 产品图片上传规则</h4><p>选填，最多 5 张，仅支持 PNG / JPG / WEBP，单张不超过 5MB，所有语言共享。拖拽卡片或点击「上传图片」选择文件，列表可调整顺序与删除。</p></div>
        </Section>

        <Section id="create-save" icon={SafetyCertificateOutlined} eyebrow="CREATE · PUBLISH" title="保存、预览与发布" lead="理解「保存」与「发布」的区别，是确保公开页按预期更新的关键。下面三个动态演示依次展示预览、发布与二维码生成。">
          <div className="guide-point-panel">
            <div><b>保存 ≠ 发布</b><p>「保存产品」只写入后台成为草稿（可带自动翻译）；公开页继续展示上一次已发布版本。只有点击「直接发布」才会生成新的公开快照。</p></div>
            <div><b>直接发布</b><p>在列表点击「直接发布」，确认后当前信息立即对外生效，仅保留最近 3 个发布版本；已有二维码自动展示新内容，无需重新生成。首次发布可勾选自动按型号生成一张二维码。</p></div>
            <div><b>批量发布</b><p>勾选多个产品批量发布，结果弹窗显示成功 / 跳过 / 失败数量，失败项保留勾选可重试。无权限或订阅到期时按钮禁用并提示原因。</p></div>
            <div><b>下架与回退</b><p>「下架发布」会关闭公开页，产品信息保留为草稿可再发布；「回退公开版本」只切换对外快照、不影响编辑内容，「回退历史版本」则写回当前产品。</p></div>
            <div><b>哪些改动不用重新发布</b><p>「安全与合规」企业配置的内容、产品是否引用企业配置、品牌显示方式、水印与风格，保存后直接对公开页生效；产品其余内容、附件与下载权限需要重新发布。</p></div>
          </div>

          <h3 className="guide-demo-title"><EyeOutlined /> 预览产品</h3>
          <DemoPreviewProduct />
          <div className="guide-callout strong"><SafetyCertificateOutlined /><span><b>发布效果预览：</b>编辑抽屉与列表都提供预览，复用真实公开页组件并叠加未保存内容，可切换 26 种语言、主题风格、水印以及电脑 / 手机视口；预览不会保存或发布，也不计入访问量。编辑时窗口足够宽，抽屉右侧会常驻「实时预览」：随输入更新、语言跟随表单，适合边改边看。</span></div>

          <h3 className="guide-demo-title"><SafetyCertificateOutlined /> 发布产品</h3>
          <DemoPublishProduct />
          <PublishShot />

          <h3 className="guide-demo-title"><QrcodeOutlined /> 创建二维码</h3>
          <DemoCreateQr />
          <div className="guide-callout"><QrcodeOutlined /><span><b>生成二维码：</b>在「产品信息」展开产品行 →「发布二维码」标签 →「生成二维码」。维度有型号 / 批次号 / 客户单号三种；批次与客户单号可一次填多个（回车或逗号分隔），重复值自动跳过；「一键补齐」可按型号 / 批次号 / 客户单号批量生成。二维码始终指向该产品最近一次发布的档案，草稿也能提前生成（扫码提示「尚未发布」，发布后自动生效）。</span></div>
          <QrGenerateShot />
          <div className="guide-cards-3">
            <div className="guide-mini-card"><h4>下载二维码</h4><p>在二维码弹窗点「下载二维码」：<b>纯二维码</b>可选 PNG、SVG、DXF（矢量，供镭雕 / 激光设备导入，单位毫米）；<b>携带信息二维码</b>为 PNG，可勾选对内命名、产品名称、型号、追溯值、链接，并选择信息相对二维码的位置、文字对齐与字段标签语言，设置会记住下次沿用。</p></div>
            <div className="guide-mini-card"><h4>打印标签</h4><p>在二维码列表点「打印标签」，临时选一个「标签管理」里排好的版式，按这张二维码所属产品的信息生成标签，直接打印、导出 PDF，或去排版页按流水号批量导出。</p></div>
            <div className="guide-mini-card"><h4>删除二维码</h4><p>删除后原公开链接立即失效，访问统计也会删除；导出清单里每个产品的二维码数量、公开链接与二维码图片都会一并列出。</p></div>
          </div>
        </Section>
        <Section id="eu-qr" icon={SafetyCertificateOutlined} eyebrow="COMPLIANCE · EU QR CODE" title="欧盟电池二维码页面必备信息" lead="充电宝、手机与笔记本电脑电池等便携式电池不需要电池护照，但自 2027 年 2 月 18 日起，电池上的二维码必须能让扫码者查到下面四类信息，并且信息要完整、最新、准确。依据是欧盟电池法规 (EU) 2023/1542 第 13(6)(b) 条。">
          <DemoEuQr />
          <div className="guide-table-wrap">
            <table className="guide-table guide-table-compliance">
              <thead><tr><th>必须能查到的信息</th><th>在平台填写</th><th>要点</th></tr></thead>
              <tbody>
                <tr><td className="guide-field-name">制造商信息</td><td>成员与企业 → 企业资料</td><td>名称或商标、邮政地址、联系点、网址、邮箱。</td></tr>
                <tr><td className="guide-field-name">电池类别与识别信息</td><td>识别与制造 → 电池类别、产品型号、生产批次、订单号 / 序列号</td><td>型号必填；批次号或序列号用于识别电池。</td></tr>
                <tr><td className="guide-field-name">制造地点、制造日期</td><td>识别与制造 → 制造日期 / 制造地点</td><td>制造日期写到年、月，如「2026/10」。</td></tr>
                <tr><td className="guide-field-name">重量、容量</td><td>规格与运行 → 重量、额定容量</td><td>单位分别为 g、mAh。</td></tr>
                <tr><td className="guide-field-name">化学体系</td><td>材料与环境 → 化学体系</td><td>如 LiFePO₄、NMC。</td></tr>
                <tr><td className="guide-field-name">汞、镉、铅以外的有害物质</td><td>材料与环境 → 有害物质</td><td>默认条目可按实际情况增删；这三项金属按法规另行标注。</td></tr>
                <tr><td className="guide-field-name">可用的灭火剂</td><td>材料与环境 → 适用灭火剂</td><td>标签按语言维护，其余语言需翻译。</td></tr>
                <tr><td className="guide-field-name">关键原材料</td><td>材料与环境 → 关键原材料（含量超过 0.1%）</td><td>只列重量占比超过 0.1% 的材料。</td></tr>
                <tr><td className="guide-field-name">欧盟符合性声明</td><td>安全与合规 → 符合性声明；或上传为合规附件</td><td>声明应能让扫码者直接查看。</td></tr>
                <tr><td className="guide-field-name">尽职调查报告</td><td>上传为合规附件</td><td>只适用于负有尽职调查义务的企业：净营业额达到 4000 万欧元，或所属集团合并后达到该规模。该义务自 2027 年 8 月 18 日起适用。</td></tr>
                <tr><td className="guide-field-name">废电池预防与处理信息</td><td>安全与合规 → 废旧电池预防与管理、有害物质的环境与健康影响</td><td>对照下方六项核对内容。</td></tr>
              </tbody>
            </table>
          </div>
          <div className="guide-mini-card"><h4>废电池预防与处理信息六项</h4><ul>
            <li>用户如何通过良好使用习惯延长电池寿命，以及再使用、再制造的可能性。</li>
            <li>用户在废电池单独收集中的作用。</li>
            <li>回收点、回收渠道，以及可用的再使用与处理方式。</li>
            <li>处理废电池的安全须知，包括锂电池相关的风险。</li>
            <li>电池及其包装、随附文件上标签与符号的含义。</li>
            <li>电池内的物质（尤其有害物质）对环境、健康与安全的影响，包括随意丢弃造成的影响。</li>
          </ul></div>
          <div className="guide-cards-3">
            <div className="guide-mini-card"><h4><GlobalOutlined /> 语言要求</h4><p>废电池信息必须使用销售国终端用户易于理解的语言，具体由各成员国确定。公开页支持 26 种语言，发布前在「安全与合规」点「翻译全部语言」，并确认各语言内容完整。</p></div>
            <div className="guide-mini-card"><h4><SafetyCertificateOutlined /> 拆装与安全说明</h4><p>法规要求含便携式电池的产品，把电池的使用、拆卸、更换说明和安全信息长期放在公开网页上。充电宝是否属于这类产品，条文没有明确，建议一并写入「安全与合规 → 安全警告」。</p></div>
            <div className="guide-mini-card"><h4><FileProtectOutlined /> 不需要提供的内容</h4><p>电池护照只适用于电动汽车电池、LMT 电池和容量大于 2 kWh 的工业电池。碳足迹与再生材料含量对便携式电池不是强制项，可按客户要求填写。</p></div>
          </div>
          <div className="guide-callout strong"><InfoCircleOutlined /><span><b>关于批次号：</b>二维码页面不必写出每个二维码对应的具体批次号。批次码印在电池外壳上时，可以把「生产批次」留空，在「信息总览」里用一句通用说明解释批次码的含义；按「批次号」维度签发的二维码仍会显示具体的批次号。</span></div>
          <div className="guide-callout"><InfoCircleOutlined /><span>本节依据法规原文整理，供填写参考，不构成法律意见。标签的统一格式、尽职调查的适用门槛等细则，以欧盟委员会后续发布的法规和专业合规意见为准。</span></div>
        </Section>

        <Section id="create-child" icon={TeamOutlined} eyebrow="CREATE · CHILD PRODUCT" title="创建子产品" lead="同一型号产品面向不同客户时，无需重复建档。用主产品派生独立子产品，各自维护内容、单独发布与生成二维码。">
          <DemoCreateChild />
          <div className="guide-cards-2">
            <div className="guide-mini-card"><h4>什么时候用子产品</h4><ul><li>同一电池型号供应多个客户，需要不同的对外文案或批次。</li><li>不同客户的检测报告、有效期、合规声明存在差异。</li><li>需要为各客户单独统计二维码访问量。</li></ul></div>
            <div className="guide-mini-card"><h4>关键特性</h4><ul><li>在「产品信息」展开产品行 →「子产品」标签 →「添加子产品」。</li><li>以主产品当前内容与附件为模板创建独立草稿，创建后自动打开编辑。</li><li>「对内命名」仅后台可见，不出现在公开页或二维码。</li><li>修改子产品不影响主产品或其他子产品。</li><li>单个产品最多 50 个子产品；子产品下不能再添加子产品。</li></ul></div>
          </div>
          <div className="guide-cards-3">
            <div className="guide-mini-card"><h4>关联已有产品</h4><p>「添加子产品」下拉的另一项：把本企业已有的其它主产品转成本产品的子产品，它们名下的子产品一并转入；产品内容、已发布版本、二维码和链接都不变，只是从主列表移到展开面板里管理。关联后子产品总数不能超过 50。</p></div>
            <div className="guide-mini-card"><h4>子产品的状态</h4><p>子产品列表显示「草稿 / 待发布 / 已发布」；有新修改尚未发布时，会标注「公开版本仍在线」（公开页仍是上一版）或「有未发布修改」。子产品可单独编辑、预览、直接发布；删除子产品需二次确认，且<b>不可恢复</b>（不进回收站）。</p></div>
            <div className="guide-mini-card"><h4>跨企业复制</h4><p>同型号只能有一个主产品。需要完整复制一份时用列表的「复制产品」：填写新的产品名称与型号；您有多家企业时可选「目标企业」，副本直接创建到该企业并作为独立主产品，产品模板与父子关系不会带入。</p></div>
          </div>
        </Section>

        <div className="guide-end"><CheckCircleFilled /><div><b>教程到此结束</b><p>建议接着访问 <Link to="/demo">示例档案</Link> 对照查看公开效果，或查阅 <Link to="/faq">常见问题</Link> 了解试用、续期与数据安全等说明。</p></div></div>
      </div>
    </div></section>

    <section className="faq-cta"><div className="landing-container"><div><span className="landing-overline light">START YOUR BATTERY PASSPORT</span><h2>准备好建立第一份数字档案了吗？</h2><p>从 7 天免费试用开始，按本教程一步步完成建档、发布与二维码生成。</p></div><div><Link to="/faq" className="faq-cta-secondary">查看常见问题</Link><Link to="/login?mode=register" className="landing-button light-button">免费注册 <ArrowRightOutlined /></Link></div></div></section>
    <footer className="landing-footer"><div className="landing-container"><div className="footer-bottom"><span>© 2026 硬蚂电池追溯 · <IcpFiling /></span><span><Link to="/">返回首页</Link> · <Link to="/guide">使用教程</Link> · <Link to="/faq">常见问题</Link> · <a href="/#contact">联系我们</a></span></div></div></footer>
  </main>;
}
