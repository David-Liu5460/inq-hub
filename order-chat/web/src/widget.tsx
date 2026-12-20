import { live, request } from "./live";
import { useEffect, useRef, useState } from "react";
import { MessagesSquare, SendHorizontal } from "lucide-react";
import { clock, Empty } from "./ui";
type Visitor = {
  Channel: string;
  Opt: boolean;
  Name: string;
  Closed: boolean;
  Review: string;
  Messages: { ID: string; Mine: boolean; Text: string; At: number }[];
};
export function Widget() {
  const [v, set] = useState<Visitor>(),
    [name, N] = useState(""),
    [draft, D] = useState(""),
    [err, E] = useState(""),
    [busy, B] = useState(false),
    [score, S] = useState("5"),
    [feedback, F] = useState("");
  const end = useRef<HTMLDivElement>(null),
    seq = useRef(0),
    pending = useRef<{ payload: string; nonce: string } | undefined>(undefined);
  async function sync(data?: Record<string, string | boolean>) {
    const n = ++seq.current;
    if (data) {
      const payload = JSON.stringify(data);
      if (pending.current?.payload !== payload)
        pending.current = { payload, nonce: crypto.randomUUID() };
    }
    try {
      const r = await fetch(
        import.meta.env.BASE_URL +
          (live ? "api/v1/widget?id=" : "api/widget?id=") +
          encodeURIComponent(
            new URLSearchParams(location.search).get("widget") || "",
          ),
        data
          ? {
              method: "POST",
              headers: {
                ...(live ? { "Idempotency-Key": pending.current!.nonce } : {}),
                "Content-Type": "application/json",
              },
              body: JSON.stringify(data),
            }
          : {},
      );
      const resp = await r.json();
      if (data && r.status < 500) pending.current = undefined;
      if (!r.ok) throw new Error(resp.error);
      if (n === seq.current) set(resp);
      if (data) {
        if (data.Review) F("");
        else if (data.Text) D("");
        E("");
      }
    } catch (e: any) {
      E(e.message);
    } finally {
      if (data) B(false);
    }
  }
  useEffect(() => {
    if (busy) return;
    sync();
    const t = setInterval(() => sync(), 2000);
    return () => clearInterval(t);
  }, [busy]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [v?.Messages.length]);
  const acknowledged = useRef(new Set<string>());
  useEffect(() => {
    if (!live || !v || document.visibilityState !== "visible") return;
    const m = v.Messages.findLast((x) => !x.Mine);
    if (!m || acknowledged.current.has(m.ID)) return;
    const el = document.getElementById("msg-" + m.ID);
    if (!el) return;
    const observer = new IntersectionObserver(([x]) => {
      if (x.isIntersecting && document.visibilityState === "visible") {
        observer.disconnect();
        acknowledged.current.add(m.ID);
        request(
          "widget?id=" +
            encodeURIComponent(
              new URLSearchParams(location.search).get("widget") || "",
            ),
          { Ack: m.ID },
        ).catch(() => acknowledged.current.delete(m.ID));
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [v]);
  return (
    <div className="login widget">
      <section>
        <header className="title">
          <MessagesSquare />
          <b>{v?.Channel || "在线咨询"}</b>
          <span className="grow" />
          {live ? "访客端" : "本地访客端"}
        </header>
        <div className="messages scroll">
          {!v?.Messages.length && <Empty text="您好，有什么可以帮您？" />}
          {v?.Messages.map((m, i) => (
            <div
              id={live ? "msg-" + m.ID : undefined}
              key={i}
              className={"msg " + (m.Mine ? "mine" : "")}
            >
              <div>
                <small>
                  {m.Mine ? v.Name : "客服"} · {clock(m.At)}
                </small>
                <div className="bubble">{m.Text}</div>
              </div>
            </div>
          ))}
          {v?.Closed && (
            <div className="stamp">会话已结束，发送消息重新咨询</div>
          )}
          <div ref={end} />
        </div>
        {v?.Review && (
          <div className="bar">
            <select
              aria-label="服务评分"
              value={score}
              onChange={(e) => S(e.target.value)}
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} 星
                </option>
              ))}
            </select>
            <input
              className="grow"
              placeholder="服务评价"
              value={feedback}
              onChange={(e) => F(e.target.value)}
            />
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                B(true);
                sync({ Rating: score, Text: feedback, Review: v.Review });
              }}
            >
              提交评价
            </button>
          </div>
        )}
        {live && v?.Name && (
          <label className="flex">
            <input
              style={{ width: "auto" }}
              type="checkbox"
              disabled={busy}
              checked={v.Opt}
              onChange={(e) => {
                B(true);
                sync({ Opt: e.target.checked });
              }}
            />
            同意接收活动消息，可随时取消
          </label>
        )}
        {err && <p className="error">{err}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && draft.trim()) {
              B(true);
              sync({ Name: name, Text: draft });
            }
          }}
        >
          {!v?.Name && (
            <input
              maxLength={80}
              placeholder="访客昵称"
              required
              value={name}
              onChange={(e) => N(e.target.value)}
            />
          )}
          <div className="flex">
            <input
              className="grow"
              placeholder="发送咨询消息"
              required
              value={draft}
              onChange={(e) => D(e.target.value)}
            />
            <button className="primary" disabled={busy || !v}>
              发送
              <SendHorizontal />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
