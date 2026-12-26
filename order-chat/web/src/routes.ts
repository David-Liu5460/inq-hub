import type { Values } from "./ui";
export const menus: Record<string, string[]> = {
  聊天: ["全部", "我的", "AI 成员", "待分配", "团队", "我协作的", "已结束"],
  客户: [
    "客户列表",
    "会话列表",
    "搜索聊天内容",
    "群组管理",

    "邀评列表",

    "访客标签",
    "会话标签",
    "话术库",
    "素材库",
  ],
  营销: ["群发计划", "循环计划", "消息模板", "回收站", "分流链接"],
  工作流: ["工作流列表", "执行记录"],
  报告: [
    "客户分析",
    "服务概览",
    "在线时长",
    "大报表",
    "Facebook 广告",
    "消息广告",
  ],
  连接: ["社媒", "已添加渠道", "WhatsApp 管理", "应用"],
  团队: ["全部成员", "AI 成员", "成员", "分组管理", "角色配置"],
  设置: [
    "会话设置",
    "消息通知",
    "聊天工具",
    "敏感词",
    "客户自定义字段",
    "社媒标签",
    "OpenAPI",
    "Webhook",
    "项目信息",
    "登录日志",
    "在线日志",
    "操作日志",
  ],
};
const legacy: Record<string, string[]> = {
  沟通: ["聊天"],
  触点联系人管理: ["客户"],
  话术: ["客户", "话术库"],
  触达: ["营销"],
  业务规则配置: ["工作流"],
  WhatsApp管理: ["连接", "WhatsApp 管理"],
  渠道连接: ["连接"],
  团队管理: ["团队"],
  系统设置: ["设置"],
  网站分析: ["报告"],
  数字成员: ["团队", "AI 成员"],
  使用记录: ["工作流", "执行记录"],
  AI建档日志: ["设置", "操作日志"],
};

// Only module names, channels and known submenu labels can enter a shared URL.
// Search terms, contacts, dialog actions and dashboard filters stay in memory.
export const paths = new Map(
  Object.entries({
    工作台: "dashBoard",
    邮件: "mail_home",
    沟通: "communication/inbox",
    业务规则配置: "digital/rules",
    AI获客中心: "digital/acquisition",
    潜客列表: "digital/prospects",
    智能开发工作台: "digital/workbench",
    数字成员: "digital/members",
    线索: "leads",
    公海线索: "leads/pool",
    客户: "customers",
    公海客户: "customers/pool",
    联系人: "contacts",
    商机: "deals",
    SPU: "products/spu",
    SKU: "products/sku",
    价格表: "products/prices",
    目录: "products/catalog",
    规格: "products/specs",
    单位: "products/units",
    报价: "quotes",
    订单: "orders",
    审批: "collaboration/approvals",
    任务: "collaboration/tasks",
    资料库: "collaboration/files",
    智能物料: "collaboration/materials",
    话术: "collaboration/replies",
    拓客: "marketing/prospecting",
    触达: "marketing/outreach",
    Facebook: "marketing/facebook",
    TikTok: "marketing/tiktok",
    网站: "marketing/sites",
    价值上传: "ads/value",
    受众上传记录: "ads/audiences",
    AI应用中心: "ai/apps",
    知识库: "ai/knowledge",
    使用记录: "ai/usage",
    账单余额: "ai/billing",
    目标模型: "goals/models",
    目标完成情况: "goals/results",
    目标看板: "goals/board",
    报表: "analysis/reports",
    网站分析: "analysis/site",
    跟进记录管理: "management/followups",
    WhatsApp管理: "management/whatsapp",
    触点联系人管理: "management/contacts",
    AI建档日志: "management/ai_logs",
    渠道连接: "management/channels",
    团队管理: "management/team",
    系统设置: "systemSettings",
  }),
);
export const channels = [
  ["wa", "WhatsApp 对话", "WhatsApp", "whatsapp_chat"],
  ["site", "网站聊天", "网站", "web_chat"],
  ["facebook", "Facebook 聊天", "Messenger", "facebook_chat"],
  ["instagram", "Instagram 聊天", "Instagram", "instagram_chat"],
  ["whatsapp", "WhatsApp 企业", "WhatsApp", "whatsapp_business"],
  ["", "团队收件箱", "", "inbox"],
];
const byPath = new Map(Array.from(paths, ([name, path]) => [path, name]));
for (const [, , , slug] of channels)
  byPath.set("communication/" + slug, "沟通");

export function routeFor(name: string, args: Values = {}) {
  const active =
    name === "WhatsApp" ? "沟通" : paths.has(name) ? name : "工作台";
  const params = { ...args };
  const [page, preset] = legacy[active] || ["聊天"];
  const base = preset || menus[page][0];
  const sub =
    legacy[active] && menus[page].includes(args.sub) ? args.sub : base;
  let path = paths.get(active)!;
  let title = active;
  if (active === "沟通") {
    const key =
      name === "WhatsApp"
        ? "wa"
        : (args.tab ?? (args.whatsapp ? "whatsapp" : ""));
    const channel = channels.find(([k]) => k === key) || channels.at(-1)!;
    params.tab = channel[0];
    path = "communication/" + channel[3];
    title = channel[1];
  }
  if (sub !== base) {
    path += "?sub=" + encodeURIComponent(sub);
    title += " · " + sub;
    params.sub = sub;
  } else delete params.sub;
  return { active, params, page, sub, hash: "#/" + path, title };
}

export function readRoute(hash: string, search = "") {
  if (!hash && new URLSearchParams(search).get("whatsapp") === "1")
    return routeFor("WhatsApp");
  const [path, query] = hash.startsWith("#/") ? hash.slice(2).split("?") : [""];
  const active = byPath.get(path) || "工作台";
  const tab = channels.find(
    ([, , , slug]) => path === "communication/" + slug,
  )?.[0];
  return routeFor(active, {
    ...(tab !== undefined ? { tab } : {}),
    sub: new URLSearchParams(query).get("sub"),
  });
}
