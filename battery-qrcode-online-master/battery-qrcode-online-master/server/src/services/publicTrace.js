import { query, transaction } from '../db.js';
import { serializeProduct } from './products.js';
import { applyTraceDimension } from './traceDimension.js';
import { HttpError, clientIp, parseJson } from '../utils.js';
import { resolveIpGeo } from './ipGeo.js';
import { previewAttachmentUrls, publicAttachmentUrls } from './previewLinks.js';
import { normalizeTheme, normalizeThemeConfig } from '../../../shared/traceThemes.js';
import { normalizeSectionOrder } from '../../../shared/sectionOrder.js';
import { LANGUAGE_CODES, PUBLIC_DEFAULT_LANGUAGES } from '../../../shared/languages.js';
import { normalizeWebsiteUrl } from '../../../shared/websiteUrl.js';
import { FIELD_STATUS, fieldCoverage, filterProductByVisibility, VISIBILITY } from '../../../shared/passportFields.js';
import { CARBON_METHODOLOGIES, evaluateRecycledTargets } from '../../../shared/carbonFootprint.js';
import { publicVerificationSummary, sortVerifications, verificationStatus, VERIFICATION_STATUS } from '../../../shared/verifications.js';
import { SUBSCRIPTION_PUBLIC_EXPIRED_SQL } from './subscriptions.js';
import { applyCompanyComplianceToProduct } from './companyCompliance.js';
import { parseInheritedFields } from '../../../shared/companyCompliance.js';
import { sanitizeProductSections } from './richText.js';
import { BRAND_MODE_VALUES, DEFAULT_BRAND_MODE } from '../../../shared/productOptions.js';

// labelTemplateId：信息总览展示的标签版式只是后台设置（版式由单独接口下发），不下发到公开页
export const hiddenFields = ['companyId', 'createdBy', 'updatedBy', 'reviewedBy', 'notes', 'templateId', 'labelTemplateId', 'leadRecipientId', 'leadRecipientActive', 'subscriptionExpired', 'publishedPayload', 'publishedVersionNo', 'companyTheme', 'internalName', 'customerName', 'parentProductId', 'childCount', 'displayName', 'brandMode', 'brandCustom', 'docEnabled', 'docSignatureId', 'docStampEnabled'];

/**
 * 公开页与企业后台「发布效果预览」共用的企业资料构造：字段只在这里定义一次，
 * 避免预览另拼一份 company 时漏字段导致两处展示不一致。
 * row 为带 companies 别名列的查询行（company_name / company_brand / ...）。
 */
export function buildPublicCompany(row) {
  const product = serializeProduct(row);
  // 品牌按产品级设置实时决定（不进发布快照，改了立即生效）：company 沿用企业品牌 / custom 本产品自定义 / hidden 不显示
  const brandMode = BRAND_MODE_VALUES.includes(product.brandMode) ? product.brandMode : DEFAULT_BRAND_MODE;
  const brand = brandMode === 'hidden' ? null : brandMode === 'custom' ? (String(product.brandCustom || '').trim() || product.companyBrand) : product.companyBrand;
  return {
    name: product.companyName,
    nameEn: product.companyNameEn,
    brand,
    address: product.companyAddress,
    addressEn: product.companyAddressEn,
    postalCode: product.companyPostalCode,
    phone: product.companyPhone,
    contactPerson: product.companyContactPerson,
    contactPersonEn: product.companyContactPersonEn,
    email: product.companyEmail,
    website: normalizeWebsiteUrl(product.companyWebsite),
    logoUrl: product.companyLogoUrl,
    theme: normalizeTheme(row.company_theme),
    themeConfig: normalizeThemeConfig(parseJson(row.company_theme_config, null)),
    sectionOrder: normalizeSectionOrder(parseJson(row.company_section_order, null)),
    // 水印留空时默认取企业中英文名称，服务端统一兜底保证公开页与预览一致
    watermarkEnabled: Boolean(row.company_watermark_enabled),
    watermarkText: String(row.company_watermark_text || '').trim()
      || [row.company_name, row.company_name_en].filter(Boolean).join(' '),
    hazardExclusionNote: row.company_hazard_exclusion_note == null ? true : Boolean(row.company_hazard_exclusion_note),
  };
}

/** 追溯码所属企业的编号：公开接口按企业确定链接域名（企业域名）时使用，不对外下发。 */
export async function traceCompanyId(runQuery, token) {
  const rows = await runQuery('SELECT company_id FROM traces WHERE token=? AND deleted_at IS NULL LIMIT 1', [token]);
  return rows[0]?.company_id || null;
}

/**
 * 发布快照与当前产品行合并出公开页的基础产品。
 * 内容仍以发布快照为准（已发布产品编辑后需重新发布才更新公开内容），
 * 但「引用企业安全与合规配置」的板块列表以当前设置为准（与品牌显示方式同样实时生效）：
 * 企业配置的内容本就实时替换（改一次全部产品公开页更新），引用开关若被发布快照冻结，
 * 产品改成「使用企业设置」后、或企业把板块内容改成另一种编排模式后，
 * 公开页会一直显示快照里产品自己的旧内容，且重新保存企业配置也不生效。
 */
export function mergeSnapshotProduct(row, snapshot) {
  const product = serializeProduct(snapshot?.product ? { ...row, ...snapshot.product } : row);
  if (snapshot?.product) product.inheritedFields = parseInheritedFields(row.inherited_fields);
  return product;
}

/** 只保留指定语言的翻译片段；languages 为 null 时保持全量（管理员预览用）。 */
export function pickPublicTranslations(translations, languages) {
  if (!languages || !translations || typeof translations !== 'object' || Array.isArray(translations)) return translations;
  const picked = {};
  for (const code of languages) {
    if (translations[code] !== undefined) picked[code] = translations[code];
  }
  return picked;
}

const normalizeLanguageCode = (value) => {
  const code = String(value || '').trim().toLowerCase().split('-')[0].replace('nb', 'no').replace('nn', 'no');
  return LANGUAGE_CODES.includes(code) ? code : null;
};

/**
 * 公开档案的订阅门禁：subscription_expired 由公开侧口径算出。只有免费试用到期的企业会被拒绝
 * （默认到期即拒绝，PUBLIC_TRACE_GRACE_DAYS 可给试用留出宽限天数）；开通过会员的企业到期后公开访问不受影响。
 * 后台/超管预览不受订阅限制。
 */
export function assertSubscriptionActive(row, adminPreview = false) {
  if (adminPreview || Number(row?.subscription_expired) !== 1) return;
  throw new HttpError(403, '企业试用或会员服务已到期，续费后才可以继续访问', { code: 'SUBSCRIPTION_EXPIRED' });
}

/** 按公开令牌或产品 ID 读取公开字段集；试用到期且未开通会员的企业会被拒绝，管理员预览不受发布状态与订阅限制。 */
async function readPublicProduct({ token = null, productId = null, adminPreview = false, languages = null, companyId = null }) {
  const byProduct = productId != null;
  const source = byProduct
    // 后台预览按产品取最新的一张正常二维码；回收站里的码不参与预览，也不影响无码产品预览
    ? 'FROM products p LEFT JOIN traces t ON t.product_id=p.id AND t.deleted_at IS NULL AND t.id=(SELECT MAX(t2.id) FROM traces t2 WHERE t2.product_id=p.id AND t2.deleted_at IS NULL)'
    // 公开链接按令牌访问：已进入回收站的二维码立即查不到，链接失效
    : 'FROM traces t JOIN products p ON p.id=t.product_id AND t.deleted_at IS NULL';
  const where = byProduct ? 'p.id=?' : 't.token=?';
  // 管理员内容审核预览不受发布状态与企业状态限制
  const bypass = adminPreview ? 1 : 0;
  // 企业后台预览必须限定本企业，超管审核预览不传 companyId
  const params = [bypass, bypass, byProduct ? productId : token];
  if (companyId) params.push(companyId);
  const rows = await query(
    `SELECT p.*,c.name AS company_name,c.name_en AS company_name_en,c.brand AS company_brand,c.address AS company_address,
      c.address_en AS company_address_en,c.postal_code AS company_postal_code,c.phone AS company_phone,c.contact_person AS company_contact_person,c.contact_person_en AS company_contact_person_en,c.email AS company_email,
      c.website AS company_website,c.logo_url AS company_logo_url,c.theme AS company_theme,c.theme_config AS company_theme_config,c.section_order AS company_section_order,
      c.watermark_enabled AS company_watermark_enabled,c.watermark_text AS company_watermark_text,c.hazard_exclusion_note AS company_hazard_exclusion_note,
      ${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired,t.token,t.type AS trace_type,t.trace_value,t.meta AS trace_meta,
      recipient_membership.user_id AS lead_recipient_active
     ${source}
     JOIN companies c ON c.id=p.company_id AND (c.status='active' OR ?)
     LEFT JOIN users recipient ON recipient.id=COALESCE(c.lead_recipient_id,c.created_by) AND recipient.status='active'
     LEFT JOIN memberships recipient_membership ON recipient_membership.company_id=c.id AND recipient_membership.user_id=recipient.id
     WHERE (p.status='published' OR p.published_payload IS NOT NULL OR ?) AND p.deleted_at IS NULL AND ${where}${companyId ? ' AND p.company_id=?' : ''}`, params);
  if (!rows.length) throw new HttpError(404, byProduct ? (adminPreview ? '产品不存在' : '产品不存在或尚未发布') : '追溯信息不存在或尚未发布');
  assertSubscriptionActive(rows[0], adminPreview);
  // 已发布后再次编辑，公开页仍展示上一次发布的快照，直到新版本重新发布
  const snapshot = parseJson(rows[0].published_payload, null);
  const baseProduct = mergeSnapshotProduct(rows[0], snapshot);
  // 批次 / 订单 / 序列号是二维码自身的维度值：该二维码的公开档案展示它对应的值，
  // 而不是产品信息里的默认值，避免同一产品多批次、多客户、多序列号时公开信息串号；
  // 随码字段（meta：生产日期等）同样覆盖产品档案的共享值
  let product = applyTraceDimension(baseProduct, rows[0].trace_type, rows[0].trace_value, rows[0].trace_meta);
  // 引用企业「安全与合规」统一配置的板块：换成企业配置的当前内容与译文（企业改一次，全部已发布产品立即生效）
  product = await applyCompanyComplianceToProduct(product, rows[0].company_id);
  // 下发前再清洗一遍板块富文本（含译文）：SSR 首屏没有 DOMPurify，这里是不受信任内容进入 HTML 前的最后一道闸
  product = sanitizeProductSections(product);
  const consultationEnabled = adminPreview ? false : Boolean(product.leadRecipientActive);
  for (const key of hiddenFields) delete product[key];
  // 声明文件入口取产品当前行的开关与所选签名（不取发布快照）：后台开启后立即生效，不用重新发布。
  // 所选签名被产品占用时不允许删除，所以这里不需要再查签名是否存在
  product.docAvailable = Boolean(Number(rows[0].doc_enabled)) && Number(rows[0].doc_signature_id) > 0;
  if (languages) product.translations = pickPublicTranslations(product.translations, languages);
  const attachments = snapshot?.attachments
    ? snapshot.attachments
    : await query(
      'SELECT id,original_name,display_name,display_name_en,report_type,report_no,valid_until,downloadable,file_size,mime_type FROM attachments WHERE product_id=? AND deleted_at IS NULL ORDER BY id DESC',
      [product.id]);
  // 产品选择了在「信息总览」展示的标签版式（products.label_template_id，保存后实时生效，不进发布快照）：
  // 公开页与后台预览都据此在信息总览里渲染标签，版式由单独的接口下发。版式必须属于产品所在企业且未删除
  const labelChosen = Number(rows[0].label_template_id) > 0;
  const labelOverview = labelChosen && (await query(
    `SELECT lt.id FROM products p JOIN label_templates lt ON lt.id=p.label_template_id AND lt.company_id=p.company_id AND lt.deleted_at IS NULL
     WHERE p.id=? LIMIT 1`,
    [product.id])).length > 0;
  // 后台预览（产品列表、管理员审核）没有表单值，要知道用哪个版式：与 labelOverview 同口径，版式无效时为 null。
  // 普通公开页只按追溯码取版式，不下发这个后台设置
  const labelTemplateId = adminPreview && labelOverview ? Number(rows[0].label_template_id) : null;
  const publicToken = product.token || 'ADMIN-PREVIEW';
  // 管理员预览未发布产品时公开附件接口会 404，改用带签名的预览地址
  const attachmentBase = adminPreview ? null : `/api/public/trace/${encodeURIComponent(publicToken)}/attachments`;
  return {
    product,
    company: buildPublicCompany(rows[0]),
    // 浏览器只拿到同源代理地址，剥离 url / storageKey 等对象存储信息
    attachments: attachments.map((item) => {
      const { url, storageKey, ...meta } = serializeProduct(item);
      // 不允许下载的附件：只给在线预览地址，公开页不出现下载入口
      const downloadable = item.downloadable === undefined ? true : Boolean(Number(item.downloadable));
      return {
        ...meta,
        downloadable,
        ...(adminPreview
          ? previewAttachmentUrls(product.id, item.id, downloadable)
          : publicAttachmentUrls(attachmentBase, item.id, downloadable)),
      };
    }),
    trace: { token: publicToken, type: product.traceType || 'preview', value: product.traceValue || product.model },
    consultationEnabled,
    labelOverview,
    // 只有后台预览带版式 id；普通公开页只告知是否展示
    ...(adminPreview ? { labelTemplateId } : {}),
  };
}

/**
 * 读取普通公开追溯数据；企业订阅过期或封禁时拒绝公开访问。
 * 默认只带中文 + 英文配置；language 为首屏语言（SSR 由 ?lang= 决定），额外附带该语言。
 */
export function getPublicTraceData(token, language = null) {
  const codes = [...PUBLIC_DEFAULT_LANGUAGES];
  const extra = normalizeLanguageCode(language);
  if (extra && !codes.includes(extra)) codes.push(extra);
  return readPublicProduct({ token, languages: codes });
}

/**
 * 公开声明文件（DoC）的数据来源：走与公开页相同的发布状态、订阅校验和快照合并逻辑，
 * 保证文件内容与访客看到的公开页一致。开关与所选签名取产品当前行，与公开页的 docAvailable 同口径。
 */
export async function getPublicDocProduct(token) {
  const data = await readPublicProduct({ token });
  const rows = await query('SELECT company_id,doc_enabled,doc_signature_id,doc_stamp_enabled FROM products WHERE id=?', [data.product.id]);
  const row = rows[0] || {};
  return {
    product: data.product,
    companyId: row.company_id || null,
    signatureId: Number(row.doc_enabled) && Number(row.doc_signature_id) > 0 ? Number(row.doc_signature_id) : null,
    // 产品没有单独关闭过盖章（列为空）时按盖章处理
    stampEnabled: row.doc_stamp_enabled == null || Number(row.doc_stamp_enabled) !== 0,
  };
}

/**
 * 合规字段包视图（四级权限的公开侧落地点）：只下发 public 可见性的护照字段，
 * 并附带强制字段覆盖率作为提示。不返回内部字段与任何隐私数据。
 * 复用公开数据的发布快照与订阅门禁，但不改变现有公开档案的完整渲染结构。
 * 附加三类「可信度」信息：再生料目标比对（提示性）、碳足迹方法学标签、第三方核验摘要。
 * 核验记录是实时数据而非发布快照：企业撤销后公开视图立即生效。
 */
export async function getPublicPassportFields(token) {
  const { product } = await readPublicProduct({ token });
  const today = new Date().toISOString().slice(0, 10);
  const verifications = await query('SELECT * FROM product_verifications WHERE product_id=? ORDER BY id DESC LIMIT 50', [product.id]);
  return {
    fields: filterProductByVisibility(product, VISIBILITY.PUBLIC),
    coverage: fieldCoverage(product, FIELD_STATUS.MANDATORY),
    carbonFootprint: {
      methodology: product.carbonFootprintMethodology || null,
      methodologyLabel: CARBON_METHODOLOGIES.find((item) => item.value === product.carbonFootprintMethodology)?.label || null,
      declarationVersion: product.carbonFootprintDeclarationVersion || null,
      declarationDate: dateOnly(product.carbonFootprintDeclarationDate),
    },
    // 与法规阈值的逐项比对，仅作提示，不构成合规结论
    recycledTargets: evaluateRecycledTargets(product.recycledMetals, today),
    // 已撤销的核验不对外展示；有效与已过期的保留，状态字段如实标注
    verifications: sortVerifications(verifications)
      .filter((item) => verificationStatus(item) !== VERIFICATION_STATUS.REVOKED)
      .map((item) => publicVerificationSummary(item, today)),
  };
}

// DATE 列经驱动可能返回 Date 对象，统一成 YYYY-MM-DD
const dateOnly = (value) => (value ? String(value).slice(0, 10) : null);

/** 按需读取单一语言的翻译片段，供公开页切换语言时懒加载。 */
export async function getPublicTraceTranslations(token, code) {
  const normalized = normalizeLanguageCode(code);
  if (!normalized) return {};
  const data = await readPublicProduct({ token, languages: [normalized] });
  return data.product.translations?.[normalized] || {};
}

/** 超级管理员内容审核预览，不记录访问且支持尚无二维码的已发布产品；预览保留全量语言。 */
export function getAdminProductPreviewData(productId) {
  return readPublicProduct({ productId: Number(productId), adminPreview: true });
}

/** 企业后台「发布效果预览」：与公开页共用同一套数据构造，限定本企业，草稿也可预览。 */
export function getProductPreviewData({ productId, companyId }) {
  return readPublicProduct({ productId: Number(productId), companyId, adminPreview: true });
}

/** 新建产品尚无 productId：只下发企业公开资料，产品与附件内容由前端表单覆盖。 */
export async function getProductPreviewBase(companyId) {
  const rows = await query(
    `SELECT c.name AS company_name,c.name_en AS company_name_en,c.brand AS company_brand,
      c.address AS company_address,c.address_en AS company_address_en,c.postal_code AS company_postal_code,
      c.phone AS company_phone,c.contact_person AS company_contact_person,
      c.contact_person_en AS company_contact_person_en,c.email AS company_email,
      c.website AS company_website,c.logo_url AS company_logo_url,
      c.theme AS company_theme,c.theme_config AS company_theme_config,c.section_order AS company_section_order,
      c.watermark_enabled AS company_watermark_enabled,c.watermark_text AS company_watermark_text,c.hazard_exclusion_note AS company_hazard_exclusion_note
     FROM companies c WHERE c.id=?`, [companyId]);
  if (!rows.length) throw new HttpError(404, '企业不存在');
  return {
    product: { id: 'PREVIEW' },
    company: buildPublicCompany(rows[0]),
    attachments: [],
    trace: { token: 'PREVIEW', type: 'preview', value: '' },
    consultationEnabled: false,
  };
}

/** 记录一次浏览器公开访问；SSR 读取本身不调用此函数。 */
export async function recordPublicTraceVisit(token, request = null) {
  const ip = request ? clientIp(request) : '';
  const userAgent = request ? String(request.headers['user-agent'] || '').slice(0, 255) : '';
  let logId = null;
  let traceId = null;
  await transaction(async (tx) => {
    await tx.query('UPDATE traces SET total_views=total_views+1 WHERE token=? AND deleted_at IS NULL', [token]);
    await tx.query(
      `INSERT INTO trace_visit_daily(trace_id,visit_date,views)
       SELECT id,CURDATE(),1 FROM traces WHERE token=? AND deleted_at IS NULL
       ON DUPLICATE KEY UPDATE views=views+1`, [token]);
    if (ip) {
      const rows = await tx.query('SELECT id FROM traces WHERE token=? AND deleted_at IS NULL', [token]);
      if (rows.length) {
        traceId = rows[0].id;
        const result = await tx.query(
          'INSERT INTO trace_visit_logs(trace_id,ip_address,user_agent) VALUES(?,?,?)',
          [traceId, ip.slice(0, 45), userAgent]);
        logId = result.insertId;
      }
    }
  });
  // 地理地区解析放异步：解析失败不影响访问计数，明细行留空地区
  if (logId && traceId) {
    resolveIpGeo(ip)
      .then((geo) => {
        if (!geo || (!geo.country && !geo.region && !geo.city)) return;
        return query(
          'UPDATE trace_visit_logs SET country=?,region=?,city=? WHERE id=?',
          [geo.country, geo.region, geo.city, logId]);
      })
      .catch(() => {});
  }
}
