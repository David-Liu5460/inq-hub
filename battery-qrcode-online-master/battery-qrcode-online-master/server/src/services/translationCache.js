// 跨产品翻译缓存：同一段中文翻成同一种语言只调用一次翻译引擎。
// 键 = sha256(源语言 | 目标语言 | 文本格式 | 原文)，与使用哪个引擎无关；只缓存调用成功的结果。
// 表不存在（迁移未执行）时自动关闭缓存，不影响翻译本身。
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';
import { logSystem } from './auditLog.js';

// 过长的文本（接近单次请求上限）基本不会重复，不值得占存储
const MAX_SOURCE_CHARS = 6000;
// MySQL 错误码：表不存在
const ER_NO_SUCH_TABLE = 1146;

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
// 日语译文本身就含汉字，不能用「含中文」判断译文是否残留原文
const cjkTargetLanguages = new Set(['ja']);

/**
 * 译文里是否残留中文原文。源语言是中文、目标语言非日语时，译文含汉字说明引擎把个别词原样留在了译文里
 * （线上出现过「d'échauffement异常 de la batterie」这种半译结果）。这种结果不是有效译文：
 * 不能当缓存命中，也不应写进缓存，否则每次重翻都拿到同一份坏译文。
 */
export function hasResidualCjk(targetLanguage, text) {
  if (cjkTargetLanguages.has(targetLanguage)) return false;
  return typeof text === 'string' && CJK_RE.test(text);
}

let available = config.translate.cache;
let warned = false;

export function translationCacheKey({ text, sourceLanguage, targetLanguage, formatType }) {
  return crypto.createHash('sha256')
    .update(`${sourceLanguage}\n${targetLanguage}\n${formatType}\n${text}`)
    .digest('hex');
}

function disable(error) {
  available = false;
  if (!warned) {
    warned = true;
    logSystem('WARN', '翻译缓存不可用，本次运行不再读写缓存（每次翻译都会真实调用引擎）', { error: error?.message || String(error) });
  }
}

export function isCacheable(text) {
  return available && typeof text === 'string' && text.length > 0 && text.length <= MAX_SOURCE_CHARS;
}

/** 命中返回译文，未命中或缓存不可用返回 null。 */
export async function readTranslation(cacheKey) {
  if (!available) return null;
  try {
    const rows = await query('SELECT translated_text FROM translation_cache WHERE cache_key=?', [cacheKey]);
    const hit = rows[0]?.translated_text;
    return typeof hit === 'string' && hit ? hit : null;
  } catch (error) {
    if (error?.errno === ER_NO_SUCH_TABLE) disable(error);
    return null;
  }
}

/**
 * 写入缓存；并发下同键重复写入由 INSERT IGNORE 吸收。失败只记日志，不影响翻译结果。
 * replace=true 时覆盖同键旧记录：用于替换之前被判定「残留中文」而作废的缓存行（读路径已不再命中它们）。
 */
export async function writeTranslation(entry, { replace = false } = {}) {
  if (!available) return;
  try {
    await query(
      `${replace ? 'REPLACE' : 'INSERT IGNORE'} INTO translation_cache(cache_key,source_language,target_language,source_chars,translated_text,provider) VALUES(?,?,?,?,?,?)`,
      [entry.cacheKey, entry.sourceLanguage, entry.targetLanguage, entry.text.length, entry.translated, entry.provider]);
  } catch (error) {
    if (error?.errno === ER_NO_SUCH_TABLE) disable(error);
    else logSystem('WARN', '翻译缓存写入失败', { cacheKey: entry.cacheKey, error: error?.message || String(error) });
  }
}
