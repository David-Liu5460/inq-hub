import { live, usePage } from "./live";
import { useState } from "react";
import { Plus, ArrowRight, GitBranch, MessageSquare } from "lucide-react";
import {
  useDesk,
  Title,
  Table,
  SearchBox,
  Select,
  Pill,
  Toggle,
  sel,
  req,
  field,
  channels,
  get,
  match,
  words,
  opts,
  date,
  dayKey,
  clock,
  type Values,
} from "./ui";
import type { Campaign, Flow } from "./types";
const rate = (v: number, n: number) =>
  n ? Math.round((v / n) * 1000) / 10 + "%" : "0%";
function Audience({ v }: { v: Values }) {
  const { s } = useDesk();
  const { data, pager } = usePage(s, "audience", {
    channel: v.Channel || "",
    tag: v.Tag || "",
  });
  return <>{data?.Count ?? pager}</>;
}
function Details({ x }: { x: Campaign }) {
  const { s: base } = useDesk();
  const { s, pager } = usePage(base, "deliveries", { id: x.ID });
  return (
    <>
      <p>{x.Text}</p>
      <small>最近 100 条投递结果</small>
      {pager}
      {s.Deliveries.map((d) => (
        <div key={d.ID} className="entry">
          {get(s.Contacts, d.Contact)?.Name} · {date(d.At)} ·{" "}
          {d.Error || "已受理"} {d.Read ? "已读" : ""}{" "}
          {d.Replied ? "已回复" : ""}
        </div>
      ))}
    </>
  );
}
export function Marketing() {
  const { s: base, sub, cmd, modal } = useDesk(),
    { s, data, pager } = usePage(base, "campaigns"),
    [q, Q] = useState(""),
    [status, S] = useState(""),
    [channel, C] = useState("");
  const templates = s.Items.filter((x) => x.Kind === "template");
  const audience = (v: Values) =>
    s.Contacts.filter(
      (p) =>
        p.Channel === v.Channel &&
        p.Status === "正常" &&
        (!v.Tag || words(p.Tags).includes(v.Tag)),
    );
  const tags = live
    ? data?.Tags || []
    : [...new Set(s.Contacts.flatMap((c) => words(c.Tags)))];
  function edit(x?: Campaign) {
    modal({
      title: x ? "编辑计划" : "创建计划",
      initial: {
        Every: sub === "循环计划" ? 1 : 0,
        Channel: s.Channels[0]?.ID,
        ...x,
        When: x?.Next ? dayKey(x.Next) + "T" + clock(x.Next) : "",
      },
      fields: [
        req("Name", "计划名称"),
        sel(
          "Channel",
          "发送渠道",
          live
            ? opts(
                s.Channels.filter(
                  (c) =>
                    c.Enabled &&
                    ["聊天插件", "Telegram Bot"].includes(c.Platform),
                ),
              )
            : channels(s),
          true,
        ),
        sel("Tag", "目标标签", [
          ["", live ? "已同意接收活动的联系人" : "所有正常联系人"],
          ...tags,
        ]),
        sel("Template", "消息模板", [["", "手动输入"], ...opts(templates)]),
        { ...req("Text", "消息内容", "area"), show: (v) => !v.Template },
        field("When", "首次执行时间（留空为确认后立即执行）", "datetime-local"),
        field("Every", "循环间隔（天，0 为单次）", "number"),
      ],
      body: (v) => (
        <div className="hint">
          {v.Template && <p>{get(templates, v.Template)?.Fields.Text}</p>}
          预计触达 <b>{live ? <Audience v={v} /> : audience(v).length}</b>{" "}
          人，已排除退订和黑名单。可用「
          {"{{姓名}}"}」插入姓名。
        </div>
      ),
      ok: "保存草稿",
      submit: (v) =>
        cmd("plan", {
          Data: {
            ...v,
            Every: Number(v.Every),
            Next: v.When ? new Date(v.When).getTime() : 0,
            Text: v.Template ? get(templates, v.Template)?.Fields.Text : v.Text,
          },
        }),
    });
  }
  const list = s.Campaigns.filter(
    (x) =>
      (sub === "回收站"
        ? x.Status === "回收站"
        : x.Status !== "回收站" &&
          (sub === "循环计划" ? x.Every > 0 : !x.Every)) &&
      match(q, x.Name) &&
      (!status || status === x.Status) &&
      (!channel || channel === x.Channel),
  ).reverse();
  function detail(x: Campaign) {
    const ds = s.Deliveries.filter((d) => d.Campaign === x.ID);
    modal({
      title: x.Name,
      body: live ? (
        <Details x={x} />
      ) : (
        <>
          <p>{x.Text}</p>
          <small>以下是本地逐次投递结果。点击模拟已读可生成回执。</small>
          {ds.map((d) => (
            <div key={d.ID} className="entry">
              {get(s.Contacts, d.Contact)?.Name} · {date(d.At)} ·{" "}
              {d.Error || "成功"} {d.Replied ? "已回复" : ""}
              {!d.Error &&
                (d.Read ? (
                  " 已读"
                ) : (
                  <button
                    className="link"
                    onClick={async () => {
                      try {
                        await cmd("receipt", { ID: d.ID });
                        modal(null);
                      } catch {}
                    }}
                  >
                    模拟已读
                  </button>
                ))}
            </div>
          ))}
        </>
      ),
    });
  }
  const change = (x: Campaign, Value: string) =>
    cmd("planStatus", { ID: x.ID, Value }).catch(() => {});
  return (
    <div className="page">
      <Title name={sub}>
        {sub !== "回收站" && (
          <button className="primary" onClick={() => edit()}>
            <Plus />
            创建计划
          </button>
        )}
      </Title>
      <div className="bar">
        <SearchBox value={q} set={Q} placeholder="搜索计划名称" />
        <Select
          value={status}
          onChange={S}
          options={[["", "全部状态"], "草稿", "运行中", "已完成", "已暂停"]}
        />
        <Select
          value={channel}
          onChange={C}
          options={[["", "全部渠道"], ...channels(s)]}
        />
      </div>
      <p className="hint">
        {live
          ? "仅触达已订阅访客。网站消息写入会话，Telegram 消息按平台受理计数。"
          : "本地模拟发送，按投递人次统计。"}
        客户在成功触达后 7 天内回复计入最近一条投递。
      </p>
      {pager}
      <Table
        heads={[
          "计划名称",
          "状态",
          "操作",
          "发送渠道",
          "规则",
          "计划人次",
          "成功 / 成功率",
          "已读 / 已读率",
          "回复 / 回复率",
          "执行时间",
        ]}
        rows={list.map((x) => {
          const stats = data?.Stats?.find((v: Values) => v.ID === x.ID),
            d = s.Deliveries.filter((v) => v.Campaign === x.ID),
            n = stats?.Success ?? d.filter((v) => !v.Error).length,
            r = stats?.Read ?? d.filter((v) => v.Read).length,
            b = stats?.Replied ?? d.filter((v) => v.Replied).length;
          return [
            <button className="link" onClick={() => detail(x)}>
              {x.Name}
            </button>,
            <Pill tone={x.Status === "草稿" ? "blue" : "green"}>
              {x.Status}
            </Pill>,
            <div className="actions">
              {x.Status === "草稿" && (
                <button onClick={() => edit(x)}>编辑</button>
              )}
              {["草稿", "已暂停"].includes(x.Status) && (
                <button
                  onClick={() =>
                    modal({
                      title: "确认启动群发",
                      body: (
                        <>
                          <p>{x.Text}</p>预计{" "}
                          {live ? <Audience v={x} /> : audience(x).length} 人 ·{" "}
                          {x.Next > Date.now() ? date(x.Next) : "立即执行"} ·
                          {live ? "将向已订阅客户实际投递" : "仅写入本地会话"}
                        </>
                      ),
                      ok: "确认启动",
                      submit: () => cmd("schedule", { ID: x.ID }, "已启动"),
                    })
                  }
                >
                  启动
                </button>
              )}
              {x.Status === "运行中" ? (
                <button onClick={() => change(x, "已暂停")}>暂停</button>
              ) : x.Status === "回收站" ? (
                <button onClick={() => change(x, "草稿")}>还原</button>
              ) : (
                <button onClick={() => change(x, "回收站")}>回收</button>
              )}
            </div>,
            get(s.Channels, x.Channel)?.Name,
            x.Every ? "每 " + x.Every + " 天" : "单次",
            live ? (stats?.N ?? 0) : d.length || audience(x).length,
            n + " / " + rate(n, stats?.N ?? d.length),
            r + " / " + rate(r, n),
            b + " / " + rate(b, n),
            date(
              x.Status === "已完成"
                ? stats?.At || d.at(-1)?.At || x.Next
                : x.Next,
            ),
          ];
        })}
      />
    </div>
  );
}
export function Workflows() {
  const { s: base, cmd, modal, sub } = useDesk(),
    { s, data, pager } = usePage(base, "flows"),
    [q, Q] = useState(""),
    [ch, C] = useState(""),
    [status, S] = useState("");
  function edit(x?: Flow) {
    modal({
      title: x ? "编辑工作流" : "创建工作流",
      initial: x
        ? {
            ...x,
            ElseTo: x.ElseAction === "转接" ? x.ElseValue : "",
            ElseValue: x.ElseAction === "转接" ? "" : x.ElseValue,
            To: x.Action === "转接" ? x.Value : "",
            Value: x.Action === "转接" ? "" : x.Value,
          }
        : { Trigger: "收到消息", Action: "回复", Enabled: true },
      fields: [
        req("Name", "名称"),
        field("Category", "分类"),
        sel("Channel", "限定渠道", [["", "全部渠道"], ...channels(s)]),
        sel("Trigger", "触发事件", ["收到消息", "创建会话"], true),
        field("Keyword", "包含关键词（留空匹配全部）"),
        field("RequiredTag", "联系人必须具备的标签（选填）"),
        sel("Action", "匹配时执行", ["回复", "打标签", "转接"], true),
        {
          ...sel("To", "转接至", opts(s.Members), true),
          show: (v) => v.Action === "转接",
        },
        {
          ...req("Value", "回复内容或标签", "area"),
          show: (v) => v.Action !== "转接",
        },
        sel("ElseAction", "不匹配时执行", [
          ["", "跳过"],
          "回复",
          "打标签",
          "转接",
        ]),
        {
          ...sel("ElseTo", "否则转接至", opts(s.Members), true),
          show: (v) => v.ElseAction === "转接",
        },
        {
          ...req("ElseValue", "否则回复内容或标签", "area"),
          show: (v) => v.ElseAction && v.ElseAction !== "转接",
        },
        field("Enabled", "启用", "toggle"),
      ],
      body: (v) => (
        <div className="hint flex">
          <MessageSquare size={15} />
          {v.Trigger}
          <ArrowRight size={15} />
          <GitBranch size={16} />
          {[v.Keyword, v.RequiredTag].filter(Boolean).join(" + ") || "全部"}
          <ArrowRight size={15} />
          {v.Action}
          {v.ElseAction && " / 否则" + v.ElseAction}
        </div>
      ),
      submit: (v) =>
        cmd("flow", {
          Data: {
            ...v,
            ElseValue: v.ElseAction === "转接" ? v.ElseTo : v.ElseValue,
            Value: v.Action === "转接" ? v.To : v.Value,
          },
        }),
    });
  }
  if (sub === "执行记录")
    return (
      <div className="page">
        <Title name={sub} />
        {pager}
        {live && <small>最近 300 条执行记录</small>}
        <Table
          heads={["工作流", "联系人", "时间", "结果"]}
          rows={s.Runs.slice()
            .reverse()
            .map((r) => [
              get(s.Flows, r.Flow)?.Name,
              get(s.Contacts, r.Contact)?.Name,
              date(r.At),
              r.Result,
            ])}
        />
      </div>
    );
  return (
    <div className="page">
      {pager}
      <Title name="工作流">
        <button className="primary" onClick={() => edit()}>
          <Plus />
          创建工作流
        </button>
      </Title>
      <div className="bar">
        <SearchBox value={q} set={Q} placeholder="名称、分类或 ID" />
        <Select
          value={ch}
          onChange={C}
          options={[["", "全部渠道"], ...channels(s)]}
        />
        <Select
          value={status}
          onChange={S}
          options={[["", "全部状态"], "启用", "停用"]}
        />
      </div>
      <Table
        heads={[
          "启用",
          "工作流名称",
          "分类",
          "触发条件",
          "动作",
          "近 7 天触发",
          "触发人数",
          "完成度",
          "操作",
        ]}
        rows={s.Flows.filter(
          (x) =>
            match(q, x.Name, x.Category, x.ID) &&
            (!ch || !x.Channel || x.Channel === ch) &&
            (!status || x.Enabled === (status === "启用")),
        ).map((x) => {
          const stats = data?.Stats?.find((r: Values) => r.ID === x.ID),
            runs = s.Runs.filter(
              (r) => r.Flow === x.ID && Date.now() - r.At < 7 * 86400000,
            );
          return [
            <Toggle
              label={x.Name}
              value={x.Enabled}
              change={() =>
                cmd("flow", { Data: { ...x, Enabled: !x.Enabled } }).catch(
                  () => {},
                )
              }
            />,
            <b>{x.Name}</b>,
            x.Category,
            x.Trigger + " · " + (x.Keyword || "全部"),
            x.Action,
            stats?.N ?? runs.length,
            stats?.People ?? new Set(runs.map((r) => r.Contact)).size,
            stats
              ? rate(stats.Success, stats.N)
              : rate(
                  runs.filter((r) => r.Result === "成功").length,
                  runs.length,
                ),
            <div className="actions">
              <button onClick={() => edit(x)}>编辑</button>
              <button
                onClick={() =>
                  modal({
                    title: "工作流试算 · " + x.Name,
                    fields: [
                      sel("Channel", "渠道", channels(s)),
                      field("New", "新会话", "toggle"),
                      field("Tags", "访客标签"),
                      field("Text", "客户消息", "area"),
                    ],
                    body: (v) => (
                      <div className="hint">
                        {(!x.Channel || v.Channel === x.Channel) &&
                        (x.Trigger === "收到消息" || v.New)
                          ? (!x.RequiredTag ||
                              words(v.Tags).includes(x.RequiredTag)) &&
                            match(x.Keyword, v.Text || "")
                            ? "匹配 → " +
                              x.Action +
                              " · " +
                              (x.Action === "转接"
                                ? get(s.Members, x.Value)?.Name
                                : x.Value)
                            : x.ElseAction
                              ? "进入否则分支 → " + x.ElseAction
                              : "未匹配"
                          : "事件或渠道不匹配"}
                        （不写入）
                      </div>
                    ),
                  })
                }
              >
                试算
              </button>
            </div>,
          ];
        })}
      />
    </div>
  );
}
