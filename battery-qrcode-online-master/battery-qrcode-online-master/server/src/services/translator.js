import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError, normalizeSpaces } from '../utils.js';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, LANGUAGE_OPTIONS, TRANSLATABLE_FIELDS } from '../../../shared/languages.js';
import { isAutoTranslatableField } from '../../../shared/autoTranslate.js';
import { cleanRichText } from './richText.js';
import { rebuildSectionFromTranslation, sectionFieldSet, sectionToTranslatable } from '../../../shared/sectionContent.js';
import { splitCategoryOption, CURATED_CATEGORY } from '../../../shared/productOptions.js';
import { DEMO_TRANSLATIONS } from '../../../shared/demoSeedTranslations.js';
import { createConcurrencyGate, withTranslationRequestLimit } from './translationScheduler.js';
import { hasResidualCjk, isCacheable, readTranslation, translationCacheKey, writeTranslation } from './translationCache.js';
import { logEvent, logSystem } from './auditLog.js';

const languageNames = Object.fromEntries(LANGUAGE_OPTIONS.map((item) => [item.code, `${item.label} / ${item.nativeName}`]));
const allowedLanguages = new Set(LANGUAGE_CODES);
const allowedFields = new Set(TRANSLATABLE_FIELDS);
// 阿里云机器翻译的语言代码与系统一致，仅克罗地亚语为 hbs
const aliyunLanguageOverrides = { hr: 'hbs' };
// Qwen-MT 接受 ISO 代码，但只提供书面语挪威语；爱尔兰语不在其 92 种语言里，交给兜底引擎
const qwenLanguageOverrides = { no: 'Norwegian Bokmål' };
const qwenUnsupportedLanguages = new Set(['ga']);
const targetLanguagesAll = LANGUAGE_CODES.filter((code) => code !== DEFAULT_LANGUAGE);
// 阿里云单请求上限 5000 字符，留出余量
const maxTextLength = 4500;
const errorMessages = {
  10001: '翻译服务超时', 10002: '翻译服务系统错误', 10003: '文本编码错误',
  10004: '缺少必要参数', 10005: '不支持该语言对', 10006: '语种识别失败',
  10007: '翻译失败', 10008: '单次翻译文本过长', 10009: '子账号没有权限',
  10010: '账号没有开通机器翻译服务', 10011: '子账号服务失败', 10012: '翻译服务调用失败',
  10013: '账号服务没有开通或已欠费', 10033: '语种代码错误', 19999: '翻译服务未知错误',
};

export const TRANSLATABLE_TARGETS = targetLanguagesAll;

/**
 * 单独翻译若干短文本（如译文输入框的中文占位提示）。
 * 复用现有翻译引擎与限流，只返回译文，不写入产品数据。
 */
export async function translateTexts(texts, language, request = translateWithCache) {
  const sources = (Array.isArray(texts) ? texts : [])
    .map((item) => String(item ?? '').trim()).filter((item) => item && item.length <= 200).slice(0, 100);
  if (!sources.length) return [];
  const unique = [...new Set(sources)];
  const result = await translateFields({ values: unique }, language, request);
  const translated = Array.isArray(result.fields?.values) ? result.fields.values : [];
  return sources.map((text) => translated[unique.indexOf(text)] || '');
}

/**
 * 是否配置了可用的翻译引擎（Qwen-MT 的百炼 Key，或阿里云机器翻译的 AK）。
 * 这里不走 resolveTranslateEngines：那个函数在没有任何引擎时会回退成阿里云的接口名，
 * 拿它判断会得到「永远已配置」，结果是没配密钥时也去调用，译文静默变成空字符串而不是提示未配置。
 */
export function isTranslationConfigured() {
  const { providers, qwen, accessKeyId, accessKeySecret } = config.translate;
  return (providers.includes('qwen') && Boolean(qwen.apiKey))
    || (providers.includes('aliyun') && Boolean(accessKeyId) && Boolean(accessKeySecret));
}

/** 系统语言代码转换为阿里云机器翻译语言代码。 */
export function aliyunLanguage(code) {
  return aliyunLanguageOverrides[code] || code;
}

/** 系统语言代码（含阿里云的 hbs）转换为 Qwen-MT 语言；不支持的语言返回 null。 */
export function qwenLanguage(code) {
  const system = code === 'hbs' ? 'hr' : code;
  if (qwenUnsupportedLanguages.has(system)) return null;
  return qwenLanguageOverrides[system] || system;
}

/** 是否有实际内容：字符串需非空白，数组/对象需非空。 */
export function hasContent(value) {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasContent);
  if (typeof value === 'object') return Object.values(value).some(hasContent);
  return true;
}

/**
 * 把任意结构的可翻译字段展平成 { 路径: 字符串 }，数字/布尔等非文本节点保留在模板中。
 * 例如 rawMaterials[0].name -> '锂'。
 */
export function flattenText(value, path = '', out = {}) {
  if (typeof value === 'string') {
    if (value.trim()) out[path] = value;
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => flattenText(item, `${path}[${index}]`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) flattenText(item, path ? `${path}.${key}` : key, out);
  }
  return out;
}

/** 按源结构还原翻译结果，数字等非文本节点原样保留；缺失的路径使用原文。 */
export function unflattenText(template, translated, path = '') {
  if (typeof template === 'string') return translated[path] ?? template;
  if (Array.isArray(template)) return template.map((item, index) => unflattenText(item, translated, `${path}[${index}]`));
  if (template && typeof template === 'object') {
    return Object.fromEntries(Object.entries(template).map(([key, item]) => [key, unflattenText(item, translated, path ? `${path}.${key}` : key)]));
  }
  return template;
}

export const fieldOfPath = (path) => path.split(/[.[\]]/)[0];

/** 去掉标签与多余空白后的可见文本，用于比较译文与原文是否实质一致。 */
const visibleText = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// 需要原样保留的内容：链接、邮箱、法规/证书编号、型号与数值单位。
// 纯字母的认证缩写与化学体系代号单独成支：它们后面不跟数字，生产库里曾被机翻成
// 西里尔字母 ОН38.3、或把 MSDS 展开成一句长文；大小写敏感，只命中全大写代号。
const protectedPattern = /https?:\/\/[^\s"'<>）)，。]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\bEU\)?\s?\d{4}\/\d+\b|\b(?:IEC|IEC\s?EN|EN|GB|UL|UN|JIS|ISO|KC|PSE|BSMI|BIS|EAC|RoHS|REACH|CE|MSDS|SDS|WEEE|EPR|IATA|IMO|DOT)\s?\d[\w.\-]*\b|\b(?:RoHS|REACH|MSDS|SDS|WEEE|EPR|IATA|IMO|SVHC|CE|CB|UL|FCC)\b|\b(?:Li-Ion|LFP|NMC|NCA|LMO|LMFP|LTO|LCO|LiFePO[4₄]|LiCoO[2₂]|LiMn[2₂]O[4₄])\b|\b(?:ICR|INR|IFR|IMR|LIR)\s?\d[\w.\-]*\b|\b\d+(?:[.,]\d+)?\s?(?:V|mA|mAh|Ah|Wh|kWh|kg|g|mm|cm|kPa|MPa|℃|°C|%|A|W)\b/g;

/**
 * 把编号、链接、数值单位替换为纯字母数字占位符。
 * 下划线式占位符会被机器翻译拆开（如 __KEEP0__ → _ _ KEEP0 _ _），因此只用字母数字。
 */
export function protectText(text) {
  const tokens = [];
  const masked = text.replace(protectedPattern, (match) => {
    const token = `Zq${tokens.length}qZ`;
    tokens.push(match);
    return token;
  });
  return { masked, tokens };
}

/** 还原占位符；若机器翻译改写了占位符则返回 null，交由调用方退回直译。 */
export function restoreText(text, tokens) {
  if (!tokens.length) return text;
  for (let index = 0; index < tokens.length; index += 1) {
    if (!text.includes(`Zq${index}qZ`)) return null;
  }
  let output = text;
  tokens.forEach((token, index) => {
    output = output.replace(new RegExp(`Zq${index}qZ`, 'g'), () => token);
  });
  return output;
}

/** 超长文本按自然断点切分，保证每段不超过阿里云单次请求上限。 */
export function splitText(text, limit = maxTextLength) {
  if (text.length <= limit) return [text];
  const pieces = [];
  let rest = text;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const breakMatch = window.match(/[\s\S]*[\n。！？；;.!?]/);
    const cut = breakMatch ? breakMatch[0].length : limit;
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/** 多条短文本拼成一批（换行分隔），减少请求次数；超出上限自动分多批。 */
export function buildChunks(entries, limit = maxTextLength) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const entry of entries) {
    if (current.length && size + entry.text.length + 1 > limit) {
      chunks.push(current);
      current = []; size = 0;
    }
    current.push(entry);
    size += entry.text.length + 1;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function percentEncode(value) {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%7E/g, '~');
}

/** 阿里云 RPC 风格签名：POST + 表单参数，HMAC-SHA1。 */
function signParams(params, secret) {
  const canonical = Object.keys(params).sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key])}`)
    .join('&');
  const stringToSign = `POST&${percentEncode('/')}&${percentEncode(canonical)}`;
  const signature = crypto.createHmac('sha1', `${secret}&`).update(stringToSign).digest('base64');
  return `${canonical}&${percentEncode('Signature')}=${percentEncode(signature)}`;
}

const randomNonce = () => crypto.randomBytes(16).toString('hex');

const retryableCodes = new Set([10001, 10002, 10007, 10012]);
// 账号/额度/服务级故障：该引擎短期内不必再试；参数或语种类错误只回退，不熔断
const engineFaultCodes = new Set([10001, 10002, 10010, 10012, 10013]);
const ENGINE_COOLDOWN_MS = 60 * 60 * 1000;
const engineCooldown = new Map();
// Qwen-MT 是生成式模型，输出随文本长度增长，比机器翻译慢得多，单独给更长的超时
const qwenTimeoutMs = Math.max(Number(config.translate.timeoutMs) || 0, Number(process.env.QWEN_MT_TIMEOUT_MS || 120000));

function mtError(message, retryable, engineFault = false) {
  const error = new HttpError(502, message);
  error.retryable = retryable;
  error.engineFault = engineFault;
  return error;
}

/** Qwen-MT 并发闸门：北京地域限流 60 RPM / 35000 TPM，并发过高会连续触发 429。 */
const qwenRequestGate = createConcurrencyGate(config.translate.qwen.concurrency);

/** 去掉通用大模型可能附加的代码围栏与首尾引号，只留译文本身。 */
export function stripModelWrapping(text) {
  let value = String(text || '').trim();
  const fence = value.match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/);
  if (fence) value = fence[1].trim();
  // 整体被一对英文双引号包住、内部再无双引号时才去掉（保守：中文引号与内部含引号的不动）
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"') && !value.slice(1, -1).includes('"')) value = value.slice(1, -1).trim();
  return value;
}

/**
 * 通用大模型（套餐支持的模型）的系统提示词：指定源/目标语言与保留规则。
 * 文本已由 protectText 把链接、编号、数值单位换成 Zq0qZ 这类占位符，HTML 已经过清洗。
 */
export function buildTranslateSystemPrompt({ sourceLanguage, targetLanguage, formatType, lineCount }) {
  const nameOf = (code) => {
    const item = LANGUAGE_OPTIONS.find((option) => option.code === code);
    return item ? `${item.nativeName} (${item.label})` : code;
  };
  const source = nameOf(sourceLanguage);
  const target = nameOf(targetLanguage);
  return [
    `You are a professional translator for battery product documentation and regulatory compliance texts.`,
    `Translate the user's text from ${source} into ${target}.`,
    'Output only the translation: no explanations, no notes, no quotation marks around the text, no markdown code fences.',
    'Placeholder tokens such as Zq0qZ, Zq1qZ must be copied exactly as they are and stay in the same position; they stand for links, regulation / certification numbers, model codes and numeric values with units.',
    formatType === 'html'
      ? 'The text is an HTML fragment: translate only the text nodes, keep every tag, attribute, entity and structure exactly unchanged.'
      : 'Keep numbers, units, product model numbers and chemical formulas unchanged.',
    lineCount > 1
      ? `The text has ${lineCount} separate lines. Return exactly ${lineCount} lines in the same order, one translation per line; do not merge or split lines.`
      : 'Return a single line of text with the same meaning.',
    'Use the standard terminology of the target language for battery regulations and standards (for example EU 2023/1542, UN38.3, IEC 62133).',
  ].join(' ');
}

/**
 * 调用百炼 OpenAI 兼容接口。messages 里只有一条 user 消息，译文在 choices[0].message.content。
 * Qwen-MT：源/目标语言通过专有的 translation_options 指定；
 * 通用大模型（套餐支持的模型）：用系统提示词指定语种与保留规则，temperature=0。
 */
async function requestQwen({ text, sourceLanguage, targetLanguage, formatType }) {
  const sourceLang = qwenLanguage(sourceLanguage);
  const targetLang = qwenLanguage(targetLanguage);
  if (!sourceLang || !targetLang) throw mtError('Qwen-MT 不支持该语言', false);
  const { apiKey, baseUrl, model, mode } = config.translate.qwen;
  const promptMode = mode === 'prompt';
  const body = promptMode
    ? {
      model,
      messages: [
        { role: 'system', content: buildTranslateSystemPrompt({ sourceLanguage, targetLanguage, formatType, lineCount: text.split('\n').length }) },
        { role: 'user', content: text },
      ],
      temperature: 0,
    }
    : {
      model,
      messages: [{ role: 'user', content: text }],
      translation_options: { source_lang: sourceLang, target_lang: targetLang },
    };
  let response;
  try {
    response = await qwenRequestGate.run(() => fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(qwenTimeoutMs),
    }));
  } catch {
    throw mtError('Qwen-MT 连接失败或超时，请稍后重试', true);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = String(data?.error?.code || data?.code || '');
    const message = String(data?.error?.message || data?.message || '调用失败');
    // Key 无效、欠费、未开通：账号级故障，熔断该引擎，避免每次请求都白试
    const engineFault = response.status === 401 || response.status === 403
      || /invalid.?api.?key|insufficient_quota|arrearage|unauthorized|access.?denied|not.?enabled/i.test(`${code} ${message}`);
    const error = mtError(`Qwen-MT ${message}（错误码 ${code || response.status}）`, response.status === 429 || response.status >= 500, engineFault);
    error.rateLimited = response.status === 429;
    throw error;
  }
  // 输出超过 token 上限会被截断，截断的译文不能入库，也不能进缓存
  if (data?.choices?.[0]?.finish_reason === 'length') {
    throw mtError('Qwen-MT 输出超长被截断', true);
  }
  const raw = data?.choices?.[0]?.message?.content;
  // 通用大模型偶尔会把译文包在代码围栏或引号里
  const translated = promptMode ? stripModelWrapping(raw) : (typeof raw === 'string' ? raw.trim() : '');
  if (!translated) throw mtError('Qwen-MT 未返回译文', true);
  return translated;
}

/**
 * 引擎链：默认「Qwen-MT → 阿里云通用版 → 阿里云专业版」，没配 Key 的引擎自动跳过。
 * 传入 action / fallbackAction 时只返回阿里云的引擎顺序。
 */
export function resolveTranslateEngines(action, fallbackAction) {
  const aliyun = [...new Set([action ?? config.translate.action, fallbackAction ?? config.translate.fallbackAction].filter(Boolean))];
  if (action != null || fallbackAction != null) return aliyun;
  const chain = [];
  if (config.translate.providers.includes('qwen') && config.translate.qwen.apiKey) chain.push('qwen');
  if (config.translate.providers.includes('aliyun') && config.translate.accessKeyId && config.translate.accessKeySecret) chain.push(...aliyun);
  return chain.length ? chain : aliyun;
}

/** 重置引擎熔断状态（服务重启或额度恢复后）。 */
export function clearTranslateEngineCooldown() {
  engineCooldown.clear();
}

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 按指定引擎调用一次。通用版只接受 Scene=general，沿用专业版场景值会报 10004 参数错误。 */
async function requestWithEngine(engine, { text, sourceLanguage, targetLanguage, formatType }) {
  const { endpoint, accessKeyId, accessKeySecret, scene, timeoutMs } = config.translate;
  const params = {
    AccessKeyId: accessKeyId,
    Action: engine,
    Format: 'JSON',
    FormatType: formatType,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: randomNonce(),
    SignatureVersion: '1.0',
    SourceLanguage: sourceLanguage,
    SourceText: text,
    TargetLanguage: targetLanguage,
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2018-10-12',
    Scene: engine === 'TranslateGeneral' ? 'general' : scene,
  };
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: signParams(params, accessKeySecret),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw mtError(`${engine} 连接失败或超时，请稍后重试`, true, true);
  }
  let data;
  try { data = await response.json(); } catch { throw mtError(`${engine} 返回异常：${response.status}`, true, true); }
  const code = Number(data.Code);
  if (code !== 200) {
    const reason = errorMessages[code] || data.Message || '翻译失败';
    throw mtError(`${reason}（${engine} 错误码 ${code || response.status}）`, retryableCodes.has(code), engineFaultCodes.has(code));
  }
  const translated = data?.Data?.Translated;
  if (typeof translated !== 'string') throw mtError(`${engine} 未返回译文`, true, true);
  return translated;
}

/**
 * 单次翻译调用：按优先级依次尝试引擎，失败自动回退。
 * 欠费、未开通、服务异常等账号级故障会熔断该引擎 1 小时，避免每次请求都白试一次。
 */
export async function requestOnce(payload, engines = resolveTranslateEngines(), stats = null) {
  let lastError;
  for (const engine of engines) {
    if ((engineCooldown.get(engine) || 0) > Date.now()) continue;
    try {
      const translated = engine === 'qwen' ? await requestQwen(payload) : await requestWithEngine(engine, payload);
      payload.usedEngine = engine;
      return translated;
    } catch (error) {
      lastError = error;
      if (stats && stats.engineErrors.length < 20) stats.engineErrors.push({ engine, reason: error.message || String(error) });
      if (error.engineFault) {
        engineCooldown.set(engine, Date.now() + ENGINE_COOLDOWN_MS);
        logSystem('WARN', `翻译引擎 ${engine} 暂不可用，1 小时内改用其它引擎`, { engine, reason: error.message || String(error), cooldownMinutes: ENGINE_COOLDOWN_MS / 60000 });
      }
    }
  }
  throw lastError || mtError('翻译服务不可用', true, true);
}

const maxAttempts = 4;
const maxRateLimitAttempts = 6;

/**
 * 带重试的调用入口：仅对超时/服务类错误码重试，语种或参数错误直接失败。
 * 小语种偶发返回 10007，重试可显著降低失败率；富文本不能退回 text 格式，否则标签会被译坏。
 * 触发限流（429）时等待更久、多试几次：百炼按分钟统计 token 用量，要等窗口过去。
 */
async function requestWithRetry(payload, stats = null) {
  let lastError;
  let attempts = maxAttempts;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try { return await withTranslationRequestLimit(() => requestOnce(payload, undefined, stats)); } catch (error) {
      lastError = error;
      if (error.rateLimited) attempts = maxRateLimitAttempts;
      if (!error.retryable || attempt >= attempts) break;
      await delay((error.rateLimited ? 5000 : 400) * attempt);
    }
  }
  throw lastError;
}

/**
 * 一次翻译任务的调用统计：缓存命中多少、真实调用了哪些引擎、发了多少字、引擎报了什么错。
 * 写进日志后可以回看「这次翻译为什么没出结果」，而不用逐条记录每一次引擎请求。
 */
export function createTranslationStats() {
  return { cacheHits: 0, engineCalls: {}, chars: 0, engineErrors: [] };
}

// 引擎偶发把个别中文词原样留在译文里，再试几次通常就能拿到完整译文
const residualRetries = 2;

/**
 * 翻译入口：先查跨产品缓存，命中直接返回；未命中才调用引擎链，成功后写回缓存。
 * 限流闸门只包住真实请求，缓存命中不占并发名额。
 * 译文残留中文的缓存行视为未命中（见 hasResidualCjk），引擎返回残留中文的结果时再试，仍残留则不写缓存。
 */
async function translateWithCache(payload, stats = null) {
  const cacheable = isCacheable(payload.text);
  const cacheKey = cacheable ? translationCacheKey(payload) : null;
  let staleHit = false;
  if (cacheKey) {
    const hit = await readTranslation(cacheKey);
    if (hit && !hasResidualCjk(payload.targetLanguage, hit)) {
      if (stats) stats.cacheHits += 1;
      return hit;
    }
    // 命中了残留中文的旧行：本次拿到干净译文后要把它覆盖掉
    if (hit) staleHit = true;
  }
  let translated = await requestWithRetry(payload, stats);
  for (let attempt = 0; attempt < residualRetries && hasResidualCjk(payload.targetLanguage, translated); attempt += 1) {
    const again = await requestWithRetry(payload, stats);
    if (!hasResidualCjk(payload.targetLanguage, again)) { translated = again; break; }
    translated = again;
  }
  if (stats) {
    const engine = payload.usedEngine || 'unknown';
    stats.engineCalls[engine] = (stats.engineCalls[engine] || 0) + 1;
    stats.chars += payload.text.length;
  }
  // 残留中文的结果不入缓存：它会被判定为未译出，入缓存后每次重翻都拿到同一份坏译文
  if (cacheKey && !hasResidualCjk(payload.targetLanguage, translated)) {
    await writeTranslation({
      cacheKey, text: payload.text, translated, provider: payload.usedEngine || 'unknown',
      sourceLanguage: payload.sourceLanguage, targetLanguage: payload.targetLanguage,
    }, { replace: staleHit });
  }
  return translated;
}
// Qwen-MT 优先时按它的单次文本上限切块
translateWithCache.limit = () => (resolveTranslateEngines()[0] === 'qwen' ? config.translate.qwen.maxTextLength : maxTextLength);

/**
 * 内置电池类别的固定译法（不调用引擎）：英文取英文部分；预置示例用到的类别沿用示例页的人工译文
 * （格式「本族语 / English」）。原文不是内置类别、或该类别没有固定译文时返回 null。
 */
export function curatedCategoryTranslation(text, language) {
  const option = splitCategoryOption(text);
  if (!option) return null;
  if (language === 'en') return option.en;
  return text.trim() === CURATED_CATEGORY ? (DEMO_TRANSLATIONS[language]?.category || null) : null;
}

/** 翻译一种语言：返回与源结构一致的字段对象，以及未能翻译的路径说明。 */
export async function translateFields(fields, language, request = translateWithCache) {
  // 板块负载先转换成可翻译结构：{ html: 字符串, items: 字符串数组 }，两套内容都翻译
  const prepared = {};
  for (const [key, value] of Object.entries(fields)) {
    prepared[key] = sectionFieldSet.has(key) ? sectionToTranslatable(value) : value;
  }
  const flat = flattenText(prepared);
  // 比例、化学式等共享字段按中文主数据原样保留，机器翻译不得改写
  for (const path of Object.keys(flat)) {
    if (/\.(?:percentage|formula)$/.test(path)) delete flat[path];
  }
  const entries = Object.entries(flat);
  if (!entries.length) return { fields: {}, failed: [] };
  const target = aliyunLanguage(language);
  // 单批文本上限：Qwen-MT 优先时用它更小的上限（输出 token 随文本增长，过长会超限、超时）
  const chunkLimit = (typeof request.limit === 'function' ? request.limit() : null) || maxTextLength;
  const translated = {};
  const failed = [];
  const call = (text, formatType) => request({ text, sourceLanguage: aliyunLanguage(DEFAULT_LANGUAGE), targetLanguage: target, formatType });
  const label = languageNames[language] || language;

  const translateOne = async (path, text, formatType, isRichText) => {
    const pieces = await Promise.all(splitText(text, chunkLimit).map(async (piece) => {
      const { masked, tokens } = protectText(piece);
      const raw = await call(masked, formatType);
      const restored = restoreText(raw, tokens);
      // 占位符被机器翻译改写时，退回不做保护的直译，避免误删编号
      return restored ?? (tokens.length ? await call(piece, formatType) : raw);
    }));
    const joined = pieces.join('');
    // 富文本译文必须经过清洗；清洗后为空（内容全是不允许的标签）或超长抛错时留空走失败回退，绝不回退未清洗的原文
    let cleaned = joined;
    if (isRichText) {
      try { cleaned = cleanRichText(joined, { externalImage: 'drop' }) || ''; } catch { cleaned = ''; }
    }
    // 机器翻译会输出不换行空格（U+00A0），会让整段文字无法断行并溢出区块
    translated[path] = normalizeSpaces(cleaned);
    return translated[path];
  };

  // 板块自由编排内容（*.html）按 html 翻译；逐项文本与其余纯文本按批翻译
  const isHtmlPath = (path) => sectionFieldSet.has(fieldOfPath(path)) && path.endsWith('.html');
  const htmlEntries = entries.filter(([path]) => isHtmlPath(path));
  const plainEntries = entries.filter(([path]) => !isHtmlPath(path));

  // 富文本逐条翻译并交给阿里云按 html 处理，保证标签结构不被破坏
  for (const [path, text] of htmlEntries) {
    try { await translateOne(path, text, 'html', true); } catch (error) {
      failed.push(`${label} · ${path}：${error.message || '翻译失败'}`);
      translated[path] = ''; // 失败留空，公开页按「英文 → 中文」回退，避免误存未翻译内容
    }
  }

  // 内置电池类别是「中文 / English」双语写法：整串交给机器翻译会把英文再翻一遍
  // （英文页显示成「Portable battery/Portable battery」）。优先用固定译文；没有的语言只翻译中文部分，
  // 再拼回英文部分，保持「本族语 / English」的展示约定。
  const categoryEntries = plainEntries.filter(([, text]) => splitCategoryOption(text));
  const textEntries = plainEntries.filter(([, text]) => !splitCategoryOption(text));
  for (const [path, text] of categoryEntries) {
    const { zh, en } = splitCategoryOption(text);
    const curated = curatedCategoryTranslation(text, language);
    try {
      translated[path] = curated || `${await translateOne(path, zh, 'text', false)} / ${en}`;
    } catch (error) {
      failed.push(`${label} · ${path}：${error.message || '翻译失败'}`);
      translated[path] = ''; // 失败留空，公开页按「英文 → 中文」回退
    }
  }

  // 纯文本按批合并（换行分隔）后翻译，行数不一致时逐条重试
  for (const chunk of buildChunks(textEntries.map(([path, text]) => ({ path, text })), chunkLimit)) {
    try {
      const joined = chunk.map((item) => item.text).join('\n');
      const { masked, tokens } = protectText(joined);
      const restored = restoreText(await call(masked, 'text'), tokens);
      const lines = restored == null ? [] : restored.split('\n');
      if (lines.length === chunk.length) {
        chunk.forEach((item, index) => { translated[item.path] = normalizeSpaces(lines[index].trim()); });
        continue;
      }
    } catch { /* 落到逐条重试 */ }
    for (const item of chunk) {
      try { await translateOne(item.path, item.text, 'text', false); } catch (error) {
        failed.push(`${label} · ${item.path}：${error.message || '翻译失败'}`);
        translated[item.path] = '';
      }
    }
  }
  const preparedResult = unflattenText(prepared, translated);
  // 板块负载还原：html 重新清洗，list 回填文本并保留图标；两套内容都保留，模式沿用原文
  const result = {};
  for (const [key, value] of Object.entries(preparedResult)) {
    result[key] = sectionFieldSet.has(key) ? rebuildSectionFromTranslation(fields[key], value, cleanRichText) : value;
  }
  // 译文与原文一致的条目：型号/编号/认证代码/数值等受保护内容，按规则不翻译。
  // 按字段聚合，区分「整个字段都没译」与「字段内部分条目没译」，避免把已翻译的字段整体标成未译。
  const unchangedPaths = [];
  const totalByKey = new Map();
  for (const [path, text] of entries) {
    const key = fieldOfPath(path);
    totalByKey.set(key, (totalByKey.get(key) || 0) + 1);
    const output = translated[path];
    if (typeof output !== 'string' || !output.trim()) continue;
    if (visibleText(output) === visibleText(text)) unchangedPaths.push({ path, text });
  }
  const unchanged = [];
  const grouped = new Map();
  for (const item of unchangedPaths) {
    const key = fieldOfPath(item.path);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
  }
  for (const [key, items] of grouped) {
    const total = totalByKey.get(key) || items.length;
    unchanged.push({
      key,
      total,
      unchangedCount: items.length,
      // 整个字段都没有可翻译内容（例如整字段都是认证代码）
      fully: items.length >= total,
      // 样本用于向用户说明被保留的内容；html 片段（含标签）对用户无意义，过滤掉
      samples: items.map((item) => item.text.slice(0, 40)).filter((text) => text && !text.includes('<')).slice(0, 3),
    });
  }
  return { fields: result, failed, unchanged, count: Object.values(translated).filter((value) => value !== '').length };
}

async function mapWithConcurrency(items, limit, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index]);
    }
  });
  await Promise.all(runners);
}

/**
 * 校验入参并算出真正需要翻译的语言任务（用于配额统计与进度分母）。
 * 选择「仅补充空白字段」时，已填满的语言不计入，也不占用配额。
 */
export function buildTranslatePlan({ fields, targetLanguages, existing, overwrite = false }) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new HttpError(400, '缺少待翻译的中文内容');
  const source = {};
  for (const [key, value] of Object.entries(fields)) {
    if (allowedFields.has(key) && hasContent(value) && isAutoTranslatableField(key, value)) source[key] = value;
  }
  if (!Object.keys(source).length) throw new HttpError(400, '请先填写中文内容再执行自动翻译');
  const requested = Array.isArray(targetLanguages) && targetLanguages.length ? targetLanguages : targetLanguagesAll;
  const languages = [...new Set(requested.filter((code) => code !== DEFAULT_LANGUAGE))];
  for (const code of languages) if (!allowedLanguages.has(code)) throw new HttpError(400, `不支持的语言代码：${code}`);
  if (languages.length > targetLanguagesAll.length) throw new HttpError(400, '目标语言数量超出范围');

  const tasks = [];
  const skipped = [];
  for (const language of languages) {
    const current = existing && typeof existing === 'object' ? existing[language] : null;
    const subset = {};
    for (const [key, value] of Object.entries(source)) {
      if (!overwrite && hasContent(current?.[key])) { skipped.push({ language, key }); continue; }
      subset[key] = value;
    }
    if (Object.keys(subset).length) tasks.push({ language, fields: subset });
  }
  return { tasks, source, skipped };
}

/**
 * 以中文主数据为源，批量翻译到指定语言。只返回新增/覆盖的 translations，不写数据库。
 * 单语言失败不影响其他语言，失败原因汇总到 warnings。
 */
export async function translateProductFields({ fields, targetLanguages, existing, overwrite = false, attachments, request, onProgress }) {
  if (!request && !isTranslationConfigured()) {
    throw new HttpError(503, '自动翻译服务未配置，请联系管理员设置 DASHSCOPE_API_KEY（Qwen-MT）或 ALIYUN_MT_ACCESS_KEY_ID 与 ALIYUN_MT_ACCESS_KEY_SECRET（阿里云机器翻译）');
  }
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  let tasks = [];
  let source = {};
  let skipped = [];
  try {
    ({ tasks, source, skipped } = buildTranslatePlan({ fields, targetLanguages, existing, overwrite }));
  } catch (error) {
    // 仅翻译附件展示名时，产品字段为空不应报错
    if (!hasAttachments) throw error;
  }
  // 未自定义 request 时统计真实的引擎调用（缓存命中 / 引擎 / 字数），结束后写一条日志留痕；分块上限沿用 translateWithCache.limit
  const stats = request ? null : createTranslationStats();
  const call = request || Object.assign((payload) => translateWithCache(payload, stats), { limit: translateWithCache.limit });

  const total = tasks.length;
  let done = 0;
  onProgress?.({ done: 0, total, language: null });
  const translations = {};
  const warnings = [];
  // 未译内容由源文本与保护规则决定，与目标语言无关，这里按字段合并，避免同一提示按语言重复出现
  const unchangedMap = new Map();
  await mapWithConcurrency(tasks, config.translate.concurrency, async ({ language, fields: subset }) => {
    try {
      const result = await translateFields(subset, language, call);
      if (result.count > 0) translations[language] = result.fields;
      for (const item of result.unchanged || []) {
        const prev = unchangedMap.get(item.key);
        if (!prev) {
          unchangedMap.set(item.key, { ...item, languages: [language] });
          continue;
        }
        prev.total = Math.max(prev.total, item.total);
        prev.unchangedCount = Math.max(prev.unchangedCount, item.unchangedCount);
        prev.fully = prev.fully && item.fully;
        if (!prev.languages.includes(language)) prev.languages.push(language);
      }
      warnings.push(...result.failed);
    } catch (error) {
      warnings.push(`${languageNames[language]}：${error.message || '翻译失败'}`);
    } finally {
      done += 1;
      onProgress?.({ done, total, language });
    }
  });
  const unchanged = [...unchangedMap.values()];

  // 附件公开展示名：目前仅提供英文译文
  const attachmentTranslations = {};
  const requested = Array.isArray(targetLanguages) && targetLanguages.length ? targetLanguages : targetLanguagesAll;
  if (hasAttachments && requested.includes('en')) {
    const result = await translateAttachmentNames({ attachments, language: 'en', request: call });
    if (Object.keys(result.names).length) attachmentTranslations.en = result.names;
    warnings.push(...result.failed);
  }
  // 引擎调用留痕：这次任务翻哪些语言 / 板块、缓存命中多少、真实调用了哪些引擎、发了多少字、哪里失败
  if (stats) {
    logEvent('translation.run', '机器翻译调用统计', {
      languages: tasks.map((task) => task.language), fields: Object.keys(source), overwrite: Boolean(overwrite),
      cacheHits: stats.cacheHits, engineCalls: stats.engineCalls, chars: stats.chars,
      skipped: skipped.length, engineErrors: stats.engineErrors, failed: warnings.slice(0, 10), unchanged: unchanged.map((item) => item.key),
    }, null, warnings.length ? 'WARN' : 'INFO');
  }
  return { translations, warnings, count: Object.keys(translations).length, attachmentTranslations, skipped, unchanged };
}

/**
 * 翻译附件公开展示名：按附件 ID 归位，当前仅用于英文语种。
 */
export async function translateAttachmentNames({ attachments, language = 'en', request }) {
  const call = request || translateWithCache;
  const list = (Array.isArray(attachments) ? attachments : [])
    .map((item) => {
      const text = String(item?.displayName || '').trim();
      // 文件扩展名不参与翻译，译后原样拼回
      const matched = text.match(/^(.*?)(\.[A-Za-z0-9]{1,8})$/);
      return { id: Number(item?.id), stem: matched ? matched[1].trim() : text, ext: matched ? matched[2] : '' };
    })
    .filter((item) => Number.isSafeInteger(item.id) && item.id > 0 && item.stem);
  if (!list.length) return { names: {}, failed: [] };
  const names = {};
  const failed = [];
  await mapWithConcurrency(list, config.translate.concurrency, async (item) => {
    try {
      const result = await translateFields({ displayName: item.stem }, language, call);
      const value = result.fields?.displayName;
      if (value) names[item.id] = `${value}${item.ext}`;
      failed.push(...result.failed);
    } catch (error) {
      failed.push(`${languageNames[language]} · 附件 ${item.id}：${error.message || '翻译失败'}`);
    }
  });
  return { names, failed };
}
