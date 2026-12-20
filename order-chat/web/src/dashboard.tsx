import { useState, useEffect, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Expand,
  Filter,
  Import,
  RotateCw,
  Shrink,
  CalendarCheck2,
  Clock3,
} from "lucide-react";
import { useDesk, download, Empty, type Values } from "./ui";
import { crm, stamp, money, useQuery, type Row } from "./crm";
type Metric = [string, number, string, Values?, boolean?];
function Box({
  title,
  children,
  actions,
  extra = "",
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  extra?: string;
}) {
  const [big, zoom] = useState(false);
  return (
    <section className={"tile " + extra + (big ? " zoomed" : "")}>
      <div className="tileHead">
        <h2>{title}</h2>
        {actions}
        <button title={big ? "缩小" : "放大"} onClick={() => zoom(!big)}>
          {big ? <Shrink size={16} /> : <Expand size={16} />}
        </button>
      </div>
      {children}
    </section>
  );
}
function Metrics({
  title,
  list,
  at,
  owner,
  choose,
}: {
  title: string;
  list: Metric[];
  at: string;
  owner: string;
  choose: (v: string) => void;
}) {
  const { refresh, jump } = crm(),
    { s } = useDesk();
  const [show, set] = useState(false);
  const format = (m: Metric) => (m[4] ? money(m[1]).slice(1) : m[1]);
  return (
    <Box
      title={title}
      extra="numbers"
      actions={
        <>
          <button title="刷新" onClick={refresh}>
            <RotateCw size={15} />
          </button>
          <small>{at} 更新</small>
          <span className="grow" />
          {show && (
            <select
              value={owner}
              onChange={(e) => {
                choose(e.target.value);
              }}
            >
              <option value="">全部负责人</option>
              {s.Members.map((m) => (
                <option key={m.ID} value={m.ID}>
                  {m.Name}
                </option>
              ))}
            </select>
          )}
          <button
            title="按负责人筛选"
            className={owner ? "blue" : ""}
            onClick={() => set(!show)}
          >
            <Filter size={16} />
          </button>
          <button
            title="导出指标"
            onClick={() =>
              download(title, [
                ["指标", "数值"],
                ...list.map((m) => [m[0], format(m)]),
              ])
            }
          >
            <Import size={16} />
          </button>
        </>
      }
    >
      <div className="numbersGrid">
        {list.map((m) => (
          <button
            key={m[0]}
            onClick={() => jump(m[2], { ...m[3], ...(owner ? { owner } : {}) })}
          >
            <b className={m[4] || m[1] ? "blue" : ""}>{format(m)}</b>
            <span title={m[0]}>{m[0]}</span>
          </button>
        ))}
      </div>
    </Box>
  );
}
function Calendar({ today }: { today: string }) {
  const { detail, edit, refresh } = crm(),
    { me } = useDesk();
  const [chosen, select] = useState(today),
    [status, set] = useState(""),
    [mine, only] = useState(false);
  const first = new Date(chosen.slice(0, 7) + "-01T00:00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const move = (months: number) => {
    const t = new Date(first);
    t.setUTCMonth(first.getUTCMonth() + months);
    select(t.toISOString().slice(0, 10));
  };
  const dates = Array.from({ length: 42 }, (_, i) =>
    new Date(+first + (i - offset) * 86400000).toISOString().slice(0, 10),
  );
  const { data, error } = useQuery("sales/records", {
    kind: "task",
    from: dates[0],
    to: dates.at(-1),
    status,
    limit: 500,
    owner: mine ? me.ID : "",
  });
  const tasks: Row[] = data?.Rows || [];
  const day = tasks.filter((r) => r.Due === chosen);
  return (
    <Box
      title="日历"
      extra="calendar"
      actions={
        <>
          <button title="刷新日历" onClick={refresh}>
            <RotateCw size={15} />
          </button>
          <button title="上个月" onClick={() => move(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button title="回到今天" onClick={() => select(today)}>
            {first.getUTCFullYear()}年{first.getUTCMonth() + 1}月
          </button>
          <button title="下个月" onClick={() => move(1)}>
            <ChevronRight size={17} />
          </button>
          <span className="grow" />
          <select
            aria-label="任务状态"
            value={status}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">全部任务</option>
            <option>待完成</option>
            <option>已完成</option>
          </select>
          <button
            title="只看我的"
            onClick={() => only(!mine)}
            className={mine ? "blue" : ""}
          >
            <Filter size={16} />
          </button>
          <button
            title="新建任务"
            onClick={() => edit({ Kind: "task", Due: chosen })}
          >
            <CirclePlus size={16} />
          </button>
        </>
      }
    >
      <div className="dates">
        <div>
          {Array.from("一二三四五六日").map((n) => (
            <span key={n}>周{n}</span>
          ))}
          {dates.map((d) => (
            <button
              key={d}
              aria-label={d}
              className={
                d === chosen
                  ? "today"
                  : d.slice(0, 7) !== chosen.slice(0, 7)
                    ? "dim"
                    : ""
              }
              onClick={() => select(d)}
            >
              <span>{+d.slice(-2)}</span>
              {tasks.some((t) => t.Due === d) && <i />}
            </button>
          ))}
        </div>
        <div>
          <b>
            {chosen} {chosen === today && "今天"}
          </b>
          {day.map((r) => (
            <button key={r.ID} className="entry" onClick={() => detail(r.ID)}>
              {r.Name} · {r.Status}
            </button>
          ))}
          {!day.length && (
            <div className="blank">
              <CalendarCheck2 size={48} strokeWidth={1.25} />
              {error || "暂无任务"}
            </div>
          )}
        </div>
      </div>
    </Box>
  );
}
function Countdown({ today }: { today: string }) {
  const t = new Date(today),
    days = new Date(
      Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0),
    ).getUTCDate(),
    left = days - t.getUTCDate(),
    pct = Math.round((100 * (days - left)) / days);
  return (
    <section className="tile countdown">
      <h2>倒计时</h2>
      <div
        className="dial"
        style={{ background: "conic-gradient(#f5823b " + pct + "%,#f5f6f9 0)" }}
      >
        <div>
          <span>
            <strong>{left}</strong> 天
          </span>
          离本月结束还剩
        </div>
      </div>
      <p>
        本月已过 <b>{pct}%</b>
      </p>
    </section>
  );
}
const zones: Record<string, string> = {
  北京: "Asia/Shanghai",
  纽约: "America/New_York",
  奥克兰: "Pacific/Auckland",
  罗马: "Europe/Rome",
  佛得角群岛: "Atlantic/Cape_Verde",
  伦敦: "Europe/London",
  巴黎: "Europe/Paris",
  迪拜: "Asia/Dubai",
  东京: "Asia/Tokyo",
  洛杉矶: "America/Los_Angeles",
  柏林: "Europe/Berlin",
  新加坡: "Asia/Singapore",
};
function World() {
  const [d, tick] = useState(new Date()),
    [cities, set] = useState(Object.keys(zones).slice(0, 5));
  useEffect(() => {
    const t = setInterval(() => tick(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <Box title="世界时间" actions={<span className="grow" />}>
      {cities.map((city, i) => (
        <div key={i} className="city">
          <Clock3 size={19} />
          <select
            aria-label="选择城市"
            value={city}
            onChange={(e) =>
              set(cities.map((x, j) => (j === i ? e.target.value : x)))
            }
          >
            {Object.keys(zones).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <span className="grow" />
          <small>
            {d.toLocaleDateString("zh-CN", {
              timeZone: zones[city],
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
          </small>
          <b>{d.toLocaleTimeString("sv-SE", { timeZone: zones[city] })}</b>
        </div>
      ))}
    </Box>
  );
}
function Utilities() {
  const [tel, phone] = useState(""),
    [result, set] = useState(""),
    [amt, A] = useState("100"),
    [rate, R] = useState(""),
    [reverse, swap] = useState(false);
  const codes: Record<string, string> = {
    "1": "北美编号计划地区",
    "7": "俄罗斯 / 哈萨克斯坦",
    "20": "埃及",
    "27": "南非",
    "30": "希腊",
    "31": "荷兰",
    "33": "法国",
    "34": "西班牙",
    "39": "意大利",
    "44": "英国",
    "49": "德国",
    "52": "墨西哥",
    "55": "巴西",
    "60": "马来西亚",
    "61": "澳大利亚",
    "62": "印度尼西亚",
    "63": "菲律宾",
    "64": "新西兰",
    "65": "新加坡",
    "66": "泰国",
    "81": "日本",
    "82": "韩国",
    "84": "越南",
    "86": "中国大陆",
    "90": "土耳其",
    "91": "印度",
    "92": "巴基斯坦",
    "234": "尼日利亚",
    "351": "葡萄牙",
    "852": "中国香港",
    "853": "中国澳门",
    "886": "中国台湾",
    "966": "沙特阿拉伯",
    "971": "阿联酋",
  };
  return (
    <section className="tile utilities">
      <h2>WhatsApp 号码归属地查询</h2>
      <div className="flex">
        <input
          className="grow"
          placeholder="输入含国际区号的号码"
          value={tel}
          onChange={(e) => phone(e.target.value)}
        />
        <button
          className="primary"
          onClick={() => {
            const n = tel.replace(/[^0-9]/g, "").replace(/^00/, "");
            set(
              codes[Object.keys(codes).find((k) => n.startsWith(k)) || ""] ||
                "暂未收录该区号",
            );
          }}
        >
          查询
        </button>
      </div>
      <small>{result || "按常用国际区号查询"}</small>
      <hr />
      <h2>货币兑换</h2>
      <div className="flex">
        <label>
          {reverse ? "CNY" : "USD"}
          <input
            type="number"
            value={amt}
            onChange={(e) => A(e.target.value)}
          />
        </label>
        <button className="blue" onClick={() => swap(!reverse)}>
          ⇄
        </button>
        <label>
          {reverse ? "USD" : "CNY"}
          <output>
            {+rate > 0
              ? (+amt * (reverse ? 1 / +rate : +rate)).toFixed(2)
              : "—"}
          </output>
        </label>
      </div>
      <input
        placeholder="手动汇率 · 1 USD 兑换人民币"
        type="number"
        min={0}
        value={rate}
        onChange={(e) => R(e.target.value)}
      />
    </section>
  );
}
function Summary({
  title,
  cols,
  rows,
}: {
  title: string;
  cols: string[];
  rows: ReactNode[][];
}) {
  return (
    <Box title={title} actions={<span className="grow" />}>
      <div className="sheet">
        <table>
          <thead>
            <tr>
              {cols.map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty text="暂无数据" />}
      </div>
    </Box>
  );
}
function Stats({
  title,
  which,
  base,
}: {
  title: string;
  which: number;
  base: Values;
}) {
  const [owner, choose] = useState("");
  const { data: filtered, error } = useQuery(owner ? "sales/dashboard" : "", {
    owner,
  });
  const data = owner ? filtered : base;
  if (error)
    return (
      <p>
        {error}
        <button onClick={() => choose("")}>重置</button>
      </p>
    );
  if (!data)
    return (
      <section className="tile numbers">
        <h2>{title}</h2>
        <p>加载中…</p>
      </section>
    );
  const groups: Values[] = data.Groups || [],
    chats: Values[] = (data.Chats || []).filter(
      (x: Values) => x.Platform === "WhatsApp API",
    );
  const sum = (k: string, key = "N", status = "") =>
    groups
      .filter((x) => x.Kind === k && (!status || x.Status === status))
      .reduce((n, x) => n + x[key], 0);
  const wa = (k: string) => chats.reduce((n, x) => n + x[k], 0);
  const date = (days: number) =>
    new Date(Date.parse(data.Today) + 86400000 * days)
      .toISOString()
      .slice(0, 10);
  const soon = { from: data.Today, to: date(3) },
    week = { since: data.Week };
  const lists: Metric[][] = [
    [
      ["本周新线索", sum("lead", "Week"), "线索", week],
      ["本周新客户", sum("customer", "Week"), "客户", week],
      ["本周新商机", sum("deal", "Week"), "商机", week],
      [
        "本月成交金额",
        sum("order", "Won") - sum("order", "Won", "已取消"),
        "订单",
        { since: data.Month, valid: "1" },
        true,
      ],
      [
        "本月预计销售金额",
        sum("deal", "Forecast") - sum("deal", "Forecast", "输单"),
        "商机",
        { month: data.Today.slice(0, 7), valid: "1" },
        true,
      ],
      ["重点跟进商机", sum("deal", "Stars"), "商机", { star: 1 }],
      ["3日内退入公海客户", sum("customer", "Soon"), "客户", soon],
      ["3日内退入公海线索", sum("lead", "Soon"), "线索", soon],
      [
        "15天内未跟进重点客户",
        sum("customer", "Stale"),
        "客户",
        { star: "1", stale: 1 },
      ],
    ],
    [
      [
        "待处理WhatsApp会话",
        wa("Pending"),
        "沟通",
        { whatsapp: true, pending: true },
      ],
      [
        "待处理邮件",
        sum("mail", "N", "收件箱") + sum("mail", "N", "待回复"),
        "邮件",
        { status: "", pending: 1 },
      ],
      ["未读邮件", sum("mail", "N", "收件箱"), "邮件", { status: "收件箱" }],
      ["待回复邮件", sum("mail", "N", "待回复"), "邮件", { status: "待回复" }],
      ["待处理线索", sum("lead", "N", "待处理"), "线索", { status: "待处理" }],
      [
        "未跟进客户",
        sum("customer", "N", "未跟进"),
        "客户",
        { status: "未跟进" },
      ],
      [
        "本周即将退公海客户",
        sum("customer", "WeekDue"),
        "客户",
        {
          from: data.Today,
          to: date(6 - ((new Date(data.Today).getUTCDay() + 6) % 7)),
        },
      ],
    ],
    [
      ["新建线索", sum("lead", "Week"), "线索", week],
      ["新建客户", sum("customer", "Week"), "客户", week],
      ["新建商机", sum("deal", "Week"), "商机", week],
      ["新建跟进记录", data.Follows, "跟进记录管理", { since: data.Week }],
    ],
    [
      ["WhatsApp会话", wa("N"), "沟通", { whatsapp: true }],
      ["线索", sum("lead"), "线索"],
      ["客户", sum("customer"), "客户"],
      ["重点标记客户", sum("customer", "Stars"), "客户", { star: "1" }],
      ["商机", sum("deal"), "商机"],
      ["重点标记商机", sum("deal", "Stars"), "商机", { star: "1" }],
    ],
  ];
  return (
    <Metrics
      owner={owner}
      choose={choose}
      title={title}
      list={lists[which]}
      at={stamp(data.At || Date.now()).slice(5)}
    />
  );
}
export function Dashboard() {
  const { member, detail } = crm(),
    { data, error } = useQuery("sales/dashboard");
  const lost = useQuery("sales/records", { kind: "deal", status: "输单" }),
    leads = useQuery(data ? "sales/records" : "", {
      kind: "lead",
      since: data?.Month,
      open: 1,
    });
  if (!data) return <Empty text={error || "加载工作台…"} />;
  const g: Values[] = data.Groups || [],
    wa = (data.Chats || []).filter(
      (x: Values) => x.Platform === "WhatsApp API",
    ),
    mail = g.filter((x) => x.Kind === "mail");
  const metric = (title: string, which: number) => (
    <Stats title={title} which={which} base={data} />
  );
  const link = (r: Row) => (
    <button className="blue" onClick={() => detail(r.ID)}>
      {r.Name}
    </button>
  );
  return (
    <div className="dashboard">
      {metric("数据概览", 0)}
      {metric("待办事项", 1)}
      <div className="matrix">
        <Calendar today={data.Today} />
        <Countdown today={data.Today} />
        <World />
        <Utilities />
        <Summary
          title="进行中的商机统计"
          cols={["负责人", "销售阶段", "合计"]}
          rows={g
            .filter(
              (x) => x.Kind === "deal" && !["赢单", "输单"].includes(x.Status),
            )
            .map((x) => [member(x.Owner), x.Status, x.N])}
        />
        <Summary
          title="本月未转化线索明细"
          cols={["线索名称", "负责人", "跟进状态", "国家地区"]}
          rows={(leads.data?.Rows || []).map((r: Row) => [
            link(r),
            member(r.Owner),
            r.Status,
            r.Country,
          ])}
        />
        <Summary
          title="输单商机明细"
          cols={[
            "商机名称",
            "公司名称",
            "负责人",
            "输单原因",
            "输单描述",
            "预计成交日期",
            "预计销售金额",
          ]}
          rows={(lost.data?.Rows || []).map((r: Row) => [
            link(r),
            r.Company,
            member(r.Owner),
            r.Fields.输单原因,
            r.Fields.输单描述,
            r.Due,
            money(r.Amount),
          ])}
        />
        <Summary
          title="本月新增触点联系人统计"
          cols={["负责人", "渠道", "合计"]}
          rows={(data.Touches || []).map((x: Values) => [
            member(x.Owner),
            x.Platform,
            x.N,
          ])}
        />
        <Summary
          title="WhatsApp会话-创建数量统计（本月）"
          cols={["所属人", "合计"]}
          rows={wa.map((x: Values) => [member(x.Owner), x.Month])}
        />
        <Summary
          title="WhatsApp会话-建档状态统计"
          cols={["负责人", "已建档", "未建档"]}
          rows={wa.map((x: Values) => [
            member(x.Owner),
            x.Filed,
            x.N - x.Filed,
          ])}
        />
        <Summary
          title="邮件-发件数量统计（本月）"
          cols={["所属人", "合计"]}
          rows={mail
            .filter((x) => x.Status === "已发送")
            .map((x) => [member(x.Owner), x.Month])}
        />
        <Summary
          title="邮件-各箱体邮件数量统计"
          cols={["所属人", "箱体", "合计"]}
          rows={mail.map((x) => [member(x.Owner), x.Status, x.N])}
        />
      </div>
      {metric("工作量统计", 2)}
      {metric("资源统计", 3)}
    </div>
  );
}
export function Analysis({ name }: { name: string }) {
  const { member, jump } = crm(),
    { data, error } = useQuery("sales/dashboard"),
    targets = useQuery("sales/records", { kind: "target", limit: 500 });
  if (!data) return <Empty text={error || "加载中…"} />;
  const groups: Values[] = data.Groups || [];
  const goalRows: Row[] = targets.data?.Rows || [];
  const rows = goalRows.map((r: Row) => {
    const amount = groups
      .filter(
        (g) =>
          g.Kind === "order" && g.Owner === r.Owner && g.Status !== "已取消",
      )
      .reduce((a, x) => a + x.Amount, 0);
    const ratio = r.Amount ? Math.round((amount * 100) / r.Amount) : 0;
    return [
      r.Name,
      member(r.Owner),
      money(r.Amount),
      money(amount),
      <progress max={100} value={ratio} />,
      ratio + "%",
    ];
  });
  return (
    <div className="dashboard">
      <h1>{name}</h1>
      {name === "报表" ? (
        <>
          <Summary
            title="销售阶段分布"
            cols={["负责人", "阶段", "商机数", "预计销售金额"]}
            rows={groups
              .filter((g) => g.Kind === "deal")
              .map((g) => [member(g.Owner), g.Status, g.N, money(g.Amount)])}
          />
          <Summary
            title="订单与回款"
            cols={[
              "负责人",
              "状态",
              "订单数",
              "订单金额",
              "已收金额",
              "未收金额",
            ]}
            rows={groups
              .filter((g) => g.Kind === "order")
              .map((g) => [
                member(g.Owner),
                g.Status,
                g.N,
                money(g.Amount),
                money(g.Paid),
                money(g.Amount - g.Paid),
              ])}
          />
        </>
      ) : (
        <>
          <div className="flex">
            按负责人累计有效订单金额统计
            <button className="blue" onClick={() => jump("目标模型")}>
              管理目标
            </button>
          </div>
          {name === "目标看板" ? (
            <div className="matrix">
              {goalRows.map((r, i) => (
                <section key={r.ID} className="tile goal">
                  <small>
                    {member(r.Owner)} · {r.Due || "长期"}
                  </small>
                  <h2>{r.Name}</h2>
                  <strong>{rows[i][5]}</strong>
                  {rows[i][4]}
                  <div className="flex">
                    成交 {rows[i][3]}
                    <span className="grow" />
                    目标 {money(r.Amount)}
                  </div>
                  <button
                    className="blue"
                    onClick={() => jump("订单", { owner: r.Owner, valid: 1 })}
                  >
                    查看订单
                  </button>
                </section>
              ))}
              {!rows.length && <Empty text="请先创建目标模型" />}
            </div>
          ) : (
            <Summary
              title="销售额完成进度"
              cols={["目标名称", "负责人", "目标", "实际", "进度", "完成率"]}
              rows={rows}
            />
          )}
        </>
      )}
    </div>
  );
}
