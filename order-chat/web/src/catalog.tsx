import { live, usePage } from "./live";
import { useState } from "react";
import { Plus, Download } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  field,
  req,
  sel,
  channels,
  opts,
  opPair,
  Table,
  Title,
  SearchBox,
  Toggle,
  useDesk,
  get,
  match,
  date,
  download,
  type Field,
} from "./ui";
import type { Item } from "./types";
export function Catalog() {
  const { s: base, sub, me, modal, cmd, focus } = useDesk(),
    [q, Q] = useState("");
  const kinds: Record<string, string> = {
    群组管理: "group",
    订单列表: "order",
    邀评列表: "review",
    商品列表: "product",
    访客标签: "tag",
    会话标签: "chatTag",
    社媒标签: "channelTag",
    话术库: "reply",
    素材库: "material",
    消息模板: "template",
    分流链接: "link",
  };
  const { s, data, pager } = usePage(
    base,
    "items",
    { q, kind: kinds[sub], contact: focus },
    true,
  );
  const cat = field("Category", "分类"),
    text = req("Text", "正文", "area"),
    channel = sel("Channel", "社媒账号", channels(s), true),
    store = field("Store", "所属店铺");
  const specs: Record<string, [string, string, Field[]]> = {
    群组管理: [
      "group",
      "群组名称",
      [
        channel,
        field("Type", "类型"),
        field("Count", "成员数", "number"),
        field("Admin", "管理员"),
        field("URL", "邀请链接"),
      ],
    ],
    订单列表: [
      "order",
      "订单号",
      [
        sel("Contact", "关联联系人", opts(s.Contacts), true),
        store,
        field("Product", "商品"),
        req("Amount", "订单金额"),
        req("Paid", "已付金额"),
        sel(
          "Status",
          "状态",
          ["待付款", "待发货", "已发货", "已完成", "已取消", "已退款"],
          true,
        ),
        field("Platform", "平台"),
      ],
    ],
    邀评列表: [
      "review",
      "邀评名称",
      [
        sel(
          "Chat",
          "会话",
          s.Chats.map((c) => [
            c.ID,
            get(s.Contacts, c.Contact)?.Name + " · " + date(c.At),
          ]),
          true,
        ),
        sel("Rating", "评分", [["", "待填写"], "1", "2", "3", "4", "5"]),
        field("Text", "评价内容", "area"),
      ],
    ],
    商品列表: [
      "product",
      "商品名称",
      [
        store,
        req("Price", "价格"),
        field("Original", "原价"),
        req("Stock", "库存", "number"),
      ],
    ],
    访客标签: ["tag", "标签名称", [cat]],
    会话标签: ["chatTag", "标签名称", [cat]],
    社媒标签: ["channelTag", "标签名称", [channel, cat]],
    话术库: [
      "reply",
      "话术标题",
      [
        cat,
        text,
        sel(
          "Scope",
          "可见范围",
          me.Role === "客服" ? ["私人"] : ["公共", "私人"],
        ),
      ],
    ],
    素材库: [
      "material",
      "素材名称",
      [
        cat,
        sel("Format", "格式", ["文本", "图片链接", "文件链接"]),
        text,
        field("Description", "描述"),
      ],
    ],
    消息模板: ["template", "模板名称", [cat, text]],
    分流链接: [
      "link",
      "链接名称",
      [
        field("Targets", "分流对象", "multi", channels(s)),
        field("Areas", "允许地区（逗号分隔，留空不限）"),
      ],
    ],
  };
  const [Kind, label, fields] = specs[sub],
    rows = live
      ? (data?.State.Items ?? [])
      : s.Items.filter(
          (x) =>
            x.Kind === Kind &&
            match(q, x.Name, ...Object.values(x.Fields)) &&
            (!focus || x.Fields.Contact === focus),
        ).reverse();
  const allow =
    me.Role !== "客服" || ["order", "review", "reply"].includes(Kind);
  function edit(x?: Item) {
    modal({
      title: (x ? "编辑" : "新增") + label.replace(/名称|标题|号$/, ""),
      initial: x
        ? { ...x.Fields, Name: x.Name }
        : {
            Contact: focus,
            Scope: me.Role === "客服" ? "私人" : "公共",
            Format: "文本",
            Status: "待付款",
            Paid: "0",
          },
      fields: [req("Name", label), ...fields],
      submit: ({ Name, ...values }) => {
        const Fields = Object.fromEntries(
          fields.map((f) => [f.key, String(values[f.key] ?? "")]),
        );
        return cmd("item", {
          Data: { ...x, Kind, Name, Fields, Enabled: x?.Enabled ?? true },
        });
      },
    });
  }
  const show = (x: Item, f: Field) => {
    const val = x.Fields[f.key];
    if (!val) return "—";
    return f.opts
      ? val
          .split(",")
          .map((z) => f.opts?.map(opPair).find(([k]) => k === z)?.[1] || z)
          .join("、")
      : val;
  };
  const title = [label, ...fields.map((f) => f.label), "创建时间"];
  const url = (x: Item) =>
    location.origin + import.meta.env.BASE_URL + "?split=" + x.ID;
  return (
    <div className="page">
      <Title name={sub}>
        <button
          className="btn"
          onClick={() =>
            download(sub, [
              title,
              ...rows.map((x) => [
                x.Name,
                ...fields.map((f) => show(x, f)),
                date(x.At),
              ]),
            ])
          }
        >
          <Download />
          {live ? "导出本页" : "导出"}
        </button>
        {allow && (
          <button className="primary" onClick={() => edit()}>
            <Plus />
            新增
          </button>
        )}
      </Title>
      <div className="bar">
        <SearchBox value={q} set={Q} placeholder={"搜索" + label} />
        {focus && <span>仅查看 {get(s.Contacts, focus)?.Name}</span>}
        {Kind === "link" && (
          <small>
            {live
              ? "请先确认分流目标和访问地址可用"
              : "二维码仅指向本机的模拟分流页"}
          </small>
        )}
      </div>
      {pager}
      <Table
        heads={[
          ...title,
          ...(Kind === "link" ? ["点击量", "启用", "推广链接"] : []),
          "操作",
        ]}
        rows={rows.map((x) => [
          <b>{x.Name}</b>,
          ...fields.map((f) => <div className="preview">{show(x, f)}</div>),
          date(x.At),
          ...(Kind === "link"
            ? [
                x.Fields.Clicks || "0",
                <Toggle
                  label="启用"
                  value={x.Enabled}
                  change={() =>
                    cmd("item", { Data: { ...x, Enabled: !x.Enabled } }).catch(
                      () => {},
                    )
                  }
                />,
                <button
                  className="link"
                  onClick={() =>
                    modal({
                      title: x.Name,
                      body: (
                        <div className="identity">
                          <QRCodeSVG value={url(x)} />
                          <a href={url(x)} target="_blank" rel="noreferrer">
                            访问链接
                          </a>
                          <small>{url(x)}</small>
                        </div>
                      ),
                    })
                  }
                >
                  链接与二维码
                </button>,
              ]
            : []),
          allow &&
          (me.Role !== "客服" || Kind !== "reply" || x.Owner === me.ID) ? (
            <div className="actions">
              <button onClick={() => edit(x)}>编辑</button>
              <button
                onClick={() =>
                  modal({
                    title: "删除记录",
                    body:
                      "确认删除「" +
                      x.Name +
                      "」？已填写在客户档案的标签文本将保留。",
                    ok: "删除",
                    submit: () => cmd("remove", { ID: x.ID }, "已删除"),
                  })
                }
              >
                删除
              </button>
            </div>
          ) : (
            "只读"
          ),
        ])}
      />
    </div>
  );
}
