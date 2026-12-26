import { useEffect, useState, useRef, type ReactNode } from "react";
import {
  LayoutDashboard,
  Mail,
  MessagesSquare,
  Bot,
  Lightbulb,
  Users,
  BriefcaseBusiness,
  Package,
  FileText,
  ClipboardList,
  Network,
  Megaphone,
  MousePointerClick,
  Sparkles,
  Target,
  ChartColumnBig,
  Settings,
  ChevronDown,
  ChevronRight,
  Cloud,
  Menu,
  Search,
  Plus,
  Bell,
  LogOut,
  X,
  HelpCircle,
  Maximize,
  PanelLeftOpen,
} from "lucide-react";
import { useDesk, Avatar, words, type Values } from "./ui";
import { request } from "./live";
import {
  Sales,
  models,
  names,
  type Jump,
  type Row,
  useQuery,
  crm,
} from "./crm";
import { List, Editor, Detail, FollowLog } from "./records";
import { Dashboard, Analysis } from "./dashboard";
import { Tools } from "./tools";
import { readRoute } from "./routes";
const modules: [string, typeof Mail, string?][] = [
  ["工作台", LayoutDashboard],
  ["邮件", Mail],
  ["沟通", MessagesSquare],
  ["数字员工", Bot, "业务规则配置 AI获客中心 潜客列表 智能开发工作台"],
  ["线索", Lightbulb, "线索 公海线索"],
  ["客户", Users, "客户 公海客户 联系人"],
  ["商机", BriefcaseBusiness],
  ["产品", Package, "SPU SKU 价格表 目录 规格 单位"],
  ["报价", FileText],
  ["订单", ClipboardList],
  ["协同", Network, "审批 任务 资料库 智能物料 话术"],
  ["营销", Megaphone, "拓客 触达 Facebook TikTok 网站"],
  ["广告", MousePointerClick, "价值上传 受众上传记录"],
  ["AI应用中心", Sparkles, "AI应用中心 知识库 使用记录 账单余额"],
  ["目标", Target, "目标模型 目标完成情况 目标看板"],
  ["数据分析", ChartColumnBig, "报表 网站分析"],
  [
    "管理",
    Settings,
    "跟进记录管理 WhatsApp管理 触点联系人管理 AI建档日志 渠道连接 团队管理 系统设置",
  ],
];
const label = (n: string) =>
  n
    .replace("WhatsApp管理", "WhatsApp 管理")
    .replace("AI建档日志", "AI 建档日志");
function Global({ close }: { close: () => void }) {
  const [q, set] = useState("");
  const { detail, jump } = crm();
  const sales = useQuery(
    q ? "sales/records" : "",
    { pool: "all", q, limit: 8 },
    200,
  );
  const people = useQuery(q ? "contacts" : "", { q, limit: 6 }, 200);
  return (
    <div className="lookup">
      <Search size={17} />
      <input
        type="search"
        placeholder="搜索CRM数据、触点数据"
        value={q}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") set("");
        }}
      />
      {q && (
        <>
          <button onClick={() => set("")}>
            <X size={16} />
          </button>
          <div className="pop">
            <small>CRM 数据</small>
            {sales.data?.Rows?.map((r: Row) => (
              <button
                key={r.ID}
                onClick={() => {
                  detail(r.ID);
                  set("");
                  close();
                }}
              >
                {models[r.Kind][0]} · {r.Name}
              </button>
            ))}
            {!sales.data?.Total && <p>{sales.error || "暂无匹配"}</p>}
            <small>触点联系人</small>
            {people.data?.State.Contacts.map((p: Values) => (
              <button
                key={p.ID}
                onClick={() => {
                  jump("触点联系人管理", { focus: p.Name });
                  set("");
                }}
              >
                {p.Name} · {p.Email || p.Phone || p.Country}
              </button>
            ))}
            {!people.data?.Total && <p>暂无匹配</p>}
          </div>
        </>
      )}
    </div>
  );
}
type Props = {
  active: string;
  hash: string;
  params: Values;
  jump: Jump;
  unread: number;
  legacy: () => ReactNode;
  sync: () => Promise<void>;
  logout: () => Promise<void>;
};
export function Workspace({
  active,
  hash,
  params,
  jump: select,
  unread,
  legacy,
  sync,
  logout,
}: Props) {
  const { s, me, toast, modal, cmd } = useDesk();
  const [expanded, toggle] = useState<string[]>([]),
    [slim, fold] = useState(false),
    [pop, show] = useState(""),
    [tabs, setTabs] = useState(["工作台"]),
    [editor, edit] = useState<Values>(),
    [view, detail] = useState(""),
    [version, inc] = useState(0),
    [states, schema] = useState<Record<string, string[]>>({});
  const tabRoutes = useRef(new Map<string, string>());
  const locked = useRef(false),
    root = useRef<HTMLDivElement>(null);
  const refresh = () => {
    inc((n) => n + 1);
    void sync();
  };
  const jump: Jump = (name, args = {}) => {
    show("");
    detail("");
    edit(undefined);
    select(name, args);
  };
  function openTab(name: string) {
    const last = tabRoutes.current.get(name);
    jump(name, last ? readRoute(last).params : {});
  }
  useEffect(() => {
    tabRoutes.current.set(active, hash);
    show("");
    detail("");
    edit(undefined);
    const parent = modules.find(([, , group]) =>
      group?.split(" ").includes(active),
    )?.[0];
    if (parent) toggle((v) => (v.includes(parent) ? v : [...v, parent]));
    setTabs((v) => (v.includes(active) ? v : [...v, active]));
    root.current?.scrollTo(0, 0);
  }, [active, hash]);
  useEffect(() => {
    request("sales/records?limit=1")
      .then((v) => schema(v.States))
      .catch((e) => toast(e.message));
  }, []);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        !document.querySelector(".shade") &&
        !locked.current
      ) {
        if (editor) edit(undefined);
        else if (view) detail("");
        else show("");
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [editor, view]);
  useEffect(() => {
    document
      .querySelector(".strip .current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs]);
  const can = (name: string) => {
    if (
      [
        "团队管理",
        "渠道连接",
        "系统设置",
        "WhatsApp管理",
        "AI建档日志",
        "数字成员",
      ].includes(name)
    )
      return me.Role === "管理员";
    const group: Record<string, string> = {
      触达: "营销",
      业务规则配置: "工作流",
      使用记录: "工作流",
      网站分析: "报告",
    };
    return (
      !group[name] ||
      me.Role === "管理员" ||
      (me.Role === "运营" &&
        !words(s.Settings.DisabledOps).includes(group[name]))
    );
  };
  async function write(Op: string, Row: Values, extra: Values = {}) {
    if (locked.current) throw Error("正在保存");
    locked.current = true;
    const nonce = crypto.randomUUID();
    try {
      const send = () =>
        request("sales/records", { Op, Row, ...extra }, undefined, nonce);
      const v = await send().catch((e) => {
        if (e instanceof TypeError) return send();
        throw e;
      });
      refresh();
      toast("已保存");
      return v.ID as string;
    } catch (e: any) {
      if (e.status === 409) refresh();
      throw e;
    } finally {
      locked.current = false;
    }
  }
  const member = (id: string) =>
    s.Members.find((m) => m.ID === id)?.Name || "待分配";
  function render() {
    if (!can(active)) return <p>当前角色没有此模块的权限</p>;
    if (active === "工作台") return <Dashboard />;
    if (active === "跟进记录管理") return <FollowLog initial={params} />;
    if (["报表", "目标完成情况", "目标看板"].includes(active))
      return <Analysis name={active} />;
    if (
      [
        "AI建档日志",
        "AI获客中心",
        "智能开发工作台",
        "AI应用中心",
        "账单余额",
        "拓客",
      ].includes(active)
    )
      return <Tools name={active} />;
    const kind =
      names[active.replace(/^公海/, "")] ||
      (["Facebook", "TikTok"].includes(active) ? "campaign" : "");
    if (kind)
      return (
        <List
          kind={kind}
          pool={active.startsWith("公海")}
          initial={{
            ...params,
            ...(kind === "campaign" ? { channel: active } : {}),
          }}
        />
      );
    return legacy();
  }
  const buttons = (key: string, items: string[], action: (n: string) => void) =>
    pop === key && (
      <div className="pop">
        {items.map((n) => (
          <button
            key={n}
            onClick={() => {
              show("");
              action(n);
            }}
          >
            {n}
          </button>
        ))}
      </div>
    );
  return (
    <Sales.Provider
      value={{
        params,
        jump,
        detail,
        edit,
        refresh,
        version,
        write,
        member,
        states,
      }}
    >
      <div className={"desk " + (slim ? "slim" : "")} onClick={() => show("")}>
        <aside className="rail">
          <div className="mark">
            {!slim && (
              <>
                <Cloud size={33} fill="#ff813a" color="#ff813a" />
                <strong>询单云</strong>
              </>
            )}
            <button title="收起或展开导航" onClick={() => fold(!slim)}>
              {slim ? <PanelLeftOpen size={18} /> : <Menu size={18} />}
            </button>
          </div>
          <div className="rails">
            {modules.map(([name, Icon, group]) => {
              const kids = group?.split(" ").filter(can) || [],
                on = expanded.includes(name),
                selected = kids.includes(active) || name === active;
              return (
                <div key={name}>
                  <button
                    aria-label={name}
                    title={name}
                    className={
                      selected && (!kids.length || !on || slim) ? "chosen" : ""
                    }
                    onClick={() => {
                      if (!kids.length) openTab(name);
                      else {
                        fold(false);
                        toggle(
                          on && !slim
                            ? expanded.filter((x) => x !== name)
                            : [...new Set([...expanded, name])],
                        );
                      }
                    }}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    {!slim && (
                      <>
                        {name}
                        <span className="grow" />
                        {name === "沟通" && !!unread && <i>{unread}</i>}
                        {kids.length > 0 &&
                          (on ? (
                            <ChevronDown size={14} />
                          ) : (
                            <ChevronRight size={14} />
                          ))}
                      </>
                    )}
                  </button>
                  {on &&
                    !slim &&
                    kids.map((n) => (
                      <button
                        key={n}
                        className={"kid " + (active === n ? "chosen" : "")}
                        onClick={() => openTab(n)}
                      >
                        {label(n)}
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
        </aside>
        <div className="surface">
          <header className="mast" onClick={(e) => e.stopPropagation()}>
            <Global close={() => show("")} />
            <div className="grow" />
            <div>
              <button
                title="快速新建"
                onClick={() => show(pop === "add" ? "" : "add")}
              >
                <Plus size={21} />
              </button>
              {buttons(
                "add",
                ["线索", "客户", "联系人", "商机", "报价", "订单", "任务"],
                (n) => edit({ Kind: names[n] }),
              )}
            </div>
            <button
              title="全屏"
              onClick={() =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement
                      .requestFullscreen()
                      .catch(() => toast("浏览器不支持全屏"))
              }
            >
              <Maximize size={17} />
            </button>
            <button
              title="使用帮助"
              onClick={() =>
                modal({
                  title: "工作台帮助",
                  body: (
                    <p>
                      从线索开始，查重并保存，转为客户后可创建商机。为 SKU
                      设置销售价，创建报价并在客户接受后转为订单。可在沟通中接待网站访客并建立线索。金额以人民币计，日期按北京时间统计。
                    </p>
                  ),
                })
              }
            >
              <HelpCircle size={19} />
            </button>
            <button title="消息通知" onClick={() => jump("沟通")}>
              <Bell size={19} />
              {!!unread && <i>{unread}</i>}
            </button>
            <div>
              <button onClick={() => show(pop === "user" ? "" : "user")}>
                <Avatar name={me.Name} size={30} />
                {me.Name}
                <ChevronDown size={13} />
              </button>
              {pop === "user" && (
                <div className="pop">
                  <b>
                    {me.Name} · {me.Role}
                  </b>
                  <small>{me.Email}</small>
                  <button
                    onClick={() => {
                      void cmd("online").catch(() => {});
                      show("");
                    }}
                  >
                    {me.Online ? "切换为离线" : "切换为在线"}
                  </button>
                  {me.Role === "管理员" && (
                    <button onClick={() => jump("系统设置")}>系统设置</button>
                  )}
                  <button
                    onClick={() => logout().catch((e) => toast(e.message))}
                  >
                    <LogOut size={16} />
                    退出登录
                  </button>
                </div>
              )}
            </div>
          </header>
          <div className="strip">
            {tabs.map((n) => (
              <div key={n} className={n === active ? "current" : ""}>
                <button onClick={() => openTab(n)}>
                  {n === "工作台" ? "首页" : label(n)}
                </button>
                {n !== "工作台" && (
                  <button
                    aria-label={"关闭" + n}
                    onClick={() => {
                      const t = tabs.filter((x) => x !== n);
                      setTabs(t);
                      tabRoutes.current.delete(n);
                      if (active === n) openTab(t.at(-1)!);
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div
            className="canvas"
            ref={root}
            key={active + JSON.stringify(params)}
          >
            {render()}
          </div>
        </div>
      </div>
      {view && <Detail key={view} id={view} close={() => detail("")} />}
      {editor && (
        <Editor
          key={editor.ID || editor.Kind}
          initial={editor}
          close={() => edit(undefined)}
        />
      )}
    </Sales.Provider>
  );
}
