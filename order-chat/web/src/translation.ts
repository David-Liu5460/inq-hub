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
function useModel(sourceLanguage: string, targetLanguage: string) {
  const key = sourceLanguage + "-" + targetLanguage;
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

export function useTranslation(
  source: string,
  language: Language,
  read: boolean,
  composing: boolean,
) {
  const model = useModel(read ? language : "zh", read ? "zh" : language);
  const text = source.trim();
  const revision = JSON.stringify([model.key, text]);
  const [retry, again] = useState(0);
  const [answer, put] = useState({ revision: "", text: "", failed: false });
  const { engine } = model;
  useEffect(() => {
    if (!text || composing || !engine) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const value = await engine.translate(text, { signal: ctrl.signal });
        if (!value.trim()) throw Error();
        if (!ctrl.signal.aborted)
          put({ revision, text: value.trim(), failed: false });
      } catch {
        if (!ctrl.signal.aborted) put({ revision, text: "", failed: true });
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [revision, engine, composing, retry]);
  const current = answer.revision === revision && !composing && !!text;
  return {
    model,
    translation: current ? answer.text : "",
    failed: current && answer.failed,
    retry() {
      put({ revision: "", text: "", failed: false });
      again((x) => x + 1);
    },
  };
}
