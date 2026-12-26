import { useAutoReply } from "./autoReply";
import { useReading } from "./incoming";
import { TranslateEditor } from "./whatsapp";
import { crm, useQuery } from "./crm";
import { live, usePage, merge, request } from "./live";
import type { Message } from "./types";
import { useState, useEffect, useRef } from "react";
import {
  Inbox,
  UserRound,
  Bot,
  Clock3,
  Users,
  Handshake,
  CircleCheck,
  ArrowLeftRight,
  CheckCheck,
  SendHorizontal,
  Smile,
  MessageSquareText,
  Paperclip,
  Star,
  PanelRight,
  Plus,
  PencilLine,
  Sparkles,
  Languages,
  ArrowLeft,
  ChevronRight,
  ListFilter,
  Archive,
  MessagesSquare,
  MonitorSmartphone,
} from "lucide-react";
import {
  useDesk,
  Avatar,
  SearchBox,
  Tags,
  get,
  match,
  clock,
  date,
  dayKey,
  field,
  req,
  sel,
  opts,
  Info,
  Pill,
  Empty,
  Select,
  channels,
} from "./ui";
import { useContact } from "./customers";
import type { Chat } from "./types";
const scopes = [
  "全部",
  "我的",
  "AI 成员",
  "待分配",
  "团队",
  "我协作的",
  "已结束",
];
const icons = [Inbox, UserRound, Bot, Clock3, Users, Handshake, Archive];
export function InboxPage({ platform = "" }: { platform?: string }) {
  const { params: initial } = crm();
  const { s: base, me, modal, cmd, go, sub, focus, toast } = useDesk();
  const [q, Q] = useState(""),
    [filter, F] = useState(initial.pending ? "未回" : "全部"),
    [ch, C] = useState(initial.whatsapp ? "whatsapp" : ""),
    [scope, A] = useState(sub),
    [selected, pick] = useState(focus),
    [profile, P] = useState(window.innerWidth >= 1160),
    [mode, M] = useState("客户资料"),
    [note, N] = useState(false),
    [replyDraft, setReplyDraft] = useState(""),
    [noteDraft, setNoteDraft] = useState(""),
    [picker, B] = useState(""),
    [mobile, L] = useState(!!focus),
    [menu, U] = useState(false),
    [more, R] = useState(false);
  const end = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const inbox = usePage(
    base,
    "inbox",
    {
      scope,
      filter,
      channel: platform || ch,
      q,
      focus: platform ? "" : focus,
      owner: initial.owner || "",
    },
    true,
  );
  const target = (get(inbox.s.Chats, selected) || inbox.s.Chats[0])?.ID;
  const thread = usePage(base, target ? "thread" : "", { id: target || "" });
  const s = live
    ? {
        ...inbox.s,
        Items: thread.s.Items,
        Contacts: merge(inbox.s.Contacts, thread.s.Contacts),
        Chats: merge(inbox.s.Chats, thread.s.Chats),
      }
    : base;
  const { edit, receive, chat } = useContact(s);
  const [older, extend] = useState<{
    id: string;
    rows: Message[];
    more: boolean;
  }>();
  const [loading, setLoading] = useState(false);
  const owned = (c: Chat, k: string) =>
    k === "已结束"
      ? !!c.Closed
      : !c.Closed &&
        [
          true,
          c.Owner === me.ID,
          get(s.Members, c.Owner)?.AI,
          !c.Owner,
          c.Owner && c.Owner !== me.ID,
          c.Helper === me.ID,
        ][scopes.indexOf(k)];
  const list = live
    ? inbox.s.Chats
    : s.Chats.filter((c) => {
        const p = get(s.Contacts, c.Contact)!;
        return (
          owned(c, scope) &&
          (!ch || ch === p.Channel) &&
          match(q, p.Name, p.Email, p.Phone, p.Note, p.Tags) &&
          (
            {
              全部: true,
              未读: c.Unread > 0,
              已读: !c.Unread,
              未回: c.Pending,
            } as Record<string, boolean>
          )[filter]
        );
      }).sort((a, b) => b.Last - a.Last);
  const c = get(list, selected) || list[0],
    p = get(s.Contacts, c?.Contact),
    a = get(s.Members, c?.Owner),
    channel = get(s.Channels, p?.Channel);
  const earlier = older?.id === c?.ID ? older : undefined;
  const msgs = live
    ? merge(earlier?.rows ?? [], thread.s.Messages)
    : s.Messages.filter((m) => m.Chat === c?.ID);
  const whatsapp = channel?.Platform === "WhatsApp API";
  const draft = note ? noteDraft : replyDraft;
  const D = note ? setNoteDraft : setReplyDraft;
  const reading = useReading(
    c?.ID || "",
    msgs,
    !live || !!thread.data,
    whatsapp,
  );
  const reply = useAutoReply(draft, whatsapp && !note && !c?.Closed);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [msgs.at(-1)?.ID, c?.ID, mobile]);
  useEffect(() => {
    B("");
    setReplyDraft("");
    setNoteDraft("");
    N(false);
    M("客户资料");
    if (c && c.ID !== selected) pick(c.ID);
  }, [c?.ID]);
  function choose(x: Chat) {
    pick(x.ID);
    L(true);
    if (x.Unread && filter !== "未读")
      cmd("read", { ID: x.ID }, "").catch(() => {});
  }
  function changeView(k: string) {
    A(k);
    pick("");
    F("全部");
    U(false);
    L(false);
  }
  const items = (kind: string) =>
    s.Items.filter((x) => x.Kind === kind && x.Enabled);
  const { edit: createSale, detail } = crm();
  const linked = useQuery(p ? "sales/records" : "", {
    touch: p?.ID || "",
    pool: "all",
  });
  const person = p?.Name || "";
  async function send() {
    if (!reply.text) return;
    try {
      await cmd(
        note ? "note" : "send",
        { ID: c.ID, Text: reply.text },
        note ? "已添加内部备注" : "",
      );
      D("");
      B("");
      input.current?.focus();
    } catch {}
  }
  function finish() {
    const submit = async () => {
      await cmd("close", { ID: c.ID }, "会话已结束");
      L(false);
    };
    if (s.Settings.Quick) submit().catch(() => {});
    else
      modal({
        title: "结束会话",
        body: "结束与 " + person + " 的会话？历史记录可在「已结束」查看。",
        ok: "确认结束",
        submit,
      });
  }
  function meta() {
    modal({
      title: "会话详情",
      initial: c,
      fields: [
        sel("Helper", "协作者", [
          ["", "无"],
          ...opts(s.Members.filter((x) => x.ID !== c.Owner && x.Enabled)),
        ]),
        field(
          "Tags",
          "会话标签（逗号分隔）",
          "text",
          undefined,
          false,
          items("chatTag")
            .map((x) => x.Name)
            .join("、"),
        ),
        field("Note", "会话备注", "area"),
      ],
      submit: (v) => cmd("chatMeta", { ID: c.ID, Data: v }),
    });
  }
  const pickerItems = items(picker === "话术" ? "reply" : "material");
  function insert(t: string) {
    D((x) => x + t.replaceAll("{{姓名}}", person));
    B("");
    input.current?.focus();
  }
  const lastIn = msgs.filter((m) => m.Source === "客户").at(-1)?.Text || "";
  const rec =
    items("reply").find(
      (x) =>
        /寄|物流|送|快递|运费/.test(lastIn) && x.Fields.Category === "物流",
    ) || items("reply").at(-1);
  return (
    <div
      className={
        "inbox " +
        (mobile ? "threadOn " : "") +
        (menu ? "menuOn " : "") +
        (profile ? "profileOn" : "")
      }
    >
      <aside className="side chatSide">
        <h2>聊天</h2>
        {scopes.map((x, i) => {
          const Icon = icons[i],
            count = live
              ? (inbox.data?.Counts?.[i] ?? 0)
              : s.Chats.filter((c) => owned(c, x)).length;
          return (
            <button
              key={x}
              className={scope === x ? "selected" : ""}
              onClick={() => changeView(x)}
            >
              <Icon size={17} />
              {x}
              <span className="grow" />
              <span className="count">{count || ""}</span>
            </button>
          );
        })}
        <hr />
        <small>
          自定义视图
          <button
            aria-label="保存聊天视图"
            onClick={() =>
              modal({
                title: "保存聊天视图",
                fields: [
                  req("Name", "视图名称"),
                  sel(
                    "Scope",
                    "可见范围",
                    me.Role === "客服" ? ["私人"] : ["私人", "公共"],
                    true,
                  ),
                ],
                initial: { Scope: "私人" },
                body: "保存当前队列、筛选、渠道及关键词。",
                submit: (v) =>
                  cmd("item", {
                    Data: {
                      Kind: "chatView",
                      Name: v.Name,
                      Enabled: true,
                      Fields: { Scope: v.Scope, q, filter, scope, ch },
                    },
                  }),
              })
            }
          >
            <Plus size={15} />
          </button>
        </small>
        {items("chatView").map((x) => (
          <button
            key={x.ID}
            onClick={() => {
              const f = x.Fields;
              changeView(f.scope);
              Q(f.q);
              F(f.filter);
              C(f.ch);
            }}
          >
            <Star size={15} />
            {x.Name}
          </button>
        ))}
        <button
          onClick={() => {
            changeView("全部");
            F("未回");
          }}
        >
          <MessageSquareText size={16} />
          待回复
        </button>
        <div className="grow" />
        <button
          className="presence"
          onClick={() => cmd("online").catch(() => {})}
        >
          <i className={me.Online ? "online" : ""} />
          {me.Online ? "在线接待" : "当前离线"}
        </button>
      </aside>
      <section className="threads">
        <div className="threadTools">
          <div className="flex">
            <button
              className="mobileShow"
              aria-label="会话队列"
              onClick={() => U(!menu)}
            >
              <ListFilter size={18} />
            </button>
            <h2>{scope}会话</h2>
            <span className="muted">{inbox.data?.Total ?? list.length}</span>
            <span className="grow" />
            {!platform && (
              <button
                title="筛选渠道"
                className={ch ? "link" : ""}
                onClick={() => R(!more)}
              >
                <ListFilter size={17} />
              </button>
            )}
          </div>
          <SearchBox value={q} set={Q} placeholder="搜索客户、备注、手机号" />
          {!platform && (more || ch) && (
            <Select
              value={ch}
              onChange={C}
              options={[
                ["", "全部渠道"],
                ["whatsapp", "WhatsApp 官方渠道"],
                ...channels(s),
              ]}
            />
          )}
          <div className="filters">
            {["全部", "未读", "已读", "未回"].map((x) => (
              <button
                key={x}
                className={filter === x ? "active" : ""}
                onClick={() => F(x)}
              >
                {x}
              </button>
            ))}
          </div>
        </div>
        <div className="scroll">
          {inbox.pager}
          {list.map((x) => {
            const contact = get(s.Contacts, x.Contact)!;
            const last = s.Messages.findLast(
              (m) => m.Chat === x.ID && m.Source !== "系统",
            );
            return (
              <button
                className={"thread " + (x === c ? "chosen" : "")}
                key={x.ID}
                onClick={() => choose(x)}
              >
                <Avatar
                  name={contact.Name}
                  channel={get(s.Channels, contact.Channel)}
                />
                <span className="grow truncate">
                  <span className="flex">
                    <strong className="truncate">{contact.Name}</strong>
                    <span className="grow" />
                    <time>
                      {dayKey(x.Last) === dayKey(Date.now())
                        ? clock(x.Last)
                        : date(x.Last).slice(0, 5)}
                    </time>
                  </span>
                  <span className="flex snippet">
                    <span className="truncate">
                      {last?.Text || "还没有消息"}
                    </span>
                    {x.Unread > 0 && <b>{x.Unread}</b>}
                  </span>
                </span>
              </button>
            );
          })}
          {!list.length && <Empty text="没有符合条件的会话" />}
        </div>
      </section>
      {c && p && channel ? (
        <>
          <section className="conversation">
            <header className="chatHead">
              <button
                className="back"
                aria-label="返回列表"
                onClick={() => L(false)}
              >
                <ArrowLeft size={18} />
              </button>
              <Avatar name={person} channel={channel} size={36} />
              <div className="grow truncate">
                <b>{person}</b>
                <small className="truncate">
                  {channel.Platform} · {channel.Name}
                </small>
              </div>
              {reading.toggle}
              {!c.Closed && (
                <>
                  {!a ? (
                    <button
                      className="primary"
                      onClick={() =>
                        cmd(
                          "transfer",
                          { ID: c.ID, Value: me.ID },
                          "已接入",
                        ).catch(() => {})
                      }
                    >
                      接入
                    </button>
                  ) : (
                    <button
                      className="btn"
                      title="转接"
                      onClick={() =>
                        modal({
                          title: "转接会话",
                          initial: { Value: "" },
                          fields: [
                            sel("Value", "转接给", [
                              ["", "待分配"],
                              ...opts(
                                s.Members.filter(
                                  (m) => m.Enabled && m.Online && m.ID !== a.ID,
                                ),
                              ),
                            ]),
                          ],
                          submit: (v) =>
                            cmd(
                              "transfer",
                              { ID: c.ID, Value: v.Value },
                              "转接成功",
                            ),
                        })
                      }
                    >
                      <ArrowLeftRight />
                      <span>转接</span>
                    </button>
                  )}
                  <button className="btn" title="结束" onClick={finish}>
                    <CircleCheck />
                    <span>结束</span>
                  </button>
                </>
              )}
              <button
                title="客户资料"
                className={profile ? "link" : ""}
                onClick={() => P(!profile)}
              >
                <PanelRight size={18} />
              </button>
            </header>
            <div className="messages scroll">
              {thread.pager}
              {live && (earlier?.more ?? thread.data?.More) && (
                <button
                  className="link"
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    try {
                      const v = await request(
                        "thread?" +
                          new URLSearchParams({ id: c.ID, before: msgs[0].ID }),
                      );
                      extend({
                        id: c.ID,
                        rows: merge(v.State.Messages, msgs),
                        more: !!v.More,
                      });
                    } catch {
                      toast("暂时无法加载历史消息");
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  加载更早消息
                </button>
              )}
              {msgs.map((m, i) => {
                const mine = m.Source !== "客户",
                  author = get(s.Members, m.Author),
                  prev = msgs[i - 1];
                return (
                  <div key={m.ID}>
                    {(!prev || m.At - prev.At > 1800000) && (
                      <div className="stamp">
                        {dayKey(m.At) === dayKey(Date.now())
                          ? "今天 " + clock(m.At)
                          : date(m.At)}
                      </div>
                    )}
                    {m.Source === "系统" ? (
                      <div className="stamp">{m.Text}</div>
                    ) : (
                      <div
                        className={
                          "msg " +
                          (mine ? "mine " : "") +
                          (m.Source === "备注" ? "internal" : "")
                        }
                      >
                        <Avatar
                          size={32}
                          name={mine ? author?.Name || m.Source : person}
                        />
                        <div>
                          <small>
                            {mine ? author?.Name || m.Source : person}{" "}
                            {m.Source === "备注" && " · 内部备注"}{" "}
                            <time>{clock(m.At)}</time>
                          </small>
                          <div className="bubble">{m.Text}</div>
                          {!mine && reading.incoming(m, m.Text)}
                          {mine &&
                            m.Source !== "备注" &&
                            (live ? (
                              <small>
                                {(
                                  {
                                    stored: "访客端可见",
                                    queued: "排队中",
                                    accepted: "平台已接受",
                                    sent: "已发送",
                                    delivered: "已送达",
                                    read: "已读",
                                    failed: "发送失败",
                                    unknown: "结果未知，请核对",
                                  } as Record<string, string>
                                )[
                                  thread.data?.Statuses?.find(
                                    (x: { ID: string }) => x.ID === m.ID,
                                  )?.Status
                                ] || ""}
                              </small>
                            ) : (
                              <CheckCheck size={14} />
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {!msgs.length && <Empty text="发送第一条消息" />}
              <div ref={end} />
            </div>
            {c.Closed ? (
              <div className="bar center">
                会话已结束
                <button
                  className="link"
                  onClick={() => chat(p).catch(() => {})}
                >
                  重新回聊
                </button>
              </div>
            ) : (
              <div className={"composer " + (note ? "writingNote" : "")}>
                <div className="composeTools">
                  <button
                    className={!note ? "link" : ""}
                    onClick={() => N(false)}
                  >
                    回复
                  </button>
                  <button
                    className={note ? "link" : ""}
                    onClick={() => N(true)}
                  >
                    内部备注
                  </button>
                  <span className="divider" />
                  {[Smile, MessageSquareText, Paperclip, Sparkles].map(
                    (Icon, i) => {
                      const x = ["表情", "话术", "素材", "助手"][i];
                      return (
                        <button
                          title={x}
                          key={i}
                          className={picker === x ? "link" : ""}
                          onClick={() => B(picker === x ? "" : x)}
                        >
                          <Icon size={17} />
                        </button>
                      );
                    },
                  )}
                  <span className="grow" />
                  {!note && (
                    <button
                      title="云端翻译回复 · 将当前草稿提交至阿里云"
                      aria-label="云端翻译回复"
                      onClick={() =>
                        modal({
                          title: "翻译回复",
                          body: (
                            <TranslateEditor
                              initial={draft}
                              insert={(value) => {
                                D(value);
                                modal(null);
                                input.current?.focus();
                              }}
                            />
                          ),
                        })
                      }
                    >
                      <Languages size={17} />
                    </button>
                  )}
                  {c.Unread > 0 && (
                    <button
                      className="link"
                      onClick={() => {
                        F("全部");
                        pick(c.ID);
                        cmd("read", { ID: c.ID }, "").catch(() => {});
                      }}
                    >
                      标为已读
                    </button>
                  )}
                </div>
                {picker && (
                  <div className="pop tools">
                    {picker === "表情" ? (
                      <div className="flex">
                        {Array.from("😊👍🎉🙏💚👏🙂").map((x) => (
                          <button key={x} onClick={() => insert(x)}>
                            {x}
                          </button>
                        ))}
                      </div>
                    ) : picker === "助手" ? (
                      <>
                        <b>会话摘要 · 本地规则</b>
                        <p>
                          客户共发送{" "}
                          {msgs.filter((m) => m.Source === "客户").length}{" "}
                          条消息。最近咨询「{lastIn}」
                        </p>
                        {rec && (
                          <button onClick={() => insert(rec.Fields.Text)}>
                            插入推荐话术 · {rec.Name}
                          </button>
                        )}
                      </>
                    ) : pickerItems.length ? (
                      pickerItems.map((x) => (
                        <button
                          key={x.ID}
                          onClick={() => insert(x.Fields.Text)}
                        >
                          <b>{x.Name}</b> {x.Fields.Text}
                        </button>
                      ))
                    ) : (
                      <Empty />
                    )}
                  </div>
                )}
                <textarea
                  ref={input}
                  {...reply.composing}
                  value={draft}
                  onChange={(e) => D(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder={note ? "仅团队成员可见" : "输入消息…"}
                />
                {reply.preview}
                <div className="flex">
                  {reply.toggle || (
                    <small>Enter 发送，Shift + Enter 换行</small>
                  )}
                  <span className="grow" />
                  <button
                    className="primary"
                    disabled={!reply.text}
                    onClick={send}
                  >
                    {note
                      ? "保存备注"
                      : reply.translating
                        ? "发送英文"
                        : "发送"}
                    <SendHorizontal />
                  </button>
                </div>
              </div>
            )}
          </section>
          {profile && (
            <aside className="profile scroll">
              <div className="tabs">
                {["客户资料", "相关记录"].map((x) => (
                  <button
                    className={mode === x ? "active" : ""}
                    onClick={() => M(x)}
                    key={x}
                  >
                    {x}
                  </button>
                ))}
                <button className="backProfile" onClick={() => P(false)}>
                  收起
                </button>
              </div>
              {mode === "客户资料" ? (
                <>
                  <div className="identity">
                    <Avatar size={58} name={person} channel={channel} />
                    <h2>
                      {person}
                      <button title="编辑档案" onClick={() => edit(p)}>
                        <PencilLine size={15} />
                      </button>
                    </h2>
                    <small>{p.One}</small>
                    <Tags text={p.Tags} />
                    <button
                      className="link"
                      onClick={() =>
                        createSale({
                          Kind: "lead",
                          Touch: p.ID,
                          Name: p.Extra?.["公司"] || p.Name,
                          Email: p.Email,
                          Country: p.Country,
                          Phone: p.Phone,
                          Source: channel.Platform,
                          Fields: { 姓名: p.Name },
                        })
                      }
                    >
                      新建线索 <ChevronRight size={14} />
                    </button>
                    {linked.data?.Rows?.map(
                      (x: { ID: string; Name: string; Status: string }) => (
                        <button
                          key={x.ID}
                          className="entry"
                          onClick={() => detail(x.ID)}
                        >
                          {x.Name} · {x.Status}
                        </button>
                      ),
                    )}
                  </div>
                  <h3>
                    <ContactIcon />
                    基本信息
                  </h3>
                  <Info
                    pairs={[
                      ["国家/地区", p.Country],
                      ["城市", p.City],
                      ["语言", p.Language],
                      ["邮箱", p.Email],
                      ["手机", p.Phone],
                      ["备注", p.Note],
                      ...Object.entries(p.Extra || {}),
                    ]}
                  />
                  <h3>
                    <MessagesSquare size={16} />
                    会话信息
                    <span className="grow" />
                    <button className="link" onClick={meta}>
                      编辑
                    </button>
                  </h3>
                  <Info
                    pairs={[
                      ["接待成员", a?.Name || "待分配"],
                      ["协作者", get(s.Members, c.Helper)?.Name],
                      [
                        "状态",
                        <Pill tone={c.Pending ? "orange" : "green"}>
                          {c.Closed
                            ? "已结束"
                            : c.Pending
                              ? "待回复"
                              : "已回复"}
                        </Pill>,
                      ],
                      ["会话标签", c.Tags],
                      ["会话备注", c.Note],
                    ]}
                  />
                  {!live && (
                    <button className="btn wide" onClick={() => receive(p)}>
                      <MonitorSmartphone />
                      模拟进线
                    </button>
                  )}
                </>
              ) : (
                <>
                  <h3>关联档案</h3>
                  {linked.data?.Rows?.map(
                    (x: { ID: string; Name: string; Status: string }) => (
                      <button
                        key={x.ID}
                        className="entry"
                        onClick={() => detail(x.ID)}
                      >
                        {x.Name} · {x.Status}
                      </button>
                    ),
                  )}
                  <h3>历史会话</h3>
                  {s.Chats.filter((x) => x.Contact === p.ID).map((x) => (
                    <button
                      className="entry"
                      key={x.ID}
                      onClick={() =>
                        go("聊天", x.Closed ? "已结束" : "全部", x.ID)
                      }
                    >
                      {date(x.At)} · {x.Closed ? "已结束" : "进行中"}
                    </button>
                  ))}
                  <h3>关联联系人</h3>
                  {s.Contacts.filter((x) => x.One === p.One).map((x) => (
                    <p key={x.ID}>
                      {x.Name} · {get(s.Channels, x.Channel)?.Platform}
                    </p>
                  ))}
                </>
              )}
            </aside>
          )}
        </>
      ) : (
        <Empty text="选择一条会话开始接待" />
      )}
    </div>
  );
}
function ContactIcon() {
  return <UserRound size={16} />;
}
