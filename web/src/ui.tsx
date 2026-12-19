import { live } from "./live";
import { createContext, useState, useContext, type ReactNode } from "react";
import {
  Search,
  X,
  Check,
  Inbox,
  ChevronRight,
  ChevronLeft,
  Mail,
  Globe2,
} from "lucide-react";
import Papa from "papaparse";
import type { Base, State, Member, Snapshot, Channel } from "./types";
import {
  siWhatsapp,
  siInstagram,
  siMessenger,
  siTelegram,
  siWechat,
  siTiktok,
  siYoutube,
  siLine,
} from "simple-icons";
export type Values = Record<string, any>;
export type Option = string | [string, string];
export type Field = {
  key: string;
  label: string;
  type?: string;
  opts?: Option[];
  required?: boolean;
  hint?: string;
  show?: (v: Values) => boolean;
  disabled?: boolean;
};
export const field = (
  key: string,
  label: string,
  type = "text",
  opts?: Option[],
  required = false,
  hint?: string,
): Field => ({ key, label, type, opts, required, hint });
export const req = (k: string, l: string, t = "text") =>
  field(k, l, t, undefined, true);
export const sel = (k: string, l: string, o: Option[], required = false) =>
  field(k, l, "select", o, required);
export const opts = (a: { ID: string; Name: string }[]): Option[] =>
  a.map((v) => [v.ID, v.Name]);
export const channels = (s: State): Option[] =>
  s.Channels.map((c) => [c.ID, c.Platform + " · " + c.Name]);
export const words = (s?: string) =>
  s
    ?.split(/[,，、\n]/)
    .map((x) => x.trim())
    .filter(Boolean) || [];
export const get = <T extends Base>(a: T[], id: string | undefined) =>
  a.find((v) => v.ID === id);
export const clock = (t: number) =>
  new Date(t).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const date = (t: number) =>
  !t
    ? "—"
    : new Date(t).toLocaleDateString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
      }) +
      " " +
      clock(t);
export const dayKey = (t: number) =>
  new Date(t - new Date(t).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
export const match = (q: string, ...x: unknown[]) =>
  x.join(" ").toLowerCase().includes(q.trim().toLowerCase());
export function download(name: string, rows: unknown[][]) {
  const data = Papa.unparse(rows, { escapeFormulae: true });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF" + data], { type: "text/csv;charset=utf-8" }),
  );
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export type Dialog = {
  title: string;
  fields?: Field[];
  initial?: Values;
  body?: ReactNode | ((v: Values) => ReactNode);
  submit?: (v: Values) => Promise<unknown> | unknown;
  ok?: string;
};
type Context = {
  s: State;
  me: Member;
  cmd: (op: string, p?: Values, msg?: string) => Promise<Snapshot>;
  modal: (d: Dialog | null) => void;
  toast: (x: string) => void;
  go: (p: string, sub?: string, id?: string) => void;
  page: string;
  sub: string;
  focus: string;
};
export const Ctx = createContext<Context>(null!);
export const useDesk = () => useContext(Ctx);
export const opPair = (o: Option) => (typeof o === "string" ? [o, o] : o);
export function Select({
  value,
  options,
  onChange,
  label = "筛选",
}: {
  value: string;
  options: Option[];
  onChange: (s: string) => void;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map(opPair).map(([k, t]) => (
        <option key={k} value={k}>
          {t}
        </option>
      ))}
    </select>
  );
}
export function SearchBox({
  value,
  set,
  placeholder = "搜索",
}: {
  value: string;
  set: (x: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {value && (
        <button aria-label="清空" onClick={() => set("")}>
          <X size={14} />
        </button>
      )}
    </label>
  );
}
export function Modal({ d, close }: { d: Dialog; close: () => void }) {
  const [v, set] = useState<Values>(d.initial || {}),
    [busy, wait] = useState(false),
    [err, error] = useState("");
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-label={d.title}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!d.submit || busy) return;
          wait(true);
          error("");
          try {
            await d.submit(v);
            close();
          } catch (e) {
            error((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <header>
          <h2>{d.title}</h2>
          <button type="button" onClick={close}>
            <X size={19} />
          </button>
        </header>
        <section>
          {d.fields
            ?.filter((f) => !f.show || f.show(v))
            .map((f) => {
              const x = v[f.key],
                change = (value: unknown) => set({ ...v, [f.key]: value });
              const props = {
                value: x ?? "",
                disabled: f.disabled,
                required: f.required,
                "aria-label": f.label,
                onChange: (e: any) =>
                  change(
                    f.type === "number" && e.target.value !== ""
                      ? Number(e.target.value)
                      : e.target.value,
                  ),
              };
              return (
                <div className={"field " + f.type} key={f.key}>
                  <span>
                    {f.label}
                    {f.required && <em> *</em>}
                  </span>
                  {f.type === "toggle" ? (
                    <input
                      type="checkbox"
                      aria-label={f.label}
                      checked={!!x}
                      onChange={(e) => change(e.target.checked)}
                    />
                  ) : f.type === "multi" ? (
                    <div className="flex wrap">
                      {f.opts?.map(opPair).map(([id, name]) => (
                        <label key={id}>
                          <input
                            type="checkbox"
                            checked={words(x).includes(id)}
                            onChange={(e) =>
                              change(
                                (e.target.checked
                                  ? [...words(x), id]
                                  : words(x).filter((k) => k !== id)
                                ).join(","),
                              )
                            }
                          />
                          {name}
                        </label>
                      ))}
                    </div>
                  ) : f.type === "select" ? (
                    <select {...props}>
                      {!f.opts?.map(opPair).some(([k]) => !k) && (
                        <option value="">请选择</option>
                      )}
                      {f.opts?.map(opPair).map(([k, name]) => (
                        <option key={k} value={k}>
                          {name}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "area" ? (
                    <textarea {...props} rows={3} />
                  ) : (
                    <input
                      {...props}
                      type={f.type}
                      min={f.type === "number" ? 0 : undefined}
                      autoComplete={
                        f.type === "password" ? "new-password" : "off"
                      }
                    />
                  )}
                  {f.hint && <small>{f.hint}</small>}
                </div>
              );
            })}
          {typeof d.body === "function" ? d.body(v) : d.body}
          {err && <p className="error">{err}</p>}
        </section>
        {d.submit && (
          <footer>
            <button type="button" className="btn" onClick={close}>
              取消
            </button>
            <button disabled={busy} className="primary">
              {busy ? "提交中…" : d.ok || "保存"}
            </button>
          </footer>
        )}
      </form>
    </div>
  );
}
export function Empty({ text = "暂无记录" }: { text?: string }) {
  return (
    <div className="empty">
      <Inbox size={34} strokeWidth={1.4} />
      {text}
    </div>
  );
}
export function Table({
  heads,
  rows,
}: {
  heads: ReactNode[];
  rows: ReactNode[][];
}) {
  const [p, set] = useState(0),
    n = live ? 30 : 15,
    max = Math.max(1, Math.ceil(rows.length / n)),
    page = Math.min(p, max - 1);
  return (
    <div className="tableBox">
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {heads.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(page * n, (page + 1) * n).map((r, i) => (
              <tr key={i}>
                {r.map((x, j) => (
                  <td key={j}>{x ?? "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty />}
      </div>
      <footer>
        共 {rows.length} 条<span className="grow" />
        <button disabled={page === 0} onClick={() => set(page - 1)}>
          <ChevronLeft size={16} />
        </button>
        {page + 1} / {max}
        <button disabled={page === max - 1} onClick={() => set(page + 1)}>
          <ChevronRight size={16} />
        </button>
      </footer>
    </div>
  );
}
export function Title({
  name,
  children,
}: {
  name: string;
  children?: ReactNode;
}) {
  return (
    <div className="title">
      <h1>{name}</h1>
      <span className="grow" />
      {children}
    </div>
  );
}
export function Pill({
  children,
  tone = "green",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={"pill " + tone}>{children}</span>;
}
export function Tags({ text }: { text: string }) {
  return (
    <span className="flex wrap">
      {words(text).map((x, i) => (
        <Pill key={x + i} tone={["blue", "orange", "green", "pink"][i % 4]}>
          {x}
        </Pill>
      ))}
    </span>
  );
}
export function Brand({ name, size = 21 }: { name: string; size?: number }) {
  const icon = [
    siWhatsapp,
    siInstagram,
    siMessenger,
    siTelegram,
    siWechat,
    siTiktok,
    siYoutube,
    siLine,
  ].find(
    (x) =>
      name.toLowerCase().includes(x.title.toLowerCase()) ||
      (x === siWechat && name.includes("微信")),
  );
  const Icon = name === "Email" ? Mail : Globe2;
  return (
    <span
      className="brand"
      style={{
        width: size,
        height: size,
        background: icon
          ? "#" + (icon === siMessenger ? "1683FF" : icon.hex)
          : "#536ce1",
      }}
    >
      {icon ? (
        <svg viewBox="0 0 24 24" width={size * 0.68} fill="white">
          <path d={icon.path} />
        </svg>
      ) : (
        <Icon size={size * 0.67} />
      )}
    </span>
  );
}
export function Avatar({
  name,
  channel,
  size = 42,
}: {
  name: string;
  channel?: Channel;
  size?: number;
}) {
  const letters = name.includes(" ")
    ? name
        .split(" ")
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
    : name.slice(-2);
  return (
    <span
      className={"avatar color" + ((name.charCodeAt(0) + name.length) % 7)}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {letters}
      {channel && (
        <Brand name={channel.Platform} size={Math.round(size * 0.44)} />
      )}
    </span>
  );
}
export const Info = ({ pairs }: { pairs: [string, ReactNode][] }) => (
  <dl>
    {pairs.map(([k, v]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{v || "—"}</dd>
      </div>
    ))}
  </dl>
);
export function Toggle({
  value,
  change,
  label,
}: {
  value: boolean;
  change: () => void;
  label: string;
}) {
  return (
    <button
      role="switch"
      aria-label={label}
      aria-checked={value}
      className={"switch " + (value ? "on" : "")}
      onClick={change}
    >
      {value && <Check size={11} />}
    </button>
  );
}
