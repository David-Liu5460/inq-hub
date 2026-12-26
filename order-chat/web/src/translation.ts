import { request } from "./live";
import { useEffect, useState } from "react";

export const languages = {
  en: "英语",
  es: "西班牙语",
  fr: "法语",
  de: "德语",
  pt: "葡萄牙语",
  ar: "阿拉伯语",
  ru: "俄语",
  ja: "日语",
  ko: "韩语",
  id: "印尼语",
  vi: "越南语",
  th: "泰语",
  it: "意大利语",
  tr: "土耳其语",
};
export type Language = keyof typeof languages;
type Pair = { sourceLanguage: string; targetLanguage: string };
type Engine = {
  translate(text: string, options: { signal: AbortSignal }): Promise<string>;
  destroy(): void;
};
type TranslatorAPI = {
  availability(
    pair: Pair,
  ): Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  create(
    options: Pair & {
      signal: AbortSignal;
      monitor: (progress: EventTarget) => void;
    },
  ): Promise<Engine>;
};
type Stage =
  "checking" | "install" | "loading" | "ready" | "failed" | "unsupported";
type Model = { key: string; stage: Stage; progress?: number; engine?: Engine };
const native = (
  globalThis as typeof globalThis & { Translator?: TranslatorAPI }
).Translator;

// The language pack belongs to the browser. Keep one translator per open editor.
function useModel(
  sourceLanguage: string,
  targetLanguage: string,
  local: boolean,
) {
  const key =
    (local ? "local" : "cloud") + sourceLanguage + "-" + targetLanguage;
  const [model, set] = useState<Model>({ key, stage: "checking" });
  const [lifetime, change] = useState<AbortController>();
  function create(ctrl: AbortController) {
    if (!native || ctrl.signal.aborted) return;
    set({ key, stage: "loading" });
    void native
      .create({
        sourceLanguage,
        targetLanguage,
        signal: ctrl.signal,
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => {
            if (!ctrl.signal.aborted)
              set((prev) =>
                prev.stage === "loading" && prev.key === key
                  ? {
                      ...prev,
                      progress: Math.round(100 * (e as ProgressEvent).loaded),
                    }
                  : prev,
              );
          });
        },
      })
      .then((engine) => {
        if (ctrl.signal.aborted) {
          engine.destroy();
          return;
        }
        ctrl.signal.addEventListener("abort", () => engine.destroy(), {
          once: true,
        });
        set({ key, stage: "ready", engine });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set({ key, stage: "failed" });
      });
  }
  useEffect(() => {
    if (!local) return;
    const ctrl = new AbortController();
    change(ctrl);
    set({ key, stage: "checking" });
    if (!native) set({ key, stage: "unsupported" });
    else
      void native
        .availability({ sourceLanguage, targetLanguage })
        .then((v) => {
          if (ctrl.signal.aborted) return;
          if (v === "available") create(ctrl);
          else
            set({
              key,
              stage: v === "unavailable" ? "unsupported" : "install",
            });
        })
        .catch(() => {
          if (!ctrl.signal.aborted) set({ key, stage: "failed" });
        });
    return () => ctrl.abort();
  }, [key]);
  const current: Model = model.key === key ? model : { key, stage: "checking" };
  return {
    ...current,
    install: () => {
      if (lifetime && current.stage !== "loading") create(lifetime);
    },
  };
}

const engines: Record<string, string> = {
  qwen: "通义千问",
  TranslateGeneral: "阿里云通用翻译",
  Translate: "阿里云专业翻译",
};
export function useTranslation(
  source: string,
  language: Language,
  read: boolean,
  composing: boolean,
  cloud: boolean,
  detect: boolean,
) {
  const from = read ? (cloud && detect ? "auto" : language) : "zh";
  const to = read ? "zh" : language;
  const model = useModel(from, to, !cloud);
  const text = source.trim();
  const revision = JSON.stringify([model.key, text]);
  const [retry, again] = useState(0);
  const [answer, put] = useState({
    revision: "",
    text: "",
    problem: "",
    label: "",
  });
  const { engine } = model;
  useEffect(() => {
    if (!text || composing || (!cloud && !engine)) return;
    const ctrl = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          let value = "",
            label = "";
          if (cloud) {
            const result = await request(
              "translate",
              { Text: text, Source: from, Target: to },
              ctrl.signal,
            );
            value = result.Text;
            label =
              (engines[result.Provider] || "云端翻译") +
              (result.Cached ? " · 缓存" : "");
          } else if (engine) {
            value = await engine.translate(text, { signal: ctrl.signal });
          }
          if (!value.trim()) throw Error();
          if (!ctrl.signal.aborted)
            put({ revision, text: value.trim(), problem: "", label });
        } catch (e) {
          if (!ctrl.signal.aborted)
            put({
              revision,
              text: "",
              problem:
                e instanceof Error && "status" in e
                  ? e.message
                  : "翻译失败，请检查网络后重试",
              label: "",
            });
        }
      },
      cloud ? 650 : 450,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [revision, engine, composing, retry, cloud, text, from, to]);
  const current = answer.revision === revision && !composing && !!text;
  return {
    model,
    translation: current ? answer.text : "",
    problem: current ? answer.problem : "",
    label: current ? answer.label : "",
    retry() {
      put({ revision: "", text: "", problem: "", label: "" });
      again((x) => x + 1);
    },
  };
}
