import { useState } from "react";
import {
  ArrowRightLeft,
  Check,
  Copy,
  Languages,
  MonitorCheck,
  Cloud,
  Download,
  Trash2,
} from "lucide-react";
import { useDesk } from "./ui";
import { languages, useTranslation, type Language } from "./translation";
import "./whatsapp.css";

const phrases = [
  ["询问数量", "请问您需要多少件？", "How many units do you need?"],
  [
    "确认样品",
    "我们可以提供样品。请问您想看哪款产品？",
    "We can provide samples. Which product would you like to see?",
  ],
  [
    "确认交期",
    "我会确认交货时间，稍后回复您。",
    "I'll check the delivery date and get back to you shortly.",
  ],
  [
    "准备报价",
    "请提供产品型号、数量和收货国家，以便我们为您报价。",
    "Please share the product model, quantity and destination country so we can prepare a quote.",
  ],
];
type Props = {
  initial?: string;
  incoming?: boolean;
  insert?: (text: string) => void;
};
export function TranslateEditor({
  initial = "",
  incoming = false,
  insert,
}: Props) {
  const { toast } = useDesk();
  const [lang, L] = useState<Language>("en"),
    [read, R] = useState(incoming),
    [cloud, setCloud] = useState(true),
    [detect, setDetect] = useState(true),
    [text, T] = useState(initial),
    [composing, C] = useState(false),
    [edited, E] = useState<string>(),
    [preset, P] = useState(""),
    [copied, K] = useState("");
  const { model, translation, problem, label, retry } = useTranslation(
    preset ? "" : text,
    lang,
    read,
    composing,
    cloud,
    detect,
  );
  const out = edited ?? (composing ? "" : preset || translation);
  const target = read ? "中文" : languages[lang];
  function reset(value: string) {
    T(value);
    E(undefined);
    P("");
    K("");
  }
  function flip() {
    R(!read);
    reset(out || text);
  }
  const usable = !!out.trim() && !composing;
  const needs =
    !cloud && (model.stage === "install" || model.stage === "failed");
  const status = preset
    ? "中英常用语"
    : cloud
      ? problem ||
        label ||
        (text.trim() && !composing ? "正在翻译…" : "输入后自动翻译")
      : {
          checking: "正在检查语言包…",
          install: "首次使用此语种需下载语言包。",
          failed: "语言包未加载，请检查网络后重试。",
          loading:
            "正在加载语言包" +
            (model.progress === undefined ? "…" : " " + model.progress + "%"),
          unsupported:
            "此浏览器或语种不支持本机翻译。请使用新版桌面 Chrome，或改用英语常用语。",
          ready: problem
            ? problem
            : text.trim() && !translation && !composing
              ? "翻译中…"
              : "本机自动翻译已开启",
        }[model.stage];
  async function copy() {
    try {
      await navigator.clipboard.writeText(out.trim());
      K(out);
      toast("已复制译文");
    } catch {
      toast("请选中译文手动复制");
    }
  }
  return (
    <div className={"wa-editor" + (insert || incoming ? " wa-compact" : "")}>
      <div className="wa-modes">
        <div role="group" aria-label="翻译方式">
          {[true, false].map((remote) => (
            <button
              type="button"
              key={String(remote)}
              aria-pressed={remote === cloud}
              onClick={() => {
                if (remote !== cloud) {
                  setCloud(remote);
                  reset(text);
                }
              }}
            >
              {remote ? <Cloud size={15} /> : <MonitorCheck size={15} />}
              {remote ? "云端翻译" : "本机翻译"}
            </button>
          ))}
        </div>
        <small>
          {cloud
            ? "仅将翻译框内的文本提交至阿里云，可能产生费用"
            : "使用浏览器语言包，原文不提交至翻译服务"}
        </small>
      </div>
      <div className="wa-direction">
        <span className="wa-flow">
          <Languages size={18} />
          {read
            ? cloud && detect
              ? "自动识别"
              : languages[lang]
            : "中文"} → {target}
        </span>
        <button
          type="button"
          className="wa-swap"
          onClick={flip}
          title="交换翻译方向"
        >
          <ArrowRightLeft size={15} />
          {read ? "写回复" : "读来信"}
        </button>
        <select
          value={read && cloud && detect ? "auto" : lang}
          aria-label="外语语种"
          onChange={(e) => {
            if (read && cloud) setDetect(e.target.value === "auto");
            if (e.target.value !== "auto") L(e.target.value as Language);
            reset(text);
          }}
        >
          {read && cloud && <option value="auto">自动识别</option>}
          {Object.entries(languages).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <div className="wa-panes">
        <div>
          <div className="wa-label">
            <b>{read ? "客户原文" : "中文原文"}</b>
            <span>{text.length} / 4000</span>
            <button
              type="button"
              title="清空原文"
              disabled={!text}
              onClick={() => reset("")}
            >
              <Trash2 size={15} />
            </button>
          </div>
          <textarea
            aria-label="翻译原文"
            dir="auto"
            maxLength={4000}
            placeholder={
              read ? "粘贴客户的外语消息…" : "输入中文，停顿后自动翻译…"
            }
            value={text}
            onCompositionStart={() => C(true)}
            onCompositionEnd={() => C(false)}
            onChange={(e) => reset(e.target.value)}
          />
        </div>
        <div>
          <div className="wa-label">
            <b>{target}译文</b>
            <span>{usable ? "可编辑" : ""}</span>
            <button
              className="wa-inline"
              type="button"
              disabled={!usable}
              onClick={copy}
            >
              {copied && copied === out ? (
                <Check size={15} />
              ) : (
                <Copy size={15} />
              )}
              复制译文
            </button>
          </div>
          <textarea
            aria-label="译文"
            dir="auto"
            value={out}
            readOnly={!translation && !preset}
            onChange={(e) => {
              E(e.target.value);
              K("");
            }}
            placeholder="译文会显示在这里，请核对后再使用。"
          />
        </div>
      </div>
      <div className="wa-status" role="status">
        {cloud ? <Cloud size={16} /> : <MonitorCheck size={16} />}
        {status}
        {!preset && needs && (
          <button type="button" className="wa-inline" onClick={model.install}>
            <Download size={15} />
            {model.stage === "install" ? "启用本机翻译" : "重新加载"}
          </button>
        )}
        {problem && (
          <button type="button" className="wa-inline" onClick={retry}>
            重新翻译
          </button>
        )}
      </div>
      {!read && lang === "en" && (
        <div className="wa-examples">
          <span>常用语</span>
          {phrases.map(([label, zh, en]) => (
            <button
              type="button"
              key={label}
              onClick={() => {
                reset(zh);
                P(en);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {insert && !read && (
        <button
          type="button"
          disabled={!usable || out.length > 4000}
          className="primary"
          onClick={() => insert(out)}
        >
          填入回复框
        </button>
      )}
    </div>
  );
}
