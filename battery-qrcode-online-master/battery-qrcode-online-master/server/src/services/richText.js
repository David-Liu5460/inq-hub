import sanitizeHtml from 'sanitize-html';
import { config } from '../config.js';
import { HttpError } from '../utils.js';
import { MAX_SECTION_IMAGES, MAX_SECTION_ITEMS, MAX_SECTION_TEXTS, normalizeSectionContent, sectionFieldSet } from '../../../shared/sectionContent.js';

/**
 * 自家资产域名：对象存储 CDN 与站点自身。图片 / 图标只允许引用这些域名或同站相对路径，
 * 否则公开页访客的访问会被第三方图床追踪，外部地址也可能被替换成任意内容。
 */
function allowedAssetHosts() {
  return new Set([config.storage?.domain, config.appUrl, config.cdnOrigin]
    .map((value) => { try { return new URL(String(value || '')).host; } catch { return null; } })
    .filter(Boolean));
}
export function isOwnAssetUrl(src) {
  const value = String(src || '').trim();
  if (!value || value.startsWith('//')) return false;
  if (value.startsWith('/')) return true;
  try {
    const { protocol, host } = new URL(value);
    return protocol === 'https:' && allowedAssetHosts().has(host);
  } catch { return false; }
}
const OWN_ASSET_MESSAGE = '图片只能使用本平台上传的图片，不支持外部图片链接；请删除外部图片后重新上传';

export const richTextFields = new Set([
  'carbonFootprintNote', 'environmentalImpact', 'wasteManagement', 'complianceStatement',
]);

/** 内容型板块（三种模式：自由编排 / 逐项输入 / 轮播图+文案）。 */
export const sectionFields = sectionFieldSet;

const alignClasses = ['ql-align-center', 'ql-align-right', 'ql-align-justify'];
const indentClasses = ['ql-indent-1', 'ql-indent-2', 'ql-indent-3'];
const contentClasses = [...alignClasses, ...indentClasses];
const colorPattern = /^#[0-9a-f]{3,8}$/i;

/**
 * 按公开页支持的排版能力清洗富文本，拒绝脚本、危险链接和任意标签。
 * @param options.externalImage 外部图片的处理：reject 抛 400 提示用户重新上传（入库路径默认）；drop 替换为空节点
 *   （翻译译文 / 输出侧兜底：不能因为一张图让整段内容失效）。
 */
export function cleanRichText(value, { externalImage = 'reject' } = {}) {
  if (value == null || value === '') return null;
  const source = String(value).trim();
  if (!source) return null;
  const cleaned = sanitizeHtml(source, {
    allowedTags: ['p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'a', 'span', 'blockquote', 'img'],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      p: ['style', 'class'], h2: ['style', 'class'], h3: ['style', 'class'], h4: ['style', 'class'],
      span: ['style'], li: ['style', 'class'], blockquote: ['style', 'class'],
      // 富文本图片：仅允许自家存储/HTTPS 地址，尺寸属性用于图文混排
      // 图片对齐标记（水平/垂直）随富文本一起保留
      img: ['src', 'alt', 'width', 'height', 'class', 'data-align', 'data-valign'],
    },
    allowedClasses: {
      p: contentClasses, h2: contentClasses, h3: contentClasses, h4: contentClasses,
      li: contentClasses, blockquote: contentClasses,
    },
    allowedStyles: {
      '*': {
        color: [colorPattern],
        'background-color': [colorPattern],
        'text-align': [/^(left|right|center|justify)$/],
        // 内联字号：列表序号/圆点需要跟随文字大小
        'font-size': [/^\d{1,3}(\.\d+)?px$/],
      },
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
      // 未上传成功的图片（base64 Data URL 或空地址）替换为空节点，避免公开页出现破图；
      // 非自家存储域名的外部图片：入库时拒绝并提示，译文 / 输出侧直接剔除
      img: (tagName, attribs) => {
        const src = String(attribs?.src || '').trim();
        // 未上传成功的图片（base64 Data URL 或空地址）替换为空节点，避免公开页出现破图
        if (!src || src.startsWith('data:')) return { tagName: 'span', attribs: {} };
        const ownPath = src.startsWith('/') && !src.startsWith('//');
        // 非自家路径又不是 http(s) 地址（javascript: 等危险协议、协议相对地址、无前导斜杠的相对地址）：直接剔除
        if (!ownPath && !/^https?:\/\//i.test(src)) return { tagName: 'span', attribs: {} };
        // 非自家存储域名的外部图片：入库时拒绝并提示，译文 / 输出侧直接剔除
        if (!ownPath && !isOwnAssetUrl(src)) {
          if (externalImage === 'reject') throw new HttpError(400, OWN_ASSET_MESSAGE);
          return { tagName: 'span', attribs: {} };
        }
        return { tagName, attribs };
      },
    },
  });
  if (Buffer.byteLength(cleaned, 'utf8') > 60000) throw new HttpError(400, '富文本内容过长，请适当精简');
  return cleaned || null;
}

/**
 * 输出侧兜底：公开页 / 预览数据下发前，对板块富文本（中文原文 + 各语言译文）再清洗一遍。
 * 入库时已经清洗过，这里补的是纵深防御：早期未清洗的历史快照、人工改库、翻译引擎被注入产出的内容，
 * 以及 SSR 首屏没有 DOMPurify（浏览器端才有）这一段空窗。就地修改并返回 product。
 */
export function sanitizeProductSections(product) {
  const clean = (container) => {
    for (const key of sectionFieldSet) {
      const section = container?.[key];
      if (!section || typeof section !== 'object') continue;
      if (typeof section.html === 'string' && section.html) {
        try { section.html = cleanRichText(section.html, { externalImage: 'drop' }) || ''; } catch { section.html = ''; }
      }
      // 轮播图片 / 逐项图标里的外部地址直接剔除
      if (Array.isArray(section.images)) section.images = section.images.filter(isOwnAssetUrl);
      if (Array.isArray(section.items)) {
        section.items = section.items.map((item) => (item?.icon?.url && !isOwnAssetUrl(item.icon.url) ? { ...item, icon: null } : item));
      }
    }
  };
  if (!product || typeof product !== 'object') return product;
  clean(product);
  for (const fields of Object.values(product.translations || {})) clean(fields);
  return product;
}

/**
 * 清洗板块内容：只接受双模式负载（对象或其 JSON 文本）。
 * 两套模式内容（逐项 items / 自由编排 html）都保留，mode 只记录用户当前选择的模式，
 * 因此来回切换模式不会丢内容。返回 JSON 字符串（两套都空为 null）。
 */
export function cleanSectionContent(value) {
  if (value == null || value === '') return null;
  let source = value;
  if (typeof source === 'string') {
    try { source = JSON.parse(source); } catch { throw new HttpError(400, '板块内容必须为 {mode,items,html,images,texts} 结构'); }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new HttpError(400, '板块内容必须为 {mode,items,html,images,texts} 结构');
  }
  if (Array.isArray(source.items) && source.items.length > MAX_SECTION_ITEMS) {
    throw new HttpError(400, `逐项内容最多 ${MAX_SECTION_ITEMS} 条`);
  }
  if (Array.isArray(source.images) && source.images.length > MAX_SECTION_IMAGES) {
    throw new HttpError(400, `轮播图片最多 ${MAX_SECTION_IMAGES} 张`);
  }
  if (Array.isArray(source.texts) && source.texts.length > MAX_SECTION_TEXTS) {
    throw new HttpError(400, `轮播文案最多 ${MAX_SECTION_TEXTS} 段`);
  }
  const payload = normalizeSectionContent(source);
  if (!payload) return null;
  // 轮播图片与逐项图标：只能引用本平台上传的图片（自家存储域名 / 同站路径）
  for (const url of payload.images) {
    if (!isOwnAssetUrl(url)) throw new HttpError(400, `轮播图片只能使用本平台上传的图片，不支持外部图片链接（${String(url).slice(0, 120)}）`);
  }
  for (const item of payload.items) {
    if (item.icon?.url && !isOwnAssetUrl(item.icon.url)) throw new HttpError(400, `逐项图标只能使用本平台上传的图片，不支持外部图片链接（${String(item.icon.url).slice(0, 120)}）`);
  }
  const html = cleanRichText(payload.html) || '';
  if (!payload.items.length && !html && !payload.images.length && !payload.texts.length) return null;
  return JSON.stringify({
    mode: payload.mode,
    items: payload.items,
    html,
    images: payload.images,
    texts: payload.texts,
    ...(payload.layout ? { layout: payload.layout } : {}),
    ...(payload.mediaFirst !== undefined ? { mediaFirst: payload.mediaFirst } : {}),
  });
}
