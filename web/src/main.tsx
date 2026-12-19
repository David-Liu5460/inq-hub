import { live, liveAPI, watch } from "./live";
import { Widget } from "./widget";
import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  MessagesSquare,
  Users,
  Megaphone,
  Workflow,
  ChartNoAxesCombined,
  Plug,
  ContactRound,
  Settings,
  Bell,
  LogOut,
  HelpCircle,
  ChevronDown,
  PanelLeft,
  ArrowRight,
  Layers3,
} from "lucide-react";
import {
  Ctx,
  Avatar,
  Modal,
  get,
  Empty,
  words,
  type Values,
  type Dialog,
} from "./ui";
import type { Snapshot } from "./types";
import { InboxPage } from "./inbox";
import { Customers } from "./customers";
import { Catalog } from "./catalog";
import { Marketing, Workflows } from "./automation";
import { Team, Connections, Preferences, Reports } from "./admin";
import "./style.css";
const pages = [
  "聊天",
  "客户",
  "营销",
  "工作流",
  "报告",
  "连接",
  "团队",
  "设置",
];
const icons = [
  MessagesSquare,
  Users,
  Megaphone,
  Workflow,
  ChartNoAxesCombined,
  Plug,
  ContactRound,
  Settings,
];
const menus: Record<string, string[]> = {
  聊天: ["全部", "我的", "AI 成员", "待分配", "团队", "我协作的", "已结束"],
  客户: [
    "客户列表",
    "会话列表",
    "搜索聊天内容",
    "群组管理",
    "订单列表",
    "邀评列表",
    "商品列表",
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
  连接: ["社媒", "已添加渠道", "应用"],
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
const titles: Record<string, string> = {
  会话列表: "会话管理",
  订单列表: "表单管理",
  访客标签: "标签管理",
  话术库: "内容管理",
  "Facebook 广告": "广告分析",
  会话设置: "聊天与接待",
  OpenAPI: "开发者",
  项目信息: "项目设置",
  登录日志: "监控日志",
};
const api = async (path: string, data?: Values) => {
  if (live) return liveAPI(path, data);
  const r = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const v = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(v.error || "请求失败"), { status: r.status });
  return v;
};
const Logo = () => (
  <span className="logo">
    <Layers3 size={24} strokeWidth={2.3} />
  </span>
);
function Login({ done }: { done: (v: Snapshot) => void }) {
  const [Email, set] = useState(live ? "" : "admin@demo.local"),
    [Password, pw] = useState(live ? "" : "LumaDemo8"),
    [err, error] = useState(""),
    [busy, wait] = useState(false);
  return (
    <div className="login">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          try {
            done(await api("login", { Email, Password }));
          } catch (e) {
            error((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <div className="flex">
          <Logo />
          <b>澄信 · 客户工作台</b>
        </div>
        <h1>登录工作台</h1>
        <p>
          {live
            ? "内测工作区 · 请使用分配的账号登录"
            : "本地演示环境，所有消息仅在本机流转。"}
        </p>
        {!live && (
          <div className="tabs">
            {["管理员", "运营", "客服"].map((r, i) => (
              <button
                key={r}
                type="button"
                className={
                  Email.startsWith(["admin", "ops", "agent"][i]) ? "active" : ""
                }
                onClick={() => {
                  set(["admin", "ops", "agent"][i] + "@demo.local");
                  pw("LumaDemo8");
                }}
              >
                {r}
              </button>
            ))}
          </div>
        )}
        <label>
          邮箱
          <input
            type="email"
            autoComplete="username"
            value={Email}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <label>
          密码
          <input
            type="password"
            autoComplete="current-password"
            value={Password}
            onChange={(e) => pw(e.target.value)}
          />
        </label>
        <div className="error">{err}</div>
        <button className="primary" disabled={busy}>
          进入工作台 <ArrowRight size={17} />
        </button>
      </form>
    </div>
  );
}
function Split() {
  const id = new URLSearchParams(location.search).get("split"),
    [msg, set] = useState(""),
    [region, r] = useState("");
  return (
    <div className="login">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            set(
              "已分流到 " +
                (
                  await api(
                    "split?id=" +
                      encodeURIComponent(id || "") +
                      "&region=" +
                      encodeURIComponent(region),
                    {},
                  )
                ).Target,
            );
          } catch (e) {
            set((e as Error).message);
          }
        }}
      >
        <Logo />
        <h1>联系客户服务</h1>
        <p>
          {live ? "请选择地区进入咨询渠道" : "本地分流演示，不会打开外部应用。"}
        </p>
        <input
          placeholder="国家或地区"
          value={region}
          onChange={(e) => r(e.target.value)}
        />
        <button className="primary">选择接待渠道</button>
        <b>{msg}</b>
      </form>
    </div>
  );
}
function App() {
  const [data, update] = useState<Snapshot | null>(),
    [message, notify] = useState(""),
    [d, modal] = useState<Dialog | null>(null),
    [page, setPage] = useState("聊天"),
    [sub, setSub] = useState("全部"),
    [focus, setFocus] = useState(""),
    [hide, collapse] = useState(false),
    [popup, open] = useState(false);
  const ref = useRef(data),
    timer = useRef(0),
    locked = useRef(false);
  function toast(x: string) {
    notify(x);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => notify(""), 3200);
  }
  function accept(v: Snapshot | null) {
    if (v && ref.current) {
      const before = ref.current,
        after = v.State;
      if (
        before.Me !== v.Me ||
        get(before.State.Members, before.Me)?.Role !==
          get(after.Members, v.Me)?.Role ||
        (before.State.Settings.DisabledOps !== after.Settings.DisabledOps &&
          get(after.Members, v.Me)?.Role === "运营")
      ) {
        go("聊天");
        modal(null);
      }
    }
    ref.current = v;
    update(v);
    if (!v) {
      modal(null);
      go("聊天");
    }
  }
  async function sync() {
    const prev = ref.current;
    try {
      const v: Snapshot = await api("state");
      if (ref.current !== prev) return;
      if (!prev || prev.Me !== v.Me || prev.State.Version !== v.State.Version) {
        if (
          prev &&
          v.State.Settings.Notify &&
          (live
            ? (v.Unread ?? 0) > (prev.Unread ?? 0)
            : v.State.Messages.length > prev.State.Messages.length &&
              v.State.Messages.at(-1)?.Source === "客户")
        )
          toast("收到新的客户消息");
        accept(v);
      }
    } catch (e: any) {
      if (e.status === 401) accept(null);
      else toast("无法连接服务，正在重试");
    }
  }
  useEffect(() => {
    sync();
    const i = setInterval(
      () => {
        if (ref.current !== null && !locked.current) sync();
      },
      live ? 30000 : 5000,
    );
    return () => clearInterval(i);
  }, []);
  useEffect(() => {
    if (live && data?.Me)
      return watch(() => {
        if (!locked.current) sync();
      });
  }, [data?.Me]);
  function go(p: string, x?: string, id = "") {
    setPage(p);
    setSub(x || menus[p][0]);
    setFocus(id);
    open(false);
    collapse(false);
  }
  async function cmd(
    op: string,
    p: Values = {},
    msg = "已保存",
  ): Promise<Snapshot> {
    if (locked.current) {
      toast("正在处理上一项操作");
      throw new Error("正在处理上一项操作");
    }
    locked.current = true;
    try {
      const v = await api("command", {
        Version: data?.State.Version,
        Op: op,
        ...p,
      });
      if (!live || !ref.current || v.State.Version >= ref.current.State.Version)
        accept(v);
      if (msg) toast(msg);
      return v;
    } catch (e: any) {
      if (e.status === 409) {
        await sync();
        modal(null);
        e.message = "数据已变化，请重新打开并核对后提交";
      }
      if (e.status === 401) accept(null);
      toast(e.message);
      throw e;
    } finally {
      locked.current = false;
    }
  }
  if (data === undefined) return <Empty text={message || "正在加载工作台…"} />;
  if (!data) return <Login done={accept} />;
  const { State: s, Me } = data,
    me = get(s.Members, Me)!;
  const un = data.Unread ?? s.Chats.reduce((n, c) => n + c.Unread, 0);
  const subs = menus[page]
    .filter((x) => !live || !["应用", "Webhook", "OpenAPI"].includes(x))
    .filter(
      (x) =>
        me.Role === "管理员" ||
        !["登录日志", "在线日志", "操作日志", "Webhook", "社媒标签"].includes(
          x,
        ),
    );
  function content() {
    switch (page) {
      case "聊天":
        return <InboxPage />;
      case "客户":
        return ["客户列表", "会话列表", "搜索聊天内容"].includes(sub) ? (
          <Customers />
        ) : (
          <Catalog />
        );
      case "营销":
        return ["分流链接", "消息模板"].includes(sub) ? (
          <Catalog />
        ) : (
          <Marketing />
        );
      case "工作流":
        return <Workflows />;
      case "团队":
        return <Team />;
      case "报告":
        return <Reports />;
      case "连接":
        return <Connections />;
      default:
        return sub === "社媒标签" ? <Catalog /> : <Preferences />;
    }
  }
  return (
    <Ctx.Provider value={{ s, me, cmd, modal, toast, go, page, sub, focus }}>
      <div
        className={
          "shell " +
          (hide ? "collapsed" : "") +
          " " +
          (page === "聊天" ? "chatPage" : "")
        }
      >
        <nav>
          <Logo />
          {pages.map((n, i) => {
            const Icon = icons[i];
            if (
              (me.Role === "客服" && i > 1) ||
              (me.Role === "运营" &&
                (i > 4 || words(s.Settings.DisabledOps).includes(n)))
            )
              return null;
            return (
              <button
                key={n}
                onClick={() => go(n)}
                className={page === n ? "active" : ""}
              >
                <Icon size={21} />
                {n}
                {!i && un > 0 && <i />}
              </button>
            );
          })}
          <div className="grow" />
          <button
            aria-label="使用帮助"
            onClick={() =>
              modal({
                title: "工作台帮助",
                body: live ? (
                  <p>
                    在「连接」的「已添加渠道」打开网站咨询。访客发送后，可在聊天中回复并查看投递状态。外部账号需在服务端配置并完成平台回调验证。
                  </p>
                ) : (
                  <>
                    <p>
                      从客户列表添加联系人，点击「模拟进线」，可检验分配和工作流。聊天中可转接、写备注、发话术和结束会话。
                    </p>
                    <p>
                      营销、渠道、AI 和 Webhook 仅模拟，不向外部发送。文档在
                      docs 目录。
                    </p>
                  </>
                ),
              })
            }
          >
            <HelpCircle size={20} />
          </button>
        </nav>
        <header className="top">
          <button aria-label="折叠侧栏" onClick={() => collapse(!hide)}>
            <PanelLeft size={18} />
          </button>
          <b>{s.Settings.Project}</b>
          <span className="divider" />
          <span>{page}</span>
          <div className="grow" />
          <span className="local">{live ? "内测版" : "本地演示"}</span>
          <button
            aria-label="消息通知"
            onClick={() =>
              modal({
                title: "未读消息",
                body: s.Chats.some((c) => c.Unread) ? (
                  s.Chats.filter((c) => c.Unread).map((c) => (
                    <button
                      className="entry"
                      key={c.ID}
                      onClick={() => {
                        go("聊天", "全部", c.ID);
                        modal(null);
                      }}
                    >
                      {get(s.Contacts, c.Contact)?.Name} · {c.Unread} 条未读
                    </button>
                  ))
                ) : (
                  <Empty />
                ),
              })
            }
          >
            <Bell size={19} />
            {!!un && <i />}
          </button>
          <button className="account" onClick={() => open(!popup)}>
            <Avatar name={me.Name} size={30} />
            <span>{me.Name}</span>
            <ChevronDown size={15} />
          </button>
          {popup && (
            <div className="pop">
              <b>
                {me.Name} · {me.Role}
              </b>
              <small>{me.Email}</small>
              <button
                onClick={() => {
                  cmd("online").catch(() => {});
                  open(false);
                }}
              >
                {me.Online ? "切换为离线" : "切换为在线"}
              </button>
              <button
                onClick={async () => {
                  await api("logout", {});
                  accept(null);
                }}
              >
                <LogOut size={15} />
                退出登录
              </button>
            </div>
          )}
        </header>
        {page !== "聊天" && (
          <aside className="side">
            <h2>{page}</h2>
            {subs.map((n) => (
              <div key={n}>
                {titles[n] && <small>{titles[n]}</small>}
                <button
                  className={sub === n ? "selected" : ""}
                  onClick={() => go(page, n)}
                >
                  {n}
                </button>
              </div>
            ))}
          </aside>
        )}
        <main key={page + sub + focus}>{content()}</main>
      </div>
      {d && <Modal d={d} close={() => modal(null)} />}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </Ctx.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  location.search.includes("widget=") ? (
    <Widget />
  ) : location.search.includes("split=") ? (
    <Split />
  ) : (
    <App />
  ),
);
