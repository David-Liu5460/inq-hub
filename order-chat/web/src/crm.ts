import { createContext, useContext, useEffect, useState } from "react";
import { request } from "./live";
import { useDesk, type Values } from "./ui";
export const models: Record<string, string[]> = {
  lead: [
    "线索",
    "公司名称",
    "国家地区 预计退公海日期 线索等级 线索来源 跟进状态 需求产品大类 需求产品小类 需求备注 邮箱 WhatsApp 电话 Facebook主页 Instagram 姓名 负责人 创建时间",
  ],
  customer: [
    "客户",
    "公司名称",
    "国家地区 客户等级 跟进状态 负责人 客户来源 预计退公海日期 最近跟进时间 邮箱 电话 WhatsApp 网址 地址 行业 备注 创建时间",
  ],
  person: [
    "联系人",
    "姓名",
    "公司名称 职位 邮箱 电话 WhatsApp 国家地区 状态 负责人 备注",
  ],
  deal: [
    "商机",
    "商机名称",
    "公司名称 销售阶段 预计销售金额 预计成交日期 负责人 赢单概率 输单原因 输单描述 备注 创建时间",
  ],
  spu: ["SPU", "产品名称", "产品编码 目录 品牌 状态 负责人 备注 创建时间"],
  sku: ["SKU", "SKU名称", "SKU编码 SPU 规格 单位 销售价 状态 备注 创建时间"],
  price: ["价格表", "价格表名称", "生效日期 状态 负责人 备注 创建时间"],
  category: ["目录", "目录名称", "状态 备注 创建时间"],
  spec: ["规格", "规格名称", "规格值 状态 备注 创建时间"],
  unit: ["单位", "单位名称", "单位符号 状态 备注 创建时间"],
  quote: [
    "报价",
    "报价单名称",
    "单据编号 公司名称 关联商机 报价金额 有效期至 状态 付款条款 负责人 备注 创建时间",
  ],
  order: [
    "订单",
    "订单名称",
    "单据编号 公司名称 关联报价 订单金额 已收金额 未收金额 状态 交付日期 收货地址 负责人 备注 创建时间",
  ],
  task: [
    "任务",
    "任务主题",
    "任务日期 状态 负责人 优先级 公司名称 备注 创建时间",
  ],
  approval: ["审批", "审批主题", "状态 申请类型 负责人 备注 创建时间"],
  document: ["资料库", "资料名称", "分类 链接 负责人 状态 备注 创建时间"],
  material: ["智能物料", "物料名称", "分类 链接 状态 负责人 备注 创建时间"],
  knowledge: ["知识库", "问题", "答案 分类 状态 负责人 创建时间"],
  target: [
    "目标模型",
    "目标名称",
    "目标金额 截止日期 负责人 状态 备注 创建时间",
  ],
  prospect: [
    "潜客列表",
    "公司名称",
    "国家地区 姓名 邮箱 电话 来源 网址 状态 负责人 备注 创建时间",
  ],
  ad: ["价值上传", "转化事件", "渠道 转化金额 事件日期 状态 备注 创建时间"],
  audience: ["受众上传记录", "受众名称", "渠道 受众规模 状态 备注 创建时间"],
  mail: ["邮件", "主题", "邮箱 状态 负责人 正文 创建时间"],
  site: ["网站", "网站名称", "网址 状态 负责人 备注 创建时间"],
  campaign: [
    "营销活动",
    "活动名称",
    "渠道 预算 结束日期 状态 负责人 备注 创建时间",
  ],
};
export const names = Object.fromEntries(
  Object.entries(models).map(([k, v]) => [v[0], k]),
);
export const labels: Record<string, string> = {};
for (const [key, str] of Object.entries({
  Country: "国家地区",
  Email: "邮箱",
  Phone: "电话",
  Owner: "负责人",
  Status: "状态 销售阶段 跟进状态",
  Source: "来源 客户来源 线索来源 渠道",
  Note: "备注 正文 答案 需求备注",
  Due: "预计退公海日期 任务日期 交付日期 有效期至 预计成交日期 截止日期 生效日期 事件日期 结束日期",
  Parent: "关联商机 关联报价 SPU 目录",
  Customer: "公司名称",
  Amount: "销售价 预计销售金额 目标金额 报价金额 订单金额 预算 转化金额",
  Paid: "已收金额",
  Unpaid: "未收金额",
  At: "创建时间",
  Followed: "最近跟进时间",
  Code: "单据编号",
}))
  for (const l of str.split(" ")) labels[l] = key;
export const money = (n: number) =>
  "¥" +
  (n / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const stamp = (v: number) =>
  v
    ? new Date(v)
        .toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" })
        .slice(0, 16)
    : "";
export type Row = Values & {
  Kind: string;
  Name: string;
  Owner: string;
  ID: string;
  Status: string;
  Fields: Record<string, string>;
  Lines: Values[];
  Rev: number;
};
export function value(r: Row, l: string, member: (id: string) => string) {
  if (l === models[r.Kind][1]) return r.Name;
  const key = labels[l];
  switch (key) {
    case "Owner":
      return member(r.Owner);
    case "Parent":
      return r.Related;
    case "Customer":
      return r.Company;
    case "At":
    case "Followed":
      return stamp(r[key]);
    case "Amount":
    case "Paid":
      return money(r[key]);
    case "Unpaid":
      return money(r.Amount - r.Paid);
    case "Code":
      return (
        (r.Kind === "quote" ? "QT" : "SO") + r.ID.slice(0, 10).toUpperCase()
      );
    default:
      return key ? r[key] : r.Fields?.[l];
  }
}
export type Jump = (name: string, params?: Values) => void;
export const Sales = createContext<{
  params: Values;
  jump: Jump;
  detail: (id: string) => void;
  edit: (row: Values) => void;
  refresh: () => void;
  version: number;
  write: (op: string, r: Values, extra?: Values) => Promise<string>;
  member: (id: string) => string;
  states: Record<string, string[]>;
}>(null!);
export const crm = () => useContext(Sales);
export function useQuery(path: string, filters: Values = {}, delay = 0) {
  const { version } = crm(),
    { s } = useDesk();
  const url = path + "?" + new URLSearchParams(filters);
  const [answer, set] = useState<{
    url: string;
    data?: Values;
    error?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    const ctrl = new AbortController();
    const timer = setTimeout(
      () =>
        request(url, undefined, ctrl.signal)
          .then((data) => {
            if (!ctrl.signal.aborted) set({ url, data });
          })
          .catch((e) => {
            if (!ctrl.signal.aborted) set({ url, error: e.message });
          }),
      delay,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [url, version, s.Version, path]);
  return answer?.url === url ? answer : { url };
}
