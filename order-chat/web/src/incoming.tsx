import { useWhatsAppPreference } from "./autoReply";
import { useEffect, useMemo, useLayoutEffect, useRef, useState } from "react";
import { Languages } from "lucide-react";
import { useDesk } from "./ui";
import { TranslateEditor } from "./whatsapp";
import { useTranslation } from "./translation";
import { shouldRead, startReading } from "./reading";

type Row = { ID: string; At: number };

export function useReading(
  chat: string,
  rows: Row[],
  ready: boolean,
  whatsapp = false,
  unread = 0,
) {
  const [automatic, change] = useWhatsAppPreference("read");
  const baseline = useMemo(
    () => startReading(chat, []),
    [chat, whatsapp, automatic],
  );
  const [session, set] = useState<ReturnType<typeof startReading>>();
  useEffect(() => set(undefined), [chat]);
  const enabled = whatsapp ? automatic : !!session && session.chat === chat;
  const active = whatsapp ? (enabled ? baseline : undefined) : session;
  // Linked WhatsApp rows are newest first. Only include unread items on
  // explicit chat selection, never a whole history page.
  const recent = whatsapp && unread ? rows.slice(0, Math.min(5, unread)) : [];
  const title = whatsapp
    ? "WhatsApp 新来信由阿里云自动译中，可能计费。此设置在当前浏览器保存"
    : "仅在当前会话中自动将新收到的英文等外语消息译成中文";
  return {
    toggle: (
      <button
        className="read-switch"
        role="switch"
        aria-checked={enabled}
        aria-label="来信自动译中"
        title={title}
        disabled={!ready && !enabled}
        onClick={() => {
          if (whatsapp) change(!automatic);
          else if (enabled) set(undefined);
          else if (
            confirm(
              title +
                "。\n\n符合条件的新来信将提交阿里云处理，可能产生费用。不会批量翻译历史消息，切换会话后自动关闭。是否开启？",
            )
          )
            set(startReading(chat, rows));
        }}
      >
        <Languages size={15} />
        <span>自动译中</span>
        <i aria-hidden="true" />
      </button>
    ),
    incoming: (row: Row, text: string) => (
      <Reading
        key={JSON.stringify([chat, row.ID, text])}
        text={text}
        auto={shouldRead(active, chat, row, text, recent.includes(row))}
      />
    ),
  };
}

function Reading({ text, auto }: { text: string; auto: boolean }) {
  // Only a newly mounted incoming message can opt into auto translation.
  // Toggling the switch never replays existing messages or hides results.
  const [opened, open] = useState(auto);
  if (!text.trim()) return null;
  return opened ? (
    <Chinese text={text} />
  ) : (
    <button
      className="wa-read"
      title="将此条来信提交阿里云翻译，可能产生费用"
      onClick={() => open(true)}
    >
      <Languages size={13} />
      译成中文
    </button>
  );
}

function Chinese({ text }: { text: string }) {
  const { modal } = useDesk();
  const [collapsed, collapse] = useState(false);
  const { translation, label, problem, retry } = useTranslation(
    text,
    "en",
    true,
    false,
    true,
    true,
  );
  const box = useRef<HTMLElement>(null);
  const height = useRef(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const log = el.closest(".wa-log, .messages");
    const growth = el.offsetHeight - height.current;
    // Keep the newest translation visible only if the reader was at the end.
    if (
      log &&
      height.current &&
      growth > 0 &&
      log.scrollHeight - log.clientHeight - log.scrollTop - growth < 8
    )
      log.scrollTop = log.scrollHeight;
    height.current = el.offsetHeight;
  }, [translation, problem, collapsed]);
  return (
    <section ref={box} className="read-result" aria-live="polite">
      <div className="read-tools">
        <Languages size={13} />
        {problem ? (
          <>
            <span className="read-error">{problem}</span>
            <button onClick={retry}>重试</button>
          </>
        ) : translation ? (
          <>
            <span title={label}>中文译文</span>
            <button
              aria-expanded={!collapsed}
              onClick={() => collapse(!collapsed)}
            >
              {collapsed ? "展开" : "收起"}
            </button>
          </>
        ) : (
          "正在翻译…"
        )}
        {(translation || problem) && (
          <button
            onClick={() =>
              modal({
                title: "翻译客户消息",
                body: <TranslateEditor incoming initial={text} />,
              })
            }
          >
            调整语种
          </button>
        )}
      </div>
      {translation && !collapsed && (
        <p lang="zh-CN" dir="auto">
          {translation}
        </p>
      )}
    </section>
  );
}
