import { useState, useRef, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Plus,
  RefreshCw,
  Star,
  Upload,
  X,
  Trash2,
  Printer,
  Columns3,
} from "lucide-react";
import Papa from "papaparse";
import { useDesk, download, Empty, type Values } from "./ui";
import { request } from "./live";
import {
  crm,
  models,
  labels,
  useQuery,
  value,
  stamp,
  money,
  type Row,
} from "./crm";
const records = "sales/records";
const dot = (status: string) => (
  <span
    className={
      "badge " +
      ([
        "赢单",
        "已完成",
        "已转化",
        "成交客户",
        "已接受",
        "已通过",
        "已转订单",
        "已发送",
      ].includes(status)
        ? "good"
        : ["已拒绝", "输单", "已取消", "发送失败", "已驳回"].includes(status)
          ? "bad"
          : "")
    }
  >
    {status}
  </span>
);
function Pager({
  page,
  limit,
  total,
  change,
}: {
  page: number;
  limit: number;
  total: number;
  change: (v: Values) => void;
}) {
  const pages = Math.max(Math.ceil(total / limit), 1);
  return (
    <footer className="pages">
      共 {total} 条{" "}
      <select
        aria-label="每页条数"
        value={limit}
        onChange={(e) => change({ limit: +e.target.value, page: 1 })}
      >
        {[20, 50, 100].map((x) => (
          <option key={x} value={x}>
            {x} 条/页
          </option>
        ))}
      </select>
      <button disabled={page <= 1} onClick={() => change({ page: page - 1 })}>
        <ChevronLeft size={16} />
      </button>
      {page} / {pages}
      <button
        disabled={page >= pages}
        onClick={() => change({ page: page + 1 })}
      >
        <ChevronRight size={16} />
      </button>
      前往
      <input
        key={page}
        type="number"
        min="1"
        max={pages}
        defaultValue={page}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            e.currentTarget.valueAsNumber >= 1 &&
            e.currentTarget.checkValidity()
          )
            change({ page: e.currentTarget.valueAsNumber });
        }}
      />
      页
    </footer>
  );
}
export function List({
  kind,
  pool,
  initial,
}: {
  kind: string;
  pool: boolean;
  initial: Values;
}) {
  const { s, me, toast, modal } = useDesk(),
    { member, edit, detail, write, refresh, states } = crm();
  const [name, first, cols] = models[kind],
    columns = [first, ...cols.split(" ")];
  const mail = kind === "mail";
  const start = {
    kind,
    pool: pool ? "1" : "0",
    page: 1,
    limit: 20,
    ...(mail ? { status: "收件箱" } : {}),
    ...(initial.channel ? { source: initial.channel } : initial),
  };
  const [query, set] = useState<Values>(start),
    [filter, toggle] = useState(!!Object.keys(initial).length),
    [hidden, hide] = useState<string[]>([]),
    [showCols, show] = useState(false),
    [marked, mark] = useState<string[]>([]),
    [board, view] = useState(false);
  const { data, error } = useQuery(records, query, query.q ? 200 : 0);
  const rows: Row[] = data?.Rows || [];
  const change = (v: Values) => {
    mark([]);
    set({ ...query, page: 1, ...v });
  };
  const file = useRef<HTMLInputElement>(null);
  const options = states[kind] || [];
  async function exportData() {
    try {
      const all: Row[] = [];
      let page = 1;
      do {
        const result = await request(
          records +
            "?" +
            new URLSearchParams({
              ...query,
              limit: "500",
              page: String(page++),
            }),
        );
        if (data?.Version !== result.Version)
          throw Error("数据已变化，请刷新后导出");
        all.push(...(result.Rows || []));
        if (all.length >= result.Total) break;
      } while (page <= 20);
      if ((data?.Total || 0) > 10000) throw Error("请筛选到一万条以内再导出");
      download(name, [
        columns,
        ...all
          .filter((r) => !marked.length || marked.includes(r.ID))
          .map((r) => columns.map((l) => value(r, l, member))),
      ]);
    } catch (e: any) {
      toast(e.message);
    }
  }
  function importCSV(f: File) {
    if (f.size > 1024 * 1024) return toast("文件请小于 1 MB");
    Papa.parse<Record<string, string>>(f, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (result) => {
        if (
          result.errors.length ||
          !result.data.length ||
          result.data.length > 200 ||
          result.data.some((x) => !x[first]?.trim())
        )
          return toast(
            "请检查 CSV 表头及必填列「" + first + "」，一次最多 200 条",
          );
        const Rows = result.data.map((row) => {
          const v: Values = { Kind: kind, Name: row[first], Fields: {} };
          for (const [l, x] of Object.entries(row)) {
            if (!columns.includes(l) || l === first) continue;
            const k = labels[l];
            if (
              [
                "Source",
                "Country",
                "Email",
                "Phone",
                "Status",
                "Due",
                "Note",
              ].includes(k)
            )
              v[k] = x;
            else if (!k) v.Fields[l] = x;
          }
          return v;
        });
        modal({
          title: "导入" + name,
          body: (
            <p>
              共 {Rows.length} 条，第一条为「{Rows[0].Name}
              」。所有记录将分配给当前账号，重复记录也会新增。请核对后导入。
            </p>
          ),
          submit: () => write("import", {}, { Rows }),
        });
      },
      error: (e) => toast(e.message),
    });
  }
  const visible = columns.filter((l) => !hidden.includes(l));
  const create = () =>
    edit({
      Kind: kind,
      Source: initial.channel || "",
      Customer: initial.customer || "",
    });
  return (
    <div className="indexView">
      {mail && (
        <aside className="folders">
          <button className="primary" onClick={create}>
            <Plus size={16} />
            写邮件
          </button>
          {options.map((n) => (
            <button
              key={n}
              className={query.status === n ? "chosen" : ""}
              onClick={() => change({ status: n, pending: "" })}
            >
              {n}
            </button>
          ))}
        </aside>
      )}
      <div className="ledger">
        <div className="toolbar">
          <h2>
            {mail
              ? query.status || "待处理邮件"
              : pool
                ? "公海" + name
                : initial.channel ||
                  (kind === "prospect" ? "潜客列表" : "全部" + name)}
          </h2>
          {!mail && (
            <select
              aria-label="视图"
              value={
                query.star === "1"
                  ? "star"
                  : query.owner === me.ID
                    ? "mine"
                    : "all"
              }
              onChange={(e) =>
                change({
                  star: e.target.value === "star" ? "1" : "",
                  owner: e.target.value === "mine" ? me.ID : "",
                })
              }
            >
              <option value="all">全部</option>
              <option value="mine">我负责的</option>
              <option value="star">重点标记</option>
            </select>
          )}
          <input
            type="search"
            placeholder={"搜索" + name}
            value={query.q || ""}
            onChange={(e) => change({ q: e.target.value })}
          />
          <span className="grow" />
          {kind === "deal" && (
            <button className="btn" onClick={() => view(!board)}>
              {board ? "列表" : "阶段看板"}
            </button>
          )}
          <select
            aria-label="排序"
            value={(query.sort || "at") + "-" + (query.asc || "0")}
            onChange={(e) => {
              const [sort, asc] = e.target.value.split("-");
              change({ sort, asc });
            }}
          >
            <option value="at-0">降序：创建时间</option>
            <option value="at-1">升序：创建时间</option>
            <option value="changed-0">最近修改</option>
            <option value="name-1">名称升序</option>
            <option value="amount-0">金额降序</option>
            <option value="due-1">日期升序</option>
          </select>
          <button title="刷新" onClick={refresh}>
            <RefreshCw size={16} />
          </button>
          <button onClick={() => toggle(!filter)}>
            <Filter size={16} />
            筛选
          </button>
          <button onClick={exportData}>
            <Download size={16} />
            导出{marked.length || ""}
          </button>
          {["lead", "customer", "prospect"].includes(kind) && !pool && (
            <>
              <button onClick={() => file.current?.click()}>
                <Upload size={16} />
                导入
              </button>
              <input
                ref={file}
                type="file"
                hidden
                accept=".csv"
                onChange={(e) => {
                  if (e.target.files?.[0]) importCSV(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <button title="设置列" onClick={() => show(!showCols)}>
            <Columns3 size={16} />
            <ChevronDown size={12} />
          </button>
          {!pool && !mail && (
            <button className="primary" onClick={create}>
              <Plus size={16} />
              新建{kind === "quote" ? "报价单" : name}
            </button>
          )}
        </div>
        {showCols && (
          <div className="choices">
            {columns.slice(1).map((l) => (
              <label key={l}>
                <input
                  type="checkbox"
                  checked={!hidden.includes(l)}
                  onChange={() =>
                    hide(
                      hidden.includes(l)
                        ? hidden.filter((x) => x !== l)
                        : [...hidden, l],
                    )
                  }
                />
                {l}
              </label>
            ))}
          </div>
        )}
        {filter && (
          <div className="choices">
            {!mail && (
              <select
                aria-label="状态"
                value={query.status || ""}
                onChange={(e) => change({ status: e.target.value })}
              >
                <option value="">全部状态</option>
                {options.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            )}
            <select
              aria-label="负责人筛选"
              value={query.owner || ""}
              onChange={(e) => change({ owner: e.target.value })}
            >
              <option value="">全部负责人</option>
              {s.Members.filter((x) => !x.AI).map((x) => (
                <option key={x.ID} value={x.ID}>
                  {x.Name}
                </option>
              ))}
            </select>
            {["customer", "lead", "prospect"].includes(kind) && (
              <>
                <input
                  placeholder="国家地区"
                  value={query.country || ""}
                  onChange={(e) => change({ country: e.target.value })}
                />
                <input
                  placeholder="来源"
                  value={query.source || ""}
                  onChange={(e) => change({ source: e.target.value })}
                />
              </>
            )}
            {cols.split(" ").some((x) => labels[x] === "Due") && (
              <>
                业务日期
                <input
                  type="date"
                  value={query.from || ""}
                  onChange={(e) => change({ from: e.target.value })}
                />
                至
                <input
                  type="date"
                  value={query.to || ""}
                  onChange={(e) => change({ to: e.target.value })}
                />
              </>
            )}
            {query.since && <small>{stamp(+query.since)} 以来创建</small>}
            {query.stale && <small>15 天未跟进</small>}
            <button
              className="link"
              onClick={() => {
                mark([]);
                set({
                  kind,
                  pool: start.pool,
                  page: 1,
                  limit: 20,
                  ...(mail ? { status: query.status } : {}),
                  ...(initial.channel ? { source: initial.channel } : {}),
                });
              }}
            >
              重置
            </button>
          </div>
        )}
        {["ad", "audience", "campaign", "site"].includes(kind) && (
          <small className="notice">
            此处登记活动、站点或外部上传记录，不会自动发布或向广告平台传输数据。
          </small>
        )}
        {mail && (
          <small className="notice">
            {data?.SMTP
              ? "已连接发信服务"
              : "未配置 SMTP，可保存草稿。收信需配置邮件转发。"}
          </small>
        )}
        <div className="sheet">
          {board ? (
            <div className="board">
              {options.map((x) => (
                <div key={x}>
                  <b>
                    {x} · {rows.filter((r) => r.Status === x).length}
                  </b>
                  {rows
                    .filter((r) => r.Status === x)
                    .map((r) => (
                      <button key={r.ID} onClick={() => detail(r.ID)}>
                        {r.Name}
                        <small>{r.Company}</small>
                        {money(r.Amount)}
                      </button>
                    ))}
                </div>
              ))}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="选择本页"
                      checked={!!rows.length && marked.length === rows.length}
                      onChange={(e) =>
                        mark(e.target.checked ? rows.map((x) => x.ID) : [])
                      }
                    />
                  </th>
                  {visible.map((l) => (
                    <th key={l}>{l}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ID} onDoubleClick={() => detail(r.ID)}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={"选择" + r.Name}
                        checked={marked.includes(r.ID)}
                        onChange={() =>
                          mark(
                            marked.includes(r.ID)
                              ? marked.filter((x) => x !== r.ID)
                              : [...marked, r.ID],
                          )
                        }
                      />
                    </td>
                    {visible.map((l, i) => {
                      const val = value(r, l, member);
                      return (
                        <td key={l} title={String(val || "")}>
                          {i === 0 ? (
                            <div className="flex">
                              {!pool && (
                                <button
                                  title="重点标记"
                                  onClick={() =>
                                    write("star", r).catch((e) =>
                                      toast(e.message),
                                    )
                                  }
                                >
                                  <Star
                                    size={15}
                                    fill={r.Star ? "#ffad32" : "none"}
                                    color={r.Star ? "#ffad32" : "#adb5c2"}
                                  />
                                </button>
                              )}
                              <button
                                className="blue"
                                onClick={() => detail(r.ID)}
                              >
                                {r.Name}
                              </button>
                              {pool && (
                                <button
                                  className="link"
                                  onClick={() =>
                                    write("claim", r).catch((e) =>
                                      toast(e.message),
                                    )
                                  }
                                >
                                  领取
                                </button>
                              )}
                            </div>
                          ) : labels[l] === "Status" ? (
                            dot(r.Status)
                          ) : (
                            val || "—"
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!rows.length && !board && (
            <Empty text={error || (!data ? "加载中…" : "暂无数据")} />
          )}
        </div>
        <Pager
          page={query.page}
          limit={query.limit}
          total={data?.Total || 0}
          change={change}
        />
      </div>
    </div>
  );
}
export function FollowLog({ initial }: { initial: Values }) {
  const { member, detail } = crm(),
    [page, set] = useState(1);
  const { data, error } = useQuery("sales/activities", {
    page,
    pool: "all",
    ...initial,
  });
  return (
    <div className="ledger">
      <div className="toolbar">
        <h2>跟进记录管理</h2>
      </div>
      <div className="sheet">
        <table>
          <thead>
            <tr>
              {["关联记录", "模块", "跟进内容", "跟进人", "时间"].map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.Rows?.map((x: Values) => (
              <tr key={x.ID}>
                <td>
                  <button className="blue" onClick={() => detail(x.Record)}>
                    {x.Name}
                  </button>
                </td>
                <td>{models[x.Kind][0]}</td>
                <td>{x.Note}</td>
                <td>{member(x.Actor)}</td>
                <td>{stamp(x.At)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data?.Rows?.length && <Empty text={error || "暂无跟进"} />}
      </div>
      <footer className="pages">
        <button disabled={page <= 1} onClick={() => set(page - 1)}>
          上一页
        </button>
        {page}
        <button
          disabled={page * 20 >= (data?.Total || 0)}
          onClick={() => set(page + 1)}
        >
          下一页
        </button>
      </footer>
    </div>
  );
}
function Pick({
  kind,
  id,
  onChange,
  disabled,
  required,
  customer,
}: {
  kind: string;
  id: string;
  onChange: (v: Row) => void;
  disabled?: boolean;
  required?: boolean;
  customer?: string;
}) {
  const [q, set] = useState("");
  const { data } = useQuery(
    records,
    { kind, q, limit: 100, customer: customer || "" },
    150,
  );
  const selected = useQuery(
    id && !data?.Rows?.some((r: Row) => r.ID === id) ? records : "",
    { id },
  );
  return (
    <div className="pick">
      {!disabled && (
        <input
          type="search"
          aria-label={"搜索关联" + models[kind][0]}
          placeholder="搜索"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <select
        value={id || ""}
        disabled={disabled}
        required={required}
        onChange={(e) =>
          onChange(
            data?.Rows?.find((r: Row) => r.ID === e.target.value) || { ID: "" },
          )
        }
      >
        <option value="">选择{models[kind][0]}</option>
        {selected.data?.Row && (
          <option value={id}>{selected.data.Row.Name}</option>
        )}
        {data?.Rows?.map((r: Row) => (
          <option key={r.ID} value={r.ID}>
            {r.Name}
            {kind === "sku" ? " · " + money(r.Amount) : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
function Layer({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={"layer " + (wide ? "viewing" : "")}>
      <div className="panel" role="dialog" aria-label={title}>
        <div className="panelTitle">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export function Editor({
  initial,
  close,
}: {
  initial: Values;
  close: () => void;
}) {
  const { s, me } = useDesk(),
    { write, states, detail } = crm();
  const kind = initial.Kind,
    [name, first, cols] = models[kind],
    options = states[kind] || [];
  const [v, set] = useState<Values>({
      Owner: me.ID,
      Fields: {},
      ...initial,
      Lines: initial.Lines || [],
    }),
    [err, error] = useState(""),
    [busy, wait] = useState(false),
    [dup, check] = useState(""),
    [full, expand] = useState(kind !== "lead");
  const duplicates = useQuery(dup ? records : "", {
    duplicate: dup,
    pool: "all",
    exclude: v.ID || "",
  });
  const lines: Values[] = v.Lines,
    invoice = ["price", "quote", "order"].includes(kind);
  const update = (i: number, x?: Values) =>
    set({
      ...v,
      Lines: x
        ? lines.map((l, j) => (i === j ? { ...l, ...x } : l))
        : lines.filter((_, j) => j !== i),
    });
  function field(l: string) {
    const key = l === first ? "Name" : labels[l],
      val = (key ? v[key] : v.Fields?.[l]) ?? "";
    const change = (x: any) => {
      set(key ? { ...v, [key]: x } : { ...v, Fields: { ...v.Fields, [l]: x } });
      check("");
    };
    const required =
      key === "Name" ||
      (key === "Customer" && kind !== "task") ||
      (key === "Due" && kind === "task");
    const props = {
      required,
      readOnly: kind === "campaign" && key === "Source",
      "aria-label": l,
      value: val,
      onChange: (
        e: React.ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => change(e.target.value),
    };
    const select = (opts: string[]) => (
      <select {...props}>
        <option value="">请选择</option>
        {opts.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    );
    const pick = (k: string) => (
      <Pick
        kind={k}
        id={val}
        onChange={(r) => {
          if (k === "deal" && r.ID)
            set({ ...v, Customer: r.Customer, Parent: r.ID });
          else change(r.ID);
        }}
        disabled={!!initial[key] && !!v.ID}
        required={required}
        customer={k === "deal" ? v.Customer : ""}
      />
    );
    let input: ReactNode;
    if (
      ["At", "Followed", "Paid", "Unpaid", "Code"].includes(key) ||
      (invoice && key === "Amount")
    )
      return null;
    if (key === "Owner")
      input = (
        <select {...props} disabled={me.Role === "客服" || kind === "mail"}>
          {s.Members.filter((x) => x.Enabled && !x.AI).map((x) => (
            <option key={x.ID} value={x.ID}>
              {x.Name}
            </option>
          ))}
        </select>
      );
    else if (key === "Status")
      input = (
        <select
          {...props}
          value={val || options[0] || ""}
          disabled={["approval", "mail"].includes(kind)}
        >
          {options
            .filter((n) => !["已转化", "已转订单", "已建档"].includes(n))
            .map((n) => (
              <option key={n}>{n}</option>
            ))}
        </select>
      );
    else if (key === "Customer") input = pick("customer");
    else if (key === "Parent") {
      if (kind === "order" && !v.Parent) return null;
      input = pick(
        (
          {
            sku: "spu",
            spu: "category",
            order: "quote",
            quote: "deal",
          } as Record<string, string>
        )[kind],
      );
    } else if (key === "Note")
      input = (
        <textarea
          {...props}
          rows={kind === "mail" ? 10 : 4}
          maxLength={65535}
        />
      );
    else if (key === "Amount")
      input = (
        <input
          aria-label={l}
          type="number"
          min="0"
          step="0.01"
          placeholder="人民币元"
          defaultValue={val === "" ? "" : val / 100}
          onChange={(e) => change(Math.round(+e.target.value * 100))}
        />
      );
    else if (l.endsWith("等级")) input = select(["A", "B", "C", "D"]);
    else if (l === "优先级") input = select(["高", "中", "低"]);
    else
      input = (
        <input
          {...props}
          maxLength={key === "Name" ? 300 : key === "Email" ? 320 : 100}
          type={
            key === "Due"
              ? "date"
              : key === "Email"
                ? "email"
                : l === "链接" || l === "网址"
                  ? "url"
                  : "text"
          }
          placeholder={"请输入" + l}
        />
      );
    return (
      <label key={l} className={key === "Note" ? "span2" : ""}>
        <span>
          {required && <em>* </em>}
          {l}
          {key === "Amount" && "（元）"}
          {["lead", "customer", "prospect"].includes(kind) &&
            ["公司名称", "邮箱", "电话", "WhatsApp"].includes(l) && (
              <button
                type="button"
                aria-label={l + "查重"}
                disabled={!val}
                className="blue"
                onClick={() => check(val)}
              >
                查重
              </button>
            )}
        </span>
        {input}
      </label>
    );
  }
  const order =
    kind === "lead"
      ? [
          "跟进状态",
          "姓名",
          "公司名称",
          "线索来源",
          "线索等级",
          "WhatsApp",
          "邮箱",
          "电话",
          "国家地区",
          "负责人",
          "需求备注",
          ...(full
            ? [
                "预计退公海日期",
                "需求产品大类",
                "需求产品小类",
                "Facebook主页",
                "Instagram",
              ]
            : []),
        ]
      : [first, ...cols.split(" ")];
  return (
    <Layer
      title={
        (v.ID ? "编辑" : kind === "mail" ? "写" : "新建") +
        (kind === "quote" ? "报价单" : name)
      }
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          wait(true);
          try {
            const k = await write("save", v);
            close();
            detail(k);
          } catch (e: any) {
            error(e.message);
            wait(false);
          }
        }}
      >
        <section>
          <div className="gridForm">{order.map(field)}</div>
          {!full && (
            <button type="button" className="blue" onClick={() => expand(true)}>
              查看全部 <ChevronDown size={14} />
            </button>
          )}
          {dup && (
            <div className="notice">
              「{dup}」
              {duplicates.error ||
                (!duplicates.data
                  ? "查询中…"
                  : "匹配 " + duplicates.data.Total + " 条记录")}
              {duplicates.data?.Rows?.map((r: Row) => (
                <p key={r.ID}>
                  {models[r.Kind][0]} · {r.Name}
                </p>
              ))}
            </div>
          )}
          {invoice && (
            <div className="lines">
              <h3>
                产品明细 <span className="grow" />
                <button
                  type="button"
                  className="blue"
                  onClick={() =>
                    set({ ...v, Lines: [...lines, { Qty: 1, Price: 0 }] })
                  }
                >
                  <Plus size={16} />
                  添加 SKU
                </button>
              </h3>
              {lines.map((l, i) => (
                <div className="lineEdit" key={i + "-" + l.SKU}>
                  <Pick
                    kind="sku"
                    id={l.SKU}
                    required
                    onChange={(r) =>
                      update(i, { SKU: r.ID, Price: r.Amount || 0 })
                    }
                  />
                  <label>
                    数量
                    <input
                      type="number"
                      min="1"
                      max="1000000"
                      required
                      value={l.Qty || ""}
                      onChange={(e) => update(i, { Qty: +e.target.value })}
                    />
                  </label>
                  <label>
                    单价（元）
                    <input
                      key={l.SKU}
                      type="number"
                      step=".01"
                      min="0"
                      required
                      defaultValue={l.Price / 100}
                      onChange={(e) =>
                        update(i, { Price: Math.round(+e.target.value * 100) })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    aria-label="移除产品"
                    onClick={() => update(i)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <b>
                合计 {money(lines.reduce((a, l) => a + l.Price * l.Qty, 0))}
              </b>
            </div>
          )}
          {err && <p className="error">{err}</p>}
        </section>
        <footer>
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={busy}>
            {kind === "mail"
              ? "保存草稿"
              : v.Owner !== me.ID
                ? "保存并分配"
                : "保存"}
          </button>
        </footer>
      </form>
    </Layer>
  );
}
export function Detail({ id, close }: { id: string; close: () => void }) {
  const { me, toast, modal } = useDesk(),
    { member, detail, write, edit, jump } = crm();
  const { data, error } = useQuery(records, { id }),
    [note, set] = useState("");
  if (!data?.Row)
    return (
      <Layer title="详情" close={close}>
        <p className="notice">{error || "加载中…"}</p>
      </Layer>
    );
  const r: Row = data.Row,
    k = r.Kind,
    [name, , cols] = models[k];
  const act = async (op: string, extra: Values = {}) => {
    const key = await write(op, { ID: r.ID, Rev: r.Rev }, extra);
    if (["archive", "pool", "claim"].includes(op)) close();
    else if (key !== r.ID) detail(key);
    set("");
  };
  const confirm = (op: string, title: string) =>
    modal({
      title,
      body: <p>确认对「{r.Name}」执行此操作？</p>,
      submit: () => act(op),
    });
  const action = (op: string, title: string, main = false) => (
    <button
      className={main ? "primary" : "btn"}
      onClick={() => confirm(op, title)}
    >
      {title}
    </button>
  );
  const attached = {
    Customer: k === "customer" ? r.ID : r.Customer,
    Touch: r.Touch,
  };
  const canEdit =
    !["已转化", "已转订单", "已建档"].includes(r.Status) &&
    (k !== "approval" || r.Status === "待审批") &&
    (k !== "mail" || r.Status === "草稿箱");
  return (
    <Layer title={name + "详情"} close={close} wide>
      <section>
        <h1>
          {r.Name} {dot(r.Status)}
        </h1>
        <div className="toolrow">
          {r.Pool ? (
            action("claim", "领取", true)
          ) : (
            <>
              {canEdit && (
                <button className="btn" onClick={() => edit(r)}>
                  编辑
                </button>
              )}
              {k === "lead" &&
                canEdit &&
                r.Status !== "无效" &&
                action("convert", "转为客户", true)}
              {k === "prospect" &&
                canEdit &&
                action("convert", "转为线索", true)}
              {k === "customer" &&
                ["person", "deal", "quote", "order", "task"].map((kind) => (
                  <button
                    key={kind}
                    className="btn"
                    onClick={() => edit({ Kind: kind, ...attached })}
                  >
                    新建{models[kind][0]}
                  </button>
                ))}
              {k === "deal" && (
                <button
                  className="primary"
                  onClick={() =>
                    edit({
                      Kind: "quote",
                      Name: r.Name + " 报价",
                      Parent: r.ID,
                      ...attached,
                    })
                  }
                >
                  新建报价单
                </button>
              )}
              {k === "quote" &&
                r.Status === "已接受" &&
                action("convert", "转为订单", true)}
              {k === "spu" && (
                <button
                  className="primary"
                  onClick={() => edit({ Kind: "sku", Parent: r.ID })}
                >
                  新建 SKU
                </button>
              )}
              {k === "order" && r.Paid < r.Amount && r.Status !== "已取消" && (
                <button
                  className="primary"
                  onClick={() =>
                    modal({
                      title: "登记回款",
                      fields: [
                        { key: "amount", label: "金额（元）", required: true },
                        { key: "note", label: "备注" },
                      ],
                      submit: (v) =>
                        act("pay", {
                          Amount: Math.round(Number(v.amount) * 100),
                          Text: v.note,
                        }),
                    })
                  }
                >
                  登记回款
                </button>
              )}
              {k === "task" &&
                r.Status !== "已完成" &&
                action("finish", "完成任务", true)}
              {k === "approval" &&
                me.Role === "管理员" &&
                r.Status === "待审批" && (
                  <>
                    {action("approve", "通过", true)}
                    {action("reject", "驳回")}
                  </>
                )}
              {k === "mail" &&
                ["草稿箱", "发送失败"].includes(r.Status) &&
                data.SMTP &&
                action("sendMail", "发送邮件", true)}
              {["lead", "customer", "person", "prospect"].includes(k) && (
                <button
                  className="btn"
                  onClick={() =>
                    jump("WhatsApp", {
                      contact: r.Name,
                      phone: r.Fields?.WhatsApp || r.Phone || "",
                    })
                  }
                >
                  WhatsApp 对话
                </button>
              )}
              {r.Email && (
                <button
                  className="btn"
                  onClick={() =>
                    edit({
                      Kind: "mail",
                      Email: r.Email,
                      Name: k === "mail" ? "Re: " + r.Name : "",
                    })
                  }
                >
                  {k === "mail" ? "回复" : "写邮件"}
                </button>
              )}
              {k === "mail" &&
                r.Status === "收件箱" &&
                action("readMail", "标为待回复")}
              {["lead", "customer"].includes(k) &&
                canEdit &&
                action("pool", "退入公海")}
              {["order", "quote"].includes(k) && (
                <button className="btn" onClick={() => window.print()}>
                  <Printer size={15} />
                  打印
                </button>
              )}
              {r.Status !== "已归档" && action("archive", "归档")}
            </>
          )}
        </div>
        <div className="facts">
          {cols.split(" ").map((l) => {
            const val = value(r, l, member);
            return (
              <div key={l}>
                <small>{l}</small>
                {(l === "网址" || l === "链接") && /^https?:\/\//i.test(val) ? (
                  <a href={val} target="_blank" rel="noreferrer">
                    {val}
                  </a>
                ) : (
                  val || "—"
                )}
              </div>
            );
          })}
        </div>
        {!!r.Lines?.length && (
          <table>
            <thead>
              <tr>
                <th>产品</th>
                <th>数量</th>
                <th>单价</th>
                <th>小计</th>
              </tr>
            </thead>
            <tbody>
              {r.Lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.Name}</td>
                  <td>{l.Qty}</td>
                  <td>{money(l.Price)}</td>
                  <td>{money(l.Price * l.Qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="timeline">
          {!!data.Related?.length && (
            <>
              <h3>关联记录</h3>
              {data.Related.map((x: Row) => (
                <button
                  className="entry blue"
                  key={x.ID}
                  onClick={() => detail(x.ID)}
                >
                  {models[x.Kind][0]} · {x.Name}　{x.Status}
                </button>
              ))}
            </>
          )}
          <h3>跟进与动态</h3>
          {!r.Pool && (
            <div className="flex">
              <textarea
                className="grow"
                placeholder="记录跟进内容…"
                value={note}
                onChange={(e) => set(e.target.value)}
              />
              <button
                className="primary"
                disabled={!note.trim()}
                onClick={() =>
                  act("follow", { Text: note }).catch((e) => toast(e.message))
                }
              >
                写跟进
              </button>
            </div>
          )}
          {data.History?.map((x: Values) => (
            <div key={x.ID} className="event">
              <small>
                {stamp(x.At)} · {member(x.Actor)}
              </small>
              <b>
                {x.Action} {x.Amount ? money(x.Amount) : ""}
              </b>
              <p>{x.Note}</p>
            </div>
          ))}
        </div>
      </section>
    </Layer>
  );
}
