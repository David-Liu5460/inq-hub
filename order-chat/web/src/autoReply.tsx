import { useState } from "react";
import { useDesk } from "./ui";
import { useTranslation } from "./translation";
import { needsEnglish, replyText } from "./reply";

export function useWhatsAppPreference(direction: "read" | "reply") {
  const { me } = useDesk();
  const key = "order-chat.wa." + direction + "." + me.ID;
  const [choice, set] = useState<{ key: string; value: boolean }>();
  let enabled = true;
  try {
    enabled = localStorage.getItem(key) !== "off";
  } catch {
    // Storage can be disabled in private browsing.
  }
  if (choice?.key === key) enabled = choice.value;
  return [
    enabled,
    (value: boolean) => {
      set({ key, value });
      try {
        localStorage.setItem(key, value ? "on" : "off");
      } catch {
        // Keep the in-memory preference for the current view.
      }
    },
  ] as const;
}

export function useAutoReply(draft: string, whatsapp: boolean, busy = false) {
  const [enabled, set] = useWhatsAppPreference("reply");
  const [composing, compose] = useState(false);
  const translating = needsEnglish(draft, whatsapp && enabled);
  const { translation, problem, retry } = useTranslation(
    translating ? draft : "",
    "en",
    false,
    composing,
    true,
    false,
  );
  const text = replyText(draft, translating, composing, translation);
  const error =
    problem ||
    (translation && !text ? "译文含中文或过长，请调整内容后重试" : "");
  return {
    text,
    translating,
    composing: {
      onCompositionStart: () => compose(true),
      onCompositionEnd: () => compose(false),
      onBlur: () => compose(false),
    },
    toggle: whatsapp && (
      <button
        type="button"
        className="read-switch reply-switch"
        role="switch"
        aria-label="回复自动译英"
        aria-checked={enabled}
        disabled={busy}
        title="中文草稿停顿后提交阿里云翻译，可能计费。关闭可直接发送原文"
        onClick={() => set(!enabled)}
      >
        自动译英
        <i aria-hidden="true" />
      </button>
    ),
    preview: translating && !composing && (
      <section className="reply-preview" aria-live="polite">
        {error ? (
          <span className="read-error">
            {error}{" "}
            <button type="button" className="link" onClick={retry}>
              重试
            </button>
          </span>
        ) : text ? (
          <>
            <b>将发送英文</b>
            <p lang="en">{text}</p>
          </>
        ) : (
          "正在翻译成英文…"
        )}
      </section>
    ),
  };
}
