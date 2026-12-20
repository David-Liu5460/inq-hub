import { useState, useEffect } from "react";
import type { State, Snapshot, Base } from "./types";
import type { Values } from "./ui";
export const live = true;
const paths: Record<string, string> = {
  online: "members/presence",
  member: "members",
  channel: "channels",
  contact: "contacts",
  tag: "contacts/tags",
  import: "contacts/import",
  open: "chats",
  send: "messages",
  note: "messages/notes",
  read: "chats/read",
  transfer: "chats/assign",
  chatMeta: "chats/details",
  close: "chats/close",
  settings: "settings",
  flow: "flows",
  plan: "campaigns",
  schedule: "campaigns/start",
  planStatus: "campaigns/status",
  item: "items",
  remove: "items/delete",
};
export type Result = Snapshot & Values;
function normalize(v: Values) {
  for (const field of [
    "Members",
    "Channels",
    "Contacts",
    "Chats",
    "Messages",
    "Campaigns",
    "Deliveries",
    "Flows",
    "Runs",
    "Items",
    "Events",
  ])
    v[field] ??= [];
  return v as State;
}
export async function request(
  route: string,
  data?: Values,
  signal?: AbortSignal,
  nonce = crypto.randomUUID(),
): Promise<Result> {
  const r = await fetch(import.meta.env.BASE_URL + "api/v1/" + route, {
    signal,
    ...(data
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": nonce,
          },
          body: JSON.stringify(data),
        }
      : {}),
  });
  const v = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(v.error || "请求失败"), { status: r.status });
  if (v.State) normalize(v.State);
  return v;
}
export async function liveAPI(path: string, data?: Values) {
  if (path === "command" && data) {
    const route = paths[data.Op];
    if (!route) throw Error("暂不支持此操作");
    const nonce = crypto.randomUUID();
    const result = await request(route, data, undefined, nonce).catch((e) => {
      if (e instanceof TypeError) return request(route, data, undefined, nonce);
      throw e;
    });
    const fresh = await request("bootstrap").catch((e) => {
      if (e.status === 401) throw e;
      throw new Error("已保存，但刷新失败。请刷新页面核对，勿重复提交。");
    });
    if (result.Chat)
      fresh.State.Chats = merge(fresh.State.Chats, [result.Chat]);
    return fresh;
  }
  const v = await request(path === "state" ? "bootstrap" : path, data);
  if (path.startsWith("split?") && v.URL) location.assign(v.URL);
  return v;
}
export const merge = <T extends Base>(...parts: T[][]) => [
  ...new Map(parts.flat().map((x) => [x.ID, x])).values(),
];
export function usePage(
  base: State,
  route: string,
  params: Values = {},
  paginate = false,
) {
  const filter = route + "?" + new URLSearchParams(params);
  const [pos, jump] = useState({ filter, page: 1 });
  const current = pos.filter === filter ? pos.page : 1;
  const url = filter + "&page=" + current;
  const [answer, set] = useState<{ url: string; v?: Result; error?: string }>();
  useEffect(() => {
    if (!live || !route) return;
    const ctrl = new AbortController();
    const t = setTimeout(
      () =>
        request(url, undefined, ctrl.signal)
          .then((v) => {
            if (!ctrl.signal.aborted) set({ url, v });
          })
          .catch((e) => {
            if (!ctrl.signal.aborted) set({ url, error: e.message });
          }),
      params.q ? 200 : 0,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [url, base.Version]);
  const ok = answer?.url === url;
  const data = ok ? answer.v : undefined;
  const s = live
    ? {
        ...base,
        ...(data?.State ??
          normalize({
            Version: base.Version,
            Settings: base.Settings,
            Members: base.Members,
            Channels: base.Channels,
          })),
        Items: merge(base.Items, data?.State.Items ?? []),
      }
    : base;
  const max = Math.max(1, Math.ceil((data?.Total || 0) / 30));
  const pager =
    !live || !route ? null : ok && answer.error ? (
      <div role="alert" className="error">
        {answer.error}
      </div>
    ) : !data ? (
      <small>加载中…</small>
    ) : paginate && max > 1 ? (
      <div className="remotePager">
        <button
          className="link"
          disabled={current <= 1}
          onClick={() => jump({ filter, page: current - 1 })}
        >
          上一页
        </button>
        <span>
          {current} / {max} · 共 {data.Total} 条
        </span>
        <button
          className="link"
          disabled={current >= max}
          onClick={() => jump({ filter, page: current + 1 })}
        >
          下一页
        </button>
      </div>
    ) : null;
  return { s, data, pager };
}
export function watch(refresh: () => void) {
  let closed = false,
    socket: WebSocket,
    delay = 1000,
    timer = 0,
    throttle = 0;
  function change() {
    if (!throttle)
      throttle = window.setTimeout(() => {
        throttle = 0;
        refresh();
      }, 140);
  }
  function connect() {
    socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        import.meta.env.BASE_URL +
        "api/v1/stream",
    );
    socket.onopen = () => {
      delay = 1000;
      change();
    };
    socket.onmessage = change;
    socket.onclose = () => {
      if (!closed) {
        timer = window.setTimeout(connect, delay);
        delay = Math.min(30000, delay * 2);
      }
    };
  }
  connect();
  window.addEventListener("focus", change);
  return () => {
    closed = true;
    clearTimeout(timer);
    clearTimeout(throttle);
    socket.close();
    window.removeEventListener("focus", change);
  };
}
