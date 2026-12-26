import { crm } from "./crm";
import { live, usePage } from "./live";
import { useState } from "react";
import { Plus, Download, Settings2 } from "lucide-react";
import {
  field,
  req,
  sel,
  useDesk,
  Title,
  Table,
  Toggle,
  Select,
  SearchBox,
  Avatar,
  Brand,
  Pill,
  channels,
  get,
  match,
  opts,
  date,
  download,
  dayKey,
  words,
  type Field,
  type Values,
} from "./ui";
import type { Member, Channel } from "./types";
const roles = ["管理员", "运营", "客服"];
export function Team() {
  const { s: base, modal, cmd, sub } = useDesk(),
    { s, data, pager } = usePage(base, "operations"),
    [q, Q] = useState("");
  function edit(x?: Member) {
    modal({
      title: x ? "编辑成员" : "添加成员",
      initial: x || {
        Role: "客服",
        AI: sub === "AI 成员",
        Enabled: true,
        Online: true,
        Capacity: 20,
        Weight: 1,
      },
      fields: [
        req("Name", "昵称"),
        { ...field("AI", "AI 成员（本地规则）", "toggle"), show: () => !x },
        { ...req("Email", "邮箱", "email"), show: (v) => !v.AI },
        {
          ...field(
            "Password",
            x
              ? "重置密码（留空不修改）"
              : live
                ? "登录密码（14 至 72 字节）"
                : "本地密码（至少 8 位）",
            "password",
            undefined,
            !x,
          ),
          show: (v) => !v.AI,
        },
        { ...field("Reply", "AI 自动回复内容", "area"), show: (v) => v.AI },
        sel("Role", "角色", roles, true),
        field("Group", "分组"),
        field("Shift", "排班备注"),
        req("Capacity", "同时接待上限", "number"),
        req("Weight", "接待权重", "number"),
        field("Enabled", "账号启用", "toggle"),
        field("Online", "在线接待", "toggle"),
      ],
      submit: ({ Password, ...v }) =>
        cmd("member", { Data: v, Text: Password || "" }),
    });
  }
  const group = sub === "分组管理";
  return (
    <div className="page">
      <Title name={sub}>
        {sub === "角色配置" && (
          <button
            className="primary"
            onClick={() =>
              modal({
                title: "功能与数据权限",
                initial: {
                  ...s.Settings,
                  AgentScope: s.Settings.AgentScope || "本人",
                },
                fields: [
                  sel(
                    "AgentScope",
                    "客服可见的会话与联系人",
                    [
                      ["本人", "本人、协作与待分配"],
                      ["同组", "同组、协作与待分配"],
                      ["全部", "项目全部"],
                    ],
                    true,
                  ),
                  field("DisabledOps", "限制运营的功能", "multi", [
                    "营销",
                    "工作流",
                    "报告",
                  ]),
                ],
                body: "勾选后将同时限制运营账号的菜单和对应的服务端指令。",
                submit: (v) => cmd("settings", { Data: v }),
              })
            }
          >
            <Settings2 />
            权限设置
          </button>
        )}
        {sub !== "角色配置" && (
          <button className="primary" onClick={() => edit()}>
            <Plus />
            添加成员
          </button>
        )}
      </Title>
      {pager}
      {sub === "角色配置" ? (
        <Table
          heads={["内置角色", "功能权限", "数据范围"]}
          rows={[
            ["管理员", "所有模块及项目设置", "项目全部业务、日志"],
            [
              "运营",
              ["接待", "客户管理", "营销", "工作流", "报告"]
                .filter((x) => !words(s.Settings.DisabledOps).includes(x))
                .join("、"),
              "全部业务，不含他人私人资源",
            ],
            [
              "客服",
              "接待、客户维护、话术、订单与邀评",
              s.Settings.AgentScope === "全部"
                ? "全部"
                : (s.Settings.AgentScope || "本人") + "、协作及待分配",
            ],
          ]}
        />
      ) : (
        <>
          {group && (
            <div className="bar">
              {[...new Set(s.Members.map((m) => m.Group))].map((g) => (
                <button className="btn" key={g} onClick={() => Q(g)}>
                  {g || "未分组"} ·{" "}
                  {s.Members.filter((m) => m.Group === g).length}
                </button>
              ))}
            </div>
          )}
          <div className="bar">
            <SearchBox value={q} set={Q} placeholder="昵称、邮箱、分组" />
          </div>
          <Table
            heads={[
              "成员",
              "账号",
              "在线",
              "角色",
              "分组",
              "接待中 / 上限",
              "权重",
              "排班",
              "操作",
            ]}
            rows={s.Members.filter(
              (x) =>
                (sub === "AI 成员" ? x.AI : sub === "成员" ? !x.AI : true) &&
                match(q, x.Group, x.Name, x.Email),
            ).map((x) => [
              <div className="flex">
                <Avatar name={x.Name} size={30} />
                {x.Name}
              </div>,
              x.Enabled ? (x.AI ? "AI 成员" : x.Email) : "已停用",
              <Toggle
                label={x.Name}
                value={x.Online}
                change={() =>
                  cmd("member", { Data: { ...x, Online: !x.Online } }).catch(
                    () => {},
                  )
                }
              />,
              x.Role,
              x.Group,
              (live
                ? (data?.Load?.find((m: Values) => m.ID === x.ID)?.N ?? 0)
                : s.Chats.filter((c) => !c.Closed && c.Owner === x.ID).length) +
                " / " +
                x.Capacity,
              x.Weight,
              x.Shift,
              <button className="link" onClick={() => edit(x)}>
                编辑
              </button>,
            ])}
          />
        </>
      )}
    </div>
  );
}
export function Connections() {
  const { jump } = crm();
  const { s: base, cmd, modal, sub } = useDesk(),
    { s, data, pager } = usePage(base, "operations"),
    [q, Q] = useState("");
  const platforms = live
    ? [
        "聊天插件",
        "WhatsApp API",
        "Messenger",
        "Instagram",
        "Telegram Bot",
        "微信客服",
      ]
    : [
        "WhatsApp App",
        "WhatsApp API",
        "Messenger",
        "Instagram",
        "Telegram App",
        "Telegram Bot",
        "Email",
        "YouTube 评论",
        "TikTok App",
        "X App",
        "TikTok 商业号",
        "聊天插件",
        "微信客服",
        "LINE App",
        "LINE",
        "企业微信",
        "微信",
        "Zalo App",
        "Slack",
        "VKontakte",
      ];
  function edit(name: string, c?: Channel) {
    if (live && !c && name !== "聊天插件")
      return modal({
        title: name + " · 渠道接入",
        body: (
          <>
            <p>
              请由管理员在服务端渠道配置中填写{name}
              的官方凭据，重启服务后再配置平台回调。
            </p>
            <p>
              请勿在工作台填写个人密码。
              {name === "WhatsApp API" &&
                "手机扫码绑定请前往「沟通 → WhatsApp 对话」。"}
            </p>
          </>
        ),
      });
    modal({
      title: (c ? "管理" : "添加") + " · " + name,
      initial: c || { Platform: name, Enabled: true },
      fields: [
        req("Name", "账号显示名"),
        field("Enabled", "启用通道", "toggle"),
      ],
      body: live
        ? "停用后将停止接收和发送消息。"
        : "只创建本地渠道，请勿填写外部账号密码。",
      submit: (v) => cmd("channel", { Data: v }),
    });
  }
  return (
    <div className="page">
      <Title name={sub} />
      <div className="bar">
        <SearchBox value={q} set={Q} placeholder="搜索渠道或应用" />
        <small>
          {live
            ? "外部渠道需完成官方授权及 HTTPS 回调验证"
            : "本地模拟 · 不向第三方授权或同步数据"}
        </small>
        {pager}
      </div>
      {sub === "WhatsApp 管理" && (
        <div className="flex wrap">
          <button className="primary" onClick={() => jump("WhatsApp")}>
            扫码登录与对话
          </button>
          <button className="btn" onClick={() => edit("WhatsApp API")}>
            企业渠道接入说明
          </button>
        </div>
      )}
      {sub === "已添加渠道" || sub === "WhatsApp 管理" ? (
        <Table
          heads={["平台", "账号", "联系人", "启用", "操作"]}
          rows={s.Channels.filter(
            (c) =>
              (sub !== "WhatsApp 管理" || c.Platform === "WhatsApp API") &&
              match(q, c.Platform, c.Name),
          ).map((c) => [
            <div className="flex">
              <Brand name={c.Platform} />
              {c.Platform}
            </div>,
            c.Name,
            live
              ? (data?.Sizes?.find((v: Values) => v.ID === c.ID)?.N ?? 0)
              : s.Contacts.filter((p) => p.Channel === c.ID).length,
            <Toggle
              label={c.Name}
              value={c.Enabled}
              change={() =>
                cmd("channel", { Data: { ...c, Enabled: !c.Enabled } }).catch(
                  () => {},
                )
              }
            />,
            <div className="actions">
              <button className="link" onClick={() => edit(c.Platform, c)}>
                管理
              </button>
              {c.Platform === "聊天插件" && c.Enabled && (
                <a href={"?widget=" + c.ID} target="_blank" rel="noreferrer">
                  访客端
                </a>
              )}
            </div>,
          ])}
        />
      ) : (
        <div className="gridCards">
          {(sub === "应用"
            ? [
                "Shopify",
                "WooCommerce",
                "Meta 即时表单",
                "Google Ads",
                "Facebook 广告",
                "独立站订单",
              ]
            : platforms
          )
            .filter((n) => match(q, n))
            .map((n) => {
              const count = s.Channels.filter((c) => c.Platform === n).length,
                item = s.Items.find((x) => x.Kind === "app" && x.Name === n);
              return (
                <article key={n}>
                  <Brand name={n} size={36} />
                  <div className="grow">
                    <b>{n}</b>
                    <small>
                      {sub === "应用"
                        ? "应用演示"
                        : count
                          ? count + " 个账号"
                          : "未连接"}
                    </small>
                  </div>
                  {sub === "应用" ? (
                    <Toggle
                      label={n}
                      value={!!item?.Enabled}
                      change={() =>
                        cmd("item", {
                          Data: {
                            ...item,
                            Kind: "app",
                            Name: n,
                            Fields: {},
                            Enabled: !item?.Enabled,
                          },
                        }).catch(() => {})
                      }
                    />
                  ) : (
                    <button className="btn" onClick={() => edit(n)}>
                      {live && n !== "聊天插件" ? "接入说明" : "添加"}
                    </button>
                  )}
                </article>
              );
            })}
        </div>
      )}
    </div>
  );
}
export function Preferences() {
  const { s: base, sub, cmd, modal } = useDesk(),
    { s, data, pager } = usePage(
      base,
      sub.endsWith("日志") ? "operations" : "",
    ),
    cfg = s.Settings;
  const toggle = (k: string, t: string) => field(k, t, "toggle");
  const options: Record<string, Field[]> = {
    会话设置: [
      toggle("Auto", "自动分配"),
      sel("Mode", "新客分配策略", ["最少会话", "轮询", "权重"]),
      toggle("Prefer", "老客优先回原成员"),
      field("ReplySources", "清除未回的来源", "multi", [
        "成员",
        "AI",
        "工作流",
      ]),
      field("Timeout", "未分配及 AI 会话自动结束（分钟，0 关闭）", "number"),
      toggle("Quick", "快速结束"),
      toggle("Invite", "结束时生成邀评"),
    ],
    消息通知: [toggle("Notify", "新消息站内提醒")],
    聊天工具: [toggle("LinkByEmail", "新建时按相同邮箱关联客户")],
    敏感词: [field("Sensitive", "外发拦截词（逗号分隔）", "area")],
    客户自定义字段: [field("Fields", "客户文本字段（逗号分隔）", "area")],
    Webhook: [field("Webhook", "本地事件订阅名称（留空停用）")],
    项目信息: [req("Project", "项目名称")],
  };
  const fs = options[sub];
  const log = sub.endsWith("日志") || sub === "Webhook";
  const labels: Values = {
    read: "查看会话",
    send: "回复",
    note: "内部备注",
    member: "成员更新",
    transfer: "转接",
    inbound: "模拟收信",
    contact: "客户更新",
    settings: "项目设置",
    close: "结束会话",
    item: "保存资源",
    plan: "保存计划",
    schedule: "启动计划",
    online: "在线状态",
  };
  return (
    <div className="page">
      <Title name={sub}>
        {fs && (
          <button
            className="primary"
            onClick={() =>
              modal({
                title: sub,
                initial: cfg,
                fields: fs,
                submit: (v) => cmd("settings", { Data: v }),
              })
            }
          >
            <Settings2 />
            编辑设置
          </button>
        )}
      </Title>
      {fs && (
        <div className="box">
          {fs.map((f) => {
            const val = (cfg as Values)[f.key];
            return (
              <div className="setting" key={f.key}>
                <b>{f.label}</b>
                <span className="grow" />
                {typeof val === "boolean" ? (
                  <Pill tone={val ? "green" : "gray"}>
                    {val ? "开启" : "关闭"}
                  </Pill>
                ) : (
                  String(val) || "未设置"
                )}
              </div>
            );
          })}
          {sub === "会话设置" && (
            <p className="hint">
              优先分给在线且有余量的 AI 成员，再按上述策略分给人类成员。上限为 0
              的成员不参与自动分配。
            </p>
          )}
        </div>
      )}
      {sub === "OpenAPI" && (
        <div className="box">
          <h2>本地 HTTP 接口</h2>
          <p>当前浏览器使用登录 Cookie，仅同源访问。详细协议见 docs 目录。</p>
          <p>GET /api/state　授权数据快照</p>
          <p>POST /api/command　带 Version 的业务指令</p>
          <p>POST /api/split　模拟分流</p>
        </div>
      )}
      {pager}
      {live && sub === "操作日志" && data?.Issues?.length > 0 && (
        <div className="hint">
          异常任务（最近 50 条）
          {data?.Issues.map((v: Values, i: number) => (
            <div key={i}>
              {date(v.At)} · {v.Kind} · {v.Text}
            </div>
          ))}
        </div>
      )}
      {log && (
        <Table
          heads={["时间", "成员", "事件", "详情"]}
          rows={s.Events.filter((e) =>
            sub === "操作日志"
              ? !["在线", "登录", "Webhook"].includes(e.Kind)
              : sub.startsWith(e.Kind),
          )
            .reverse()
            .map((e) => [
              date(e.At),
              get(s.Members, e.Actor)?.Name || "系统",
              e.Kind,
              labels[e.Text.split(" ")[0]]
                ? labels[e.Text.split(" ")[0]] + " " + e.Text.split(" ")[1]
                : e.Text,
            ])}
        />
      )}
    </div>
  );
}
export function Reports() {
  const { s: base, sub, cmd, modal } = useDesk(),
    [days, set] = useState("7"),
    [ch, C] = useState(""),
    [member, M] = useState("");
  const { s, data, pager } = usePage(base, "reports", {
    days,
    channel: ch,
    owner: member,
    offset: String(-new Date().getTimezoneOffset()),
  });
  function stat(k: string, id: string, field = "N"): number {
    return data?.[k]?.find((r: Values) => r.Key === id)?.[field] ?? 0;
  }
  const dates = Array.from({ length: +days }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - Number(days) + i + 1);
    return dayKey(d.getTime());
  });
  const period = (t: number) => dates.includes(dayKey(t));
  const ps = s.Contacts.filter(
    (p) =>
      (!ch || ch === p.Channel) &&
      (!member || member === p.Owner) &&
      period(p.At),
  );
  const cs = s.Chats.filter(
    (c) =>
      (!ch || get(s.Contacts, c.Contact)?.Channel === ch) &&
      (!member || member === c.Owner) &&
      period(c.At),
  );
  const response = (id: string) => {
    const ms = s.Messages.filter((m) => m.Chat === id),
      first = ms.findIndex((m) => m.Source === "客户"),
      a = ms.find(
        (m, i) => i > first && ["成员", "AI", "工作流"].includes(m.Source),
      );
    return first >= 0 && a ? Math.round((a.At - ms[first].At) / 1000) : null;
  };
  const times = cs
    .map((c) => response(c.ID))
    .filter((n): n is number => n !== null);
  const ads = s.Items.filter(
      (i) => i.Kind === "ad" && i.Fields.Type === sub && period(i.At),
    ),
    ad = sub.includes("广告"),
    customers = sub === "客户分析",
    online = sub === "在线时长";
  const total = (key: string) =>
    ads.reduce((n, x) => n + Number(x.Fields[key]), 0);
  const unique = new Set(ps.map((p) => p.One)).size;
  const metrics =
    live && !ad
      ? customers
        ? [
            ["新增联系人", stat("ContactsAll", "all")],
            ["新增客户（去重）", stat("ContactsAll", "all", "People")],
            [
              "重复数",
              stat("ContactsAll", "all") - stat("ContactsAll", "all", "People"),
            ],
          ]
        : [
            ["新增会话", stat("ChatsAll", "all")],
            [
              "仍在处理",
              stat("ChatsAll", "all") - stat("ChatsAll", "all", "Closed"),
            ],
            [
              "平均首响（秒）",
              data && data.FirstSeconds >= 0 ? data.FirstSeconds : "—",
            ],
            ["在线成员", s.Members.filter((m) => m.Online).length],
          ]
      : ad
        ? [
            ["点击", total("ClicksAd")],
            ["线索", total("Leads")],
            ["花费", total("Spend").toFixed(2)],
          ]
        : customers
          ? [
              ["新增联系人", ps.length],
              ["新增客户（去重）", unique],
              ["重复数", ps.length - unique],
            ]
          : [
              ["新增会话", cs.length],
              ["仍在处理", cs.filter((c) => !c.Closed).length],
              [
                "平均首响（秒）",
                times.length
                  ? Math.round(times.reduce((n, x) => n + x, 0) / times.length)
                  : "—",
              ],
              ["在线成员", s.Members.filter((m) => m.Online).length],
            ];
  const trend =
      live && !ad
        ? dates.map((_, i) =>
            stat(customers ? "ContactsDay" : "ChatsDay", String(i)),
          )
        : dates.map(
            (d) =>
              (ad ? ads : customers ? ps : cs).filter((x) => dayKey(x.At) === d)
                .length,
          ),
    max = Math.max(1, ...trend);
  const summary = sub === "大报表";
  const heads = summary
    ? [
        "日期",
        "新增联系人",
        "新增会话",
        "已结束",
        "待回复",
        "成员回复",
        "工作流回复",
        "AI 回复",
      ]
    : ad
      ? ["广告名称", "点击", "线索", "花费", "时间"]
      : online
        ? ["成员", "状态", "累计在线分钟", "本次上线"]
        : customers
          ? ["成员", "新增联系人", "去重人数", "重复数"]
          : ["成员", "会话量", "已结束", "待回复", "客户消息", "成员回复"];
  const rows =
    live && !ad && !online
      ? summary
        ? dates
            .map((d, i) => {
              const k = String(i);
              return [
                d,
                stat("ContactsDay", k),
                stat("ChatsDay", k),
                stat("ChatsDay", k, "Closed"),
                stat("ChatsDay", k, "Pending"),
                stat("MessagesDay", k, "Replies"),
                stat("MessagesDay", k, "Flows"),
                stat("MessagesDay", k, "AI"),
              ];
            })
            .reverse()
        : [...s.Members, { ID: "", Name: "待分配" }]
            .filter((m) => !member || m.ID === member)
            .map((m) => {
              const k = m.ID,
                n = stat("ContactsOwner", k),
                p = stat("ContactsOwner", k, "People");
              return customers
                ? [m.Name, n, p, n - p]
                : [
                    m.Name,
                    stat("ChatsOwner", k),
                    stat("ChatsOwner", k, "Closed"),
                    stat("ChatsOwner", k, "Pending"),
                    stat("MessagesOwner", k, "Incoming"),
                    stat("MessagesOwner", k, "Replies"),
                  ];
            })
      : summary
        ? dates
            .slice()
            .reverse()
            .map((d) => {
              const daily = cs.filter((c) => dayKey(c.At) === d);
              const messages = s.Messages.filter(
                (m) =>
                  dayKey(m.At) === d &&
                  (!ch ||
                    get(s.Contacts, get(s.Chats, m.Chat)?.Contact)?.Channel ===
                      ch) &&
                  (!member || get(s.Chats, m.Chat)?.Owner === member),
              );
              return [
                d,
                ps.filter((p) => dayKey(p.At) === d).length,
                daily.length,
                daily.filter((c) => c.Closed).length,
                daily.filter((c) => c.Pending).length,
                ...["成员", "工作流", "AI"].map(
                  (k) => messages.filter((m) => m.Source === k).length,
                ),
              ];
            })
        : ad
          ? ads.map((x) => [
              x.Name,
              x.Fields.ClicksAd,
              x.Fields.Leads,
              x.Fields.Spend,
              date(x.At),
            ])
          : online
            ? s.Members.map((m) => [
                m.Name,
                m.Online ? "在线" : "离线",
                Math.floor(
                  (m.Duration + (m.Online ? Date.now() - m.Since : 0)) / 60000,
                ),
                date(m.Since),
              ])
            : [...s.Members, { ID: "", Name: "待分配" }]
                .filter((m) => !member || m.ID === member)
                .map((m) => {
                  const chats = cs.filter((c) => c.Owner === m.ID),
                    p = ps.filter((x) => x.Owner === m.ID),
                    n = new Set(p.map((x) => x.One)).size;
                  const count = (src: string) =>
                    s.Messages.filter(
                      (x) => get(chats, x.Chat) && x.Source === src,
                    ).length;
                  return customers
                    ? [m.Name, p.length, n, p.length - n]
                    : [
                        m.Name,
                        chats.length,
                        chats.filter((c) => c.Closed).length,
                        chats.filter((c) => c.Pending).length,
                        count("客户"),
                        count("成员"),
                      ];
                });
  return (
    <div className="page">
      <Title name={sub}>
        {ad && (
          <button
            className="btn"
            onClick={() =>
              modal({
                title: "手动录入广告数据",
                fields: [
                  req("Name", "名称"),
                  req("ClicksAd", "点击数", "number"),
                  req("Leads", "线索数", "number"),
                  req("Spend", "花费"),
                ],
                submit: (v) =>
                  cmd("item", {
                    Data: {
                      Kind: "ad",
                      Name: v.Name,
                      Enabled: true,
                      Fields: {
                        Type: sub,
                        ClicksAd: String(v.ClicksAd),
                        Leads: String(v.Leads),
                        Spend: v.Spend,
                      },
                    },
                  }),
              })
            }
          >
            添加数据
          </button>
        )}
        <button className="btn" onClick={() => download(sub, [heads, ...rows])}>
          <Download />
          导出
        </button>
      </Title>
      {!online && (
        <>
          <div className="bar">
            <Select
              value={days}
              onChange={set}
              options={[
                ["7", "近 7 天"],
                ["14", "近 14 天"],
                ["30", "近 30 天"],
              ]}
            />
            {!ad && (
              <>
                <Select
                  value={ch}
                  onChange={C}
                  options={[["", "全部渠道"], ...channels(s)]}
                />
                <Select
                  value={member}
                  onChange={M}
                  options={[["", "全部成员"], ...opts(s.Members)]}
                />
              </>
            )}
          </div>
          <div className="metrics">
            {metrics.map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="box">
            <h3>{customers ? "新增联系人" : ad ? "广告记录" : "会话量"}趋势</h3>
            <div className="trend">
              {trend.map((v, i) => (
                <div key={i}>
                  <b>{v}</b>
                  <i style={{ height: (95 * v) / max + 2 }} />
                  <small>
                    {i % Math.ceil(+days / 14) === 0 ? dates[i].slice(5) : " "}
                  </small>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {pager}
      <Table heads={heads} rows={rows} />
    </div>
  );
}
