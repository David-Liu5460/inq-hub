import { useAutoReply } from "./autoReply";
import { useReading } from "./incoming";
import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Inbox,
  Languages,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Send,
  UserRound,
  Unplug,
} from "lucide-react";
import { crm } from "./crm";
import { Brand, useDesk, type Values } from "./ui";
import { request } from "./live";
import { InboxPage } from "./inbox";
import { TranslateEditor } from "./whatsapp";
import "./communication.css";

import { channels as tabs } from "./routes";
export function Communication() {
  const { params, jump } = crm();
  const { me, modal } = useDesk();
  const tab = params.tab;
  return (
    <section className="comms">
      <div className="com-tabs" aria-label="沟通渠道">
        {tabs.map(([key, title, icon]) => (
          <button
            key={key}
            aria-pressed={key === tab}
            onClick={() => {
              jump("沟通", { tab: key });
            }}
          >
            {icon ? <Brand name={icon} size={23} /> : <Inbox size={19} />}
            {title}
          </button>
        ))}
        <button
          onClick={() =>
            modal({
              title: "添加沟通渠道",
              body: (
                <div className="com-add">
                  <button
                    type="button"
                    onClick={() => {
                      modal(null);
                      jump("沟通", { tab: "wa", adding: true });
                    }}
                  >
                    <Brand name="WhatsApp" size={28} />
                    <span>
                      WhatsApp 扫码绑定
                      <small>关联你获授权的工作账号，仅当前成员可见</small>
                    </span>
                  </button>
                  {me.Role === "管理员" ? (
                    <button
                      type="button"
                      onClick={() => {
                        modal(null);
                        jump("渠道连接");
                      }}
                    >
                      <Inbox size={26} />
                      <span>
                        配置团队渠道
                        <small>
                          网站、WhatsApp 企业、Facebook、Instagram 等
                        </small>
                      </span>
                    </button>
                  ) : (
                    <p>团队渠道由管理员配置。</p>
                  )}
                </div>
              ),
            })
          }
        >
          <Plus size={16} />
          添加渠道
        </button>
      </div>
      <div className="com-body">
        {tab === "wa" ? (
          <LinkedInbox adding={!!params.adding} />
        ) : (
          <InboxPage key={tab} platform={tab} />
        )}
      </div>
    </section>
  );
}

type Account = {
  ID: string;
  Number: string;
  Phase: string;
  SyncError: boolean;
};
type Chat = {
  Chat: string;
  Name: string;
  Last: number;
  Preview: string;
  Unread: number;
};
type Msg = {
  ID: string;
  Seq: number;
  At: number;
  Sender: string;
  Body: string;
  Mine: boolean;
};
type View = {
  Enabled: boolean;
  Accounts?: Account[];
  Current?: Account;
  QR?: string;
  TTL: number;
  Chats?: Chat[];
  Messages?: Msg[];
};
const phase: Record<string, string> = {
  connecting: "正在连接",
  scan: "等待扫码",
  sync: "正在同步",
  online: "已连接",
  failed: "连接失败",
  offline: "连接中断",
  revoked: "已退出",
  expired: "二维码过期",
};
const nameOf = (chat: Chat) => chat.Name || chat.Chat.split("@")[0];
const date = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function LinkedInbox({ adding }: { adding: boolean }) {
  const { params } = crm(),
    { toast } = useDesk();
  const [account, pick] = useState(""),
    [view, show] = useState<View>(),
    [error, fail] = useState(""),
    [search, query] = useState<string>((params.phone || "").replace(/\D/g, "")),
    [unread, filter] = useState(false),
    [chat, choose] = useState<Chat>(),
    [busy, lock] = useState(false),
    [rev, refresh] = useState(0),
    [limit, more] = useState(100);
  const first = useRef(!adding);
  const current = view?.Current?.ID === account ? view.Current : undefined;
  function switchTo(id: string) {
    first.current = false;
    pick(id);
    choose(undefined);
    filter(false);
    query("");
    more(100);
    show(
      (old) => old && { Enabled: old.Enabled, Accounts: old.Accounts, TTL: 0 },
    );
    refresh((x) => x + 1);
  }
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: number, expiry: number;
    async function load() {
      try {
        const started = performance.now();
        const data = (await request(
          "wa/state",
          {
            Account: account,
            Chat: chat?.Chat || "",
            Search: search,
            Unread: unread,
            Limit: limit,
          },
          ctrl.signal,
        )) as unknown as View;
        if (ctrl.signal.aborted) return;
        fail("");
        show(data);
        clearTimeout(expiry);
        if (data.QR)
          expiry = window.setTimeout(
            () => show((v) => v && { ...v, QR: "" }),
            Math.max(0, data.TTL - (performance.now() - started)),
          );
        if (first.current && data.Accounts?.length) {
          first.current = false;
          pick(
            data.Accounts.find((x) => x.Phase === "online")?.ID ||
              data.Accounts[0].ID,
          );
          return;
        }
        first.current = false;
        if (!data.Enabled) return;
        timer = window.setTimeout(load, data.Current?.Number ? 2500 : 1500);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        if (account && (e as Values).status === 403) {
          switchTo("");
          return;
        }
        show(undefined);
        fail((e as Error).message);
        if ((e as Values).status !== 401) timer = window.setTimeout(load, 5000);
      }
    }
    timer = window.setTimeout(load, search ? 220 : 0);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [account, chat?.Chat, search, unread, rev, limit]);
  const messages = view?.Messages || [];
  const last = messages.reduce((n, m) => Math.max(n, m.Seq), 0);
  useEffect(() => {
    if (!chat || !last) return;
    const ctrl = new AbortController();
    const read = () => {
      if (!document.hidden)
        request(
          "wa/read",
          { Account: account, Chat: chat.Chat, Seq: last },
          ctrl.signal,
        ).catch(() => {});
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      ctrl.abort();
      document.removeEventListener("visibilitychange", read);
    };
  }, [chat?.Chat, last, account]);
  async function action(op: string) {
    if (busy) return;
    if (
      op === "remove" &&
      !confirm(
        "退出关联设备并永久删除此账号在询单云的本地聊天记录？手机原有消息会保留。",
      )
    )
      return;
    lock(true);
    try {
      const result = await request("wa/" + op, {
        Account: account,
        Consent: true,
      });
      if (op === "pair") switchTo(result.Account);
      else if (op === "remove") switchTo("");
      else refresh((x) => x + 1);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const ready = !!current?.Number;
  return (
    <div className="wa-inbox">
      <div className="wa-rail">
        <button
          disabled={busy}
          onClick={() => switchTo("")}
          aria-label="添加 WhatsApp 账号"
        >
          <Plus size={23} />
        </button>
        {view?.Accounts?.map((a) => (
          <button
            key={a.ID}
            disabled={busy}
            title={a.Number ? "+" + a.Number : phase[a.Phase]}
            aria-pressed={account === a.ID}
            onClick={() => switchTo(a.ID)}
          >
            <span className={a.Phase === "online" ? "online" : ""}>
              <UserRound size={20} />
            </span>
            {a.Number ? a.Number.slice(-4) : "待绑定"}
          </button>
        ))}
      </div>
      <div className="wa-list">
        <div className="wa-summary">
          <b>{ready ? "+" + current.Number : "当前账号未登录 WhatsApp"}</b>
          {current && (
            <div>
              {phase[current.Phase]}{" "}
              <button disabled={busy} onClick={() => action("remove")}>
                <Unplug size={13} />
                移除
              </button>
            </div>
          )}
          {current?.SyncError && (
            <strong role="alert">部分消息未保存，请检查磁盘</strong>
          )}
          {ready && ["offline", "failed"].includes(current.Phase) && (
            <button
              className="link"
              disabled={busy}
              onClick={() => action("retry")}
            >
              重新连接
            </button>
          )}
        </div>
        <label>
          <Search size={16} />
          <input
            disabled={!ready}
            placeholder="搜索联系人、号码或消息"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
        </label>
        <div className="wa-filter">
          {["所有", "未读"].map((x, i) => (
            <button
              key={x}
              onClick={() => filter(!!i)}
              aria-pressed={!!i === unread}
            >
              {x}
            </button>
          ))}
        </div>
        <div className="wa-rows">
          {view?.Chats?.length ? (
            view.Chats.map((c) => (
              <button
                key={c.Chat}
                aria-pressed={chat?.Chat === c.Chat}
                onClick={() => {
                  if (c.Chat !== chat?.Chat) {
                    show((v) => v && { ...v, Messages: [] });
                    choose(c);
                  }
                }}
              >
                <span>{nameOf(c).slice(0, 1)}</span>
                <div>
                  <b>{nameOf(c)}</b>
                  <small>{c.Preview}</small>
                </div>
                <div>
                  <small>{date(c.Last)}</small>
                  {!!c.Unread && <em>{c.Unread}</em>}
                </div>
              </button>
            ))
          ) : (
            <div className="wa-empty">
              <MessageCircle size={28} />
              {ready ? "暂无匹配会话" : "绑定后显示会话"}
            </div>
          )}
          {(view?.Chats?.length || 0) >= limit && limit < 500 && (
            <button className="link" onClick={() => more(limit + 100)}>
              加载更多
            </button>
          )}
        </div>
      </div>
      {error ? (
        <div className="wa-empty" role="alert">
          {error}
        </div>
      ) : ready ? (
        chat ? (
          <Thread
            key={account + chat.Chat}
            chat={chat}
            account={current}
            messages={messages}
            refresh={() => refresh((x) => x + 1)}
            older={
              messages.length >= limit && limit < 500
                ? () => more(limit + 100)
                : undefined
            }
          />
        ) : (
          <div className="wa-empty">
            <Brand name="WhatsApp" size={50} />
            {current.Phase === "revoked"
              ? "关联已解除，可查看本地历史或移除账号"
              : view?.Chats?.length
                ? "选择左侧会话开始聊天"
                : "等待 WhatsApp 同步或接收新消息"}
          </div>
        )
      ) : (
        <div className="wa-pair-area">
          <div className="wa-pair">
            <div>
              <h2>
                <Brand name="WhatsApp" size={29} />
                扫码登录 WhatsApp
              </h2>
              <ol>
                <li>打开手机上的 WhatsApp。</li>
                <li>在「设置」或「菜单」中选择「已关联的设备」。</li>
                <li>点「关联设备」，扫描这里的二维码。</li>
              </ol>
              <p>
                本功能使用非官方客户端。仅连接获授权的工作账号。扫码后服务器会成为关联设备并保存同步记录。同一
                CRM 账号可查看和回复，请勿使用共享账号。
              </p>
            </div>
            <div className="wa-code">
              {view?.QR ? (
                <>
                  <QRCodeSVG
                    value={view.QR}
                    size={220}
                    marginSize={4}
                    title="WhatsApp 关联设备二维码"
                  />
                  <small>等待扫码 · 二维码自动更新</small>
                </>
              ) : (
                <>
                  <QrCode size={36} />
                  {!view ? (
                    "正在检查连接…"
                  ) : !view.Enabled ? (
                    "当前成员未开通扫码绑定，请联系管理员"
                  ) : account && !current ? (
                    "正在读取账号…"
                  ) : !current ? (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => action("pair")}
                    >
                      同意并生成二维码
                    </button>
                  ) : current.Phase === "revoked" ? (
                    "已退出，请移除此条记录后重新添加"
                  ) : current.Phase === "scan" ? (
                    "请在发起绑定的窗口扫码或等待更新"
                  ) : (
                    <>
                      {phase[current.Phase]}
                      {["failed", "expired", "offline"].includes(
                        current.Phase,
                      ) && (
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => action("retry")}
                        >
                          重新获取二维码
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Thread({
  chat,
  account,
  messages,
  refresh,
  older,
}: {
  chat: Chat;
  account: Account;
  messages: Msg[];
  refresh: () => void;
  older?: () => void;
}) {
  const { modal, toast } = useDesk(),
    { edit } = crm();
  const [draft, write] = useState(""),
    [sending, lock] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages[0]?.ID]);
  const reading = useReading(
    chat.Chat,
    messages,
    !!messages.length,
    true,
    chat.Unread,
  );
  const reply = useAutoReply(draft, true, sending);
  const phone = chat.Chat.endsWith("@s.whatsapp.net")
    ? "+" + chat.Chat.split("@")[0]
    : "";
  async function send() {
    if (!reply.text || sending || account.Phase !== "online") return;
    lock(true);
    try {
      await request("wa/send", {
        Account: account.ID,
        Chat: chat.Chat,
        Text: reply.text,
      });
      write("");
      refresh();
    } catch (e) {
      toast((e as Error).message || "发送结果未知，请核实手机记录");
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="wa-thread">
        <header>
          <div className="wa-peer">
            <b>{nameOf(chat)}</b>
            <small>
              {phase[account.Phase]} · 由 +{account.Number} 回复
            </small>
          </div>
          {reading.toggle}
        </header>
        <div className="wa-log">
          {older && (
            <button className="link" onClick={older}>
              查看更早消息
            </button>
          )}
          {messages
            .slice()
            .reverse()
            .map((m) => (
              <div key={m.ID} className={m.Mine ? "mine" : ""}>
                <small>
                  {m.Mine ? "我" : m.Sender} · {date(m.At)}
                </small>
                <div dir="auto">{m.Body}</div>
                {!m.Mine && reading.incoming(m, m.Body)}
              </div>
            ))}
          <div ref={end} />
        </div>
        <footer>
          <textarea
            aria-label="WhatsApp 回复"
            disabled={sending}
            {...reply.composing}
            placeholder="输入回复，发送前请核对下方内容…"
            maxLength={4000}
            value={draft}
            onChange={(e) => write(e.target.value)}
          />
          {reply.preview}
          <div className="wa-send-actions">
            {reply.toggle}
            <button
              className="btn"
              disabled={sending}
              onClick={() =>
                modal({
                  title: "翻译回复",
                  body: (
                    <TranslateEditor
                      initial={draft}
                      insert={(text) => {
                        write(text);
                        modal(null);
                      }}
                    />
                  ),
                })
              }
            >
              <Languages size={16} />
              云端翻译
            </button>
            <button
              className="primary"
              disabled={sending || !reply.text || account.Phase !== "online"}
              onClick={send}
            >
              <Send size={15} />
              {sending ? "发送中…" : reply.translating ? "发送英文" : "发送"}
            </button>
          </div>
        </footer>
      </div>
      <div className="wa-info">
        <h3>会话资料</h3>
        <small>
          {chat.Chat.endsWith("@g.us") ? "WhatsApp 群组" : "WhatsApp 联系人"}
        </small>
        <p>{nameOf(chat)}</p>
        {phone && (
          <>
            <p>{phone}</p>
            <button
              className="btn"
              onClick={() =>
                edit({
                  Kind: "lead",
                  Name: nameOf(chat),
                  Phone: phone,
                  Fields: { WhatsApp: phone },
                  Source: "WhatsApp",
                })
              }
            >
              新建线索
            </button>
          </>
        )}
      </div>
    </>
  );
}
