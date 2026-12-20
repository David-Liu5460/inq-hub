import { live, usePage, request } from "./live";
import type { State } from "./types";
import { useState, useRef } from "react";
import { Plus, Download, Upload, BookmarkPlus } from "lucide-react";
import Papa from "papaparse";
import {
  Avatar,
  field,
  sel,
  req,
  Select,
  SearchBox,
  Table,
  Title,
  words,
  useDesk,
  get,
  opts,
  channels,
  match,
  date,
  download,
  Tags,
  Pill,
} from "./ui";
import type { Contact } from "./types";

export function useContact(context?: State) {
  const { s: base, me, cmd, modal, go } = useDesk();
  const s = context ?? base;
  function edit(p?: Contact) {
    const extra = words(s.Settings.Fields);
    modal({
      title: p ? "编辑联系人" : "添加联系人",
      initial: p
        ? {
            ...p,
            ...Object.fromEntries(extra.map((k) => ["@" + k, p.Extra?.[k]])),
          }
        : { Channel: s.Channels[0]?.ID, Status: "正常", Owner: me.ID },
      fields: [
        req("Name", "姓名"),
        { ...sel("Channel", "社媒账号", channels(s), true), disabled: !!p },
        {
          disabled: live && !!p,
          ...field(
            "External",
            "社媒官方 ID",
            "text",
            undefined,
            false,
            "留空自动生成，同一账号内唯一",
          ),
        },
        sel("One", "关联客户", [
          ["", "独立客户"],
          ...Array.from(
            new Map(s.Contacts.map((c) => [c.One, c.Name])).entries(),
          ).map(([one, name]): [string, string] => [one, name + " · " + one]),
        ]),
        ...(!p
          ? [sel("Owner", "接待成员", [["", "待分配"], ...opts(s.Members)])]
          : []),
        field("Email", "邮箱", "email"),
        field("Phone", "手机"),
        field("Country", "国家/地区"),
        field("City", "城市"),
        field("Language", "语言"),
        sel("Status", "联系状态", ["正常", "退订", "黑名单"], true),
        field("Tags", "访客标签（逗号分隔）"),
        ...extra.map((k) => field("@" + k, k)),
        field("Note", "备注", "area"),
      ],
      submit: (v) =>
        cmd("contact", {
          Data: {
            ...v,
            Extra: Object.fromEntries(extra.map((k) => [k, v["@" + k] || ""])),
          },
        }),
    });
  }
  function receive(p: Contact) {
    modal({
      title: "模拟进线 · " + p.Name,
      fields: [req("Text", "客户发来的消息", "area")],
      ok: "模拟收信",
      submit: async (v) => {
        const st = (
          await cmd("inbound", { ID: p.ID, Text: v.Text }, "已接收本地消息")
        ).State;
        const c = st.Chats.find((c) => c.Contact === p.ID && !c.Closed);
        if (c) go("聊天", "全部", c.ID);
      },
    });
  }
  async function chat(p: Contact) {
    const v = await cmd("open", { ID: p.ID }, "");
    go(
      "聊天",
      "全部",
      v.State.Chats.find((c) => c.Contact === p.ID && !c.Closed)?.ID,
    );
  }
  return { edit, receive, chat };
}
export function Customers() {
  const { sub, s: base, modal, cmd, go, toast, focus } = useDesk();
  const [q, Q] = useState(focus || ""),
    [ch, C] = useState(""),
    [owner, O] = useState(""),
    [tag, T] = useState(""),
    [group, G] = useState(false),
    [ids, I] = useState<string[]>([]),
    [status, S] = useState("");
  const upload = useRef<HTMLInputElement>(null);
  const params = {
    q,
    channel: ch,
    owner,
    tag,
    status,
    group: group ? "1" : "",
  };
  const { s, data, pager } = usePage(
    base,
    sub === "客户列表" ? "contacts" : sub === "会话列表" ? "chats" : "messages",
    params,
    true,
  );
  const { edit, receive, chat } = useContact(s);
  const filtered = live
    ? s.Contacts
    : s.Contacts.filter(
        (c) =>
          (!ch || ch === c.Channel) &&
          (!owner || c.Owner === owner) &&
          (!status || c.Status === status) &&
          (!tag || words(c.Tags).includes(tag)) &&
          match(
            q,
            c.Name,
            c.One,
            c.External,
            c.Email,
            c.Phone,
            c.Note,
            c.Country,
            c.City,
            c.Tags,
            ...Object.values(c.Extra || {}),
          ),
      ).reverse();
  const rows = group
    ? [...new Map(filtered.map((c) => [c.One, c])).values()]
    : filtered;
  const headers = [
    "姓名",
    "ONE ID",
    "社媒账号",
    "接待成员",
    "访客标签",
    "手机",
    "邮箱",
    "地区",
    "状态",
    "创建时间",
  ];
  const cells = (c: Contact) => [
    c.Name,
    c.One,
    get(s.Channels, c.Channel)?.Name,
    get(s.Members, c.Owner)?.Name || "待分配",
    c.Tags,
    c.Phone,
    c.Email,
    c.Country,
    c.Status,
    date(c.At),
  ];
  const tags = [
    ...new Set([
      ...(data?.Tags || []),
      ...s.Contacts.flatMap((p) => words(p.Tags)),
      ...s.Items.filter((x) => x.Kind === "tag").map((x) => x.Name),
    ]),
  ];
  const filters = (
    <>
      <Select
        value={ch}
        onChange={C}
        options={[["", "全部渠道"], ...channels(s)]}
      />
      <Select
        value={owner}
        onChange={O}
        options={[["", "全部成员"], ...opts(s.Members)]}
      />
    </>
  );
  if (sub !== "客户列表") {
    const history = sub === "搜索聊天内容";
    const list = live
      ? s.Chats
      : s.Chats.filter((c) => {
          const p = get(s.Contacts, c.Contact)!;
          return (
            (!ch || p.Channel === ch) &&
            (!owner || c.Owner === owner) &&
            (history || match(q, c.ID, p.Name, c.Tags, c.Note))
          );
        }).sort((a, b) => b.Last - a.Last);
    return (
      <div className="page">
        <Title name={sub} />
        <div className="bar">
          <SearchBox
            value={q}
            set={Q}
            placeholder={history ? "搜索消息正文" : "会话 ID、姓名、标签"}
          />
          {filters}
        </div>
        {pager}
        {history ? (
          <Table
            heads={["联系人", "消息内容", "来源", "时间", "操作"]}
            rows={(live
              ? s.Messages
              : s.Messages.filter(
                  (m) => get(list, m.Chat) && match(q, m.Text),
                ).reverse()
            ).map((m) => [
              get(s.Contacts, get(list, m.Chat)!.Contact)?.Name,
              <div className="preview">{m.Text}</div>,
              m.Source,
              date(m.At),
              <button
                className="link"
                onClick={() =>
                  go(
                    "聊天",
                    get(list, m.Chat)?.Closed ? "已结束" : "全部",
                    m.Chat,
                  )
                }
              >
                查看
              </button>,
            ])}
          />
        ) : (
          <Table
            heads={[
              "联系人",
              "会话 ID",
              "接待成员",
              "协作者",
              "状态",
              "标签",
              "备注",
              "生成时间",
              "最后沟通",
              "操作",
            ]}
            rows={list.map((c) => [
              get(s.Contacts, c.Contact)?.Name,
              c.ID,
              get(s.Members, c.Owner)?.Name || "待分配",
              get(s.Members, c.Helper)?.Name,
              c.Closed ? "已结束" : c.Pending ? "未回" : "接待中",
              <Tags text={c.Tags} />,
              c.Note,
              date(c.At),
              date(c.Last),
              <button
                className="link"
                onClick={() => go("聊天", c.Closed ? "已结束" : "全部", c.ID)}
              >
                查看
              </button>,
            ])}
          />
        )}
      </div>
    );
  }
  const views = s.Items.filter((x) => x.Kind === "view");
  return (
    <div className="page">
      <Title name="客户列表">
        <input
          type="file"
          accept=".csv"
          hidden
          ref={upload}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            Papa.parse<Record<string, string>>(f, {
              header: true,
              skipEmptyLines: true,
              complete: (r) => {
                if (!r.data.length || !r.meta.fields?.includes("姓名")) {
                  toast("CSV 需要姓名列");
                  return;
                }
                modal({
                  title: "导入 " + r.data.length + " 条联系人",
                  initial: { Channel: ch || s.Channels[0].ID },
                  fields: [sel("Channel", "默认渠道", channels(s), true)],
                  body: "支持姓名、邮箱、手机、访客标签、地区和社媒账号列，每批最多 500 条。",
                  submit: (v) =>
                    cmd("import", {
                      Data: r.data.map((x) => ({
                        Name: x.姓名,
                        Email: x.邮箱,
                        Phone: x.手机,
                        Tags: x.访客标签,
                        Country: x.地区,
                        Status: x.状态 || "正常",
                        Channel:
                          s.Channels.find((c) => c.Name === x.社媒账号)?.ID ||
                          v.Channel,
                      })),
                    }),
                });
              },
            });
          }}
        />
        <button className="btn" onClick={() => upload.current?.click()}>
          <Upload />
          导入
        </button>
        <button
          className="btn"
          onClick={async () => {
            if (!live) return download("客户", [headers, ...rows.map(cells)]);
            const results: Contact[] = [];
            try {
              for (let page = 1; ; page++) {
                const res = await request(
                  "contacts?" +
                    new URLSearchParams({
                      ...params,
                      page: String(page),
                      limit: "100",
                    }),
                );
                if (page > 1 && res.State.Version !== s.Version)
                  throw Error("数据已变化，请重试导出");
                results.push(...res.State.Contacts);
                if (results.length >= res.Total || !res.State.Contacts.length)
                  break;
              }
              download("客户", [headers, ...results.map(cells)]);
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        >
          <Download />
          导出
        </button>
        <button className="primary" onClick={() => edit()}>
          <Plus />
          添加联系人
        </button>
      </Title>
      <div className="tabs">
        {["联系人视角", "客户视角"].map((x, i) => (
          <button
            key={i}
            className={+group === i ? "active" : ""}
            onClick={() => {
              G(!!i);
              I([]);
            }}
          >
            {x}
          </button>
        ))}
        {views.map((v) => (
          <button
            key={v.ID}
            onClick={() => {
              const f = v.Fields;
              Q(f.q);
              C(f.ch);
              O(f.owner);
              T(f.tag);
              S(f.status);
              I([]);
            }}
          >
            {v.Name}
          </button>
        ))}
        <button
          onClick={() =>
            modal({
              title: "保存当前筛选",
              fields: [req("Name", "视图名称")],
              submit: (v) =>
                cmd("item", {
                  Data: {
                    Name: v.Name,
                    Kind: "view",
                    Fields: { Scope: "私人", q, ch, owner, tag, status },
                  },
                }),
            })
          }
        >
          <BookmarkPlus size={15} />
          保存视图
        </button>
      </div>
      <div className="bar">
        <SearchBox value={q} set={Q} placeholder="姓名、地区、邮箱、ONE ID" />
        {filters}
        <Select
          value={tag}
          onChange={T}
          options={[["", "全部标签"], ...tags]}
        />
        <Select
          value={status}
          onChange={S}
          options={[["", "全部状态"], "正常", "退订", "黑名单"]}
        />
        {!!ids.length && (
          <button
            className="btn"
            onClick={() =>
              modal({
                title: "批量打标 · " + ids.length + " 位联系人",
                fields: [req("Text", "标签")],
                submit: async (v) => {
                  await cmd("tag", { IDs: ids, Text: v.Text });
                  I([]);
                },
              })
            }
          >
            批量打标 ({ids.length})
          </button>
        )}
      </div>
      {pager}
      <Table
        heads={[
          <input
            type="checkbox"
            aria-label="全选"
            checked={!!rows.length && rows.every((x) => ids.includes(x.ID))}
            onChange={(e) => I(e.target.checked ? rows.map((x) => x.ID) : [])}
          />,
          group ? "客户与关联身份" : "姓名",
          "操作",
          ...headers.slice(1),
        ]}
        rows={rows.map((c) => {
          const raw = cells(c),
            linked = s.Contacts.filter((p) => p.One === c.One);
          return [
            <input
              type="checkbox"
              checked={ids.includes(c.ID)}
              onChange={(e) =>
                I(
                  e.target.checked
                    ? [...ids, c.ID]
                    : ids.filter((id) => id !== c.ID),
                )
              }
            />,
            <button
              onClick={() =>
                group
                  ? live
                    ? modal({
                        title: "关联身份 · " + c.One,
                        body: <Linked one={c.One} />,
                      })
                    : modal({
                        title: "关联身份 · " + c.One,
                        body: linked.map((p) => (
                          <p key={p.ID}>
                            {p.Name} · {get(s.Channels, p.Channel)?.Platform} ·{" "}
                            {p.External}
                          </p>
                        )),
                      })
                  : edit(c)
              }
            >
              <Avatar
                name={c.Name}
                size={30}
                channel={get(s.Channels, c.Channel)}
              />
              <b>{c.Name}</b>
              {group && !live && <Pill>{linked.length} 个身份</Pill>}
            </button>,
            <div className="actions">
              <button onClick={() => edit(c)}>编辑</button>
              <button onClick={() => chat(c).catch(() => {})}>回聊</button>
              {!live && <button onClick={() => receive(c)}>模拟进线</button>}
            </div>,
            ...raw.slice(1, 4),
            <Tags text={c.Tags} />,
            ...raw.slice(5),
          ];
        })}
      />
    </div>
  );
}
function Linked({ one }: { one: string }) {
  const { s: base } = useDesk();
  const { s, pager } = usePage(base, "contacts", { one }, true);
  return (
    <>
      {pager}
      {s.Contacts.map((p) => (
        <p key={p.ID}>
          {p.Name} · {get(s.Channels, p.Channel)?.Platform} · {p.External}
        </p>
      ))}
    </>
  );
}
