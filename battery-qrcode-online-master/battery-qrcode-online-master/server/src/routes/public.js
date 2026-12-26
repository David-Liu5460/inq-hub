import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { query } from '../db.js';
import { sendMail } from '../services/mailer.js';
import { assertSubscriptionActive, getPublicPassportFields, traceCompanyId, getPublicTraceData, getPublicTraceTranslations, recordPublicTraceVisit } from '../services/publicTrace.js';
import { LANGUAGE_CODES } from '../../../shared/languages.js';
import { labelValues, traceIdsByType } from '../../../shared/labelModel.js';
import { parseBatteryCode } from '../../../shared/batteryCode.js';
import { findRangeForSerial, RANGE_STATUS } from '../../../shared/serialRange.js';
import { LOOKUP_KEY_TYPES, normalizeLookupValue, projectPublicCompany } from '../../../shared/enterpriseLookup.js';
import { DIRECTORY_SORTS, projectDirectoryCompany, sortDirectoryCompanies } from '../../../shared/companyDirectory.js';
import { verifyAttachment } from '../services/previewLinks.js';
import { streamStoredFile } from '../services/storage.js';
import { getPublicDocByToken } from '../services/docDeclarations.js';
import { resolveShortLinkTrace, shortLinkUrl } from '../services/shortLinks.js';
import { CUSTOM_DOMAIN_TOKEN_PATTERN, domainSettingsByCompanyId } from '../services/customDomains.js';
import { assertSharePassword, companyRequiresSharePassword, isShareToken, saveShareSetting, serializeSharedAttachment, sharePathOf } from '../services/attachmentShare.js';
import { logEvent } from '../services/auditLog.js';
import { PLAN_DEFINITIONS, SUBSCRIPTION_PUBLIC_EXPIRED_SQL } from '../services/subscriptions.js';
import { asyncHandler, clientIp, hashToken, HttpError, isEmail, isPhone, normalizeEmail, parseJson, required } from '../utils.js';

const router = Router();

/**
 * 企业域名验证回传：平台在验证企业域名时访问本接口，请求经企业的反向代理回到这里。
 * 只原样返回验证令牌，不携带任何企业信息。
 */
router.get('/custom-domain-ping', (req, res) => {
  const token = String(req.query.token || '');
  res.set('Cache-Control', 'no-store').json({ service: 'battery-qrcode-online', ...(CUSTOM_DOMAIN_TOKEN_PATTERN.test(token) ? { token } : {}) });
});
const leadLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { message: '提交过于频繁，请稍后再试' } });
const contactLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { message: '提交过于频繁，请稍后再试' } });
// 公开验真按 IP 限流，避免被当作号段枚举接口遍历企业流水号（报告 4.1 风险）
const verifyLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { message: '查询过于频繁，请稍后再试' } });
// 企业编码查询限流：防止遍历枚举企业主体（报告 4.2：单 IP 10 次 / 10 分钟）
const enterpriseLookupLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { message: '查询过于频繁，请稍后再试' } });
// 企业目录是全量列表接口，放宽到 30 次 / 10 分钟即可满足页面刷新，同时避免被批量抓取
const directoryLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { message: '访问过于频繁，请稍后再试' } });
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const leadText = (value, maxLength) => String(value || '').trim().slice(0, maxLength);
const parseLead = (body) => {
  const name = required(leadText(body.name, 80), '请输入联系人姓名');
  const email = normalizeEmail(body.email);
  if (!isEmail(email) || email.length > 190) throw new HttpError(400, '请输入有效邮箱');
  const phone = leadText(body.phone, 80);
  if (phone && !isPhone(phone)) throw new HttpError(400, '电话只能包含数字、-、+、空格和括号');
  return {
    name, email, phone, companyName: leadText(body.companyName, 190),
    message: leadText(body.message, 5000),
  };
};

/** DoC 符合性声明文件（公开）：与公开页同一套发布状态与订阅校验，内容取已发布快照、按语言实时生成。 */
router.get('/doc/:token', verifyLimiter, asyncHandler(async (req, res) => {
  res.json(await getPublicDocByToken(req.params.token));
}));

router.get('/trace/:token', asyncHandler(async (req, res) => {
  // 默认只下发中英配置；URL 指定其它语言时额外带上该语言，保证 SSR 首屏内容正确
  const data = await getPublicTraceData(req.params.token, req.query.lang);
  await recordPublicTraceVisit(req.params.token, req);
  res.json(data);
}));

/**
 * 短链接 /t/{企业id}/{产品id}/{二维码id} 对应的公开页数据：按它指向的普通二维码下发，并带上短链接地址。
 * 服务端渲染不可用（或直接带语言参数打开）时，公开页用它加载内容；访问量同样记在那张普通二维码上。
 */
router.get('/short-link/:companyId/:productId/:traceId', asyncHandler(async (req, res) => {
  const trace = await resolveShortLinkTrace(query, req.params.companyId, req.params.productId, req.params.traceId);
  if (!trace) throw new HttpError(404, '追溯信息不存在或尚未发布');
  const { shortLinkOrigin } = await domainSettingsByCompanyId(query, Number(req.params.companyId));
  const shortLink = { companyId: Number(req.params.companyId), productId: Number(req.params.productId), traceId: Number(req.params.traceId), url: shortLinkUrl(req.params.companyId, trace.product_id, trace.id, shortLinkOrigin) };
  const data = await getPublicTraceData(trace.token, req.query.lang);
  await recordPublicTraceVisit(trace.token, req);
  res.json({ ...data, trace: { ...data.trace, shortLink } });
}));

/**
 * 电池企业编码查询：按国家溯源平台企业编码或统一社会信用代码查企业主体。
 * 严格只返回白名单公开字段，强制订阅校验，查询记入审计日志（只存查询值哈希）。
 */
router.post('/enterprise/lookup', enterpriseLookupLimiter, asyncHandler(async (req, res) => {
  const type = String(req.body?.type || '').trim().toLowerCase();
  if (!LOOKUP_KEY_TYPES.includes(type)) throw new HttpError(400, '查询类型无效');
  const value = normalizeLookupValue(req.body?.value);
  if (!value || value.length > 100) throw new HttpError(400, '请输入有效的企业编码');

  const column = type === 'national' ? 'national_code' : 'credit_code';
  const rows = await query(
    `SELECT c.id,c.name,c.name_en,c.brand,c.address,c.address_en,c.postal_code,c.website,c.logo_url,c.phone,
      ${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired
     FROM companies c WHERE UPPER(c.${column})=? AND c.status='active' LIMIT 1`,
    [value]);
  const row = rows[0];
  const hit = Boolean(row) && Number(row.subscription_expired) !== 1;

  // 审计日志：无论命中与否都记录，只存哈希不存原文；失败不影响主流程
  try {
    await query(
      `INSERT INTO enterprise_lookup_logs(company_id,lookup_type,lookup_value_hash,hit,ip_address)
       VALUES(?,?,?,?,?)`,
      [hit ? row.id : null, type, hashToken(value), hit ? 1 : 0, clientIp(req) || null]);
  } catch (error) {
    console.error('[企业编码查询] 审计日志写入失败', error?.message || error);
  }

  // 被封禁或试用到期（未开通会员）的企业对外视同不存在，不泄露其存在性
  if (!hit) throw new HttpError(404, '未查询到该企业编码，或该企业暂无公开信息');
  res.json({ type, company: projectPublicCompany(row) });
}));

/**
 * 一池一码号段验真：输入完整明码（电池类型-企业号-批次号-流水号），
 * 只返回「是否命中有效号段」，不返回企业、产品或号段的任何私有信息。
 * 明码可预测，本接口仅做溯源辅助，不构成防伪结论；被封禁或试用到期（未开通会员）的企业不给验真结果。
 */
router.post('/verify/serial', verifyLimiter, asyncHandler(async (req, res) => {
  const parsed = parseBatteryCode(req.body?.code);
  if (!parsed) throw new HttpError(400, '编码格式不正确，应为「电池类型-企业号-批次号-流水号」');

  // 企业号即国家溯源平台企业编码；只认已登记该编码且状态正常（试用未到期或已开通会员）的企业
  const companies = await query(
    `SELECT c.id,${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired
     FROM companies c WHERE UPPER(c.national_code)=? AND c.status='active'`,
    [parsed.enterpriseCode]);
  if (!companies.length) throw new HttpError(404, '企业编码不存在');
  assertSubscriptionActive(companies[0]);

  // 读取该企业该产品的全部号段：明码第三段是批次号，需先定位该批次所属产品
  const rows = await query(
    `SELECT r.product_id,r.battery_type,r.batch_no,r.prefix,r.start_no,r.end_no,r.start_num,r.end_num,r.status
     FROM product_serial_ranges r
     WHERE r.company_id=? AND UPPER(r.batch_no)=? AND UPPER(r.battery_type)=?`,
    [companies[0].id, parsed.batchNo, parsed.batteryType]);

  // 流水号原文带前缀时（如 A000017），逐个号段尝试剥离其 prefix 后数值化
  let matched = null;
  for (const range of rows) {
    if (range.status !== RANGE_STATUS.ACTIVE) continue;
    const prefix = String(range.prefix || '').trim().toUpperCase();
    const raw = parsed.serialNo;
    if (!raw.startsWith(prefix)) continue;
    const num = Number(raw.slice(prefix.length));
    if (!Number.isSafeInteger(num)) continue;
    matched = findRangeForSerial({
      batchNo: parsed.batchNo,
      prefix,
      serialNumber: num,
    }, rows.map((r) => ({
      batchNo: r.batch_no, prefix: r.prefix, startNo: r.start_num, endNo: r.end_num, status: r.status,
    })));
    if (matched) break;
  }
  res.json({
    matched: Boolean(matched),
    // 命中时也不下发具体区间边界，避免被反推号段范围；只给结论
    message: matched ? '该编码在有效号段内' : '未查询到该编码的有效号段',
  });
}));

/** 合规字段包视图：只返回 public 可见性字段，不记录访问量、不改变公开档案渲染结构。 */
router.get('/trace/:token/passport', asyncHandler(async (req, res) => {
  res.json(await getPublicPassportFields(req.params.token));
}));

/**
 * 企业自愿公开目录：只列出主动开启且状态正常（试用未到期或已开通会员）的企业；只返回白名单字段；
 * 排序仅按公开时间或名称，不打分、不排名、不使用推荐性用语。
 */
router.get('/directory', directoryLimiter, asyncHandler(async (req, res) => {
  const sort = DIRECTORY_SORTS.includes(req.query.sort) ? req.query.sort : 'listedAt';
  const rows = await query(
    `SELECT c.id,c.name,c.name_en,c.brand,c.address,c.postal_code,c.website,c.logo_url,c.directory_listed_at,
      ${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired,
      (SELECT COUNT(*) FROM products p WHERE p.company_id=c.id AND p.status='published' AND p.deleted_at IS NULL) AS product_count
     FROM companies c WHERE c.directory_listed=1 AND c.status='active' ORDER BY c.id ASC LIMIT 500`);
  const items = sortDirectoryCompanies(
    rows.filter((row) => Number(row.subscription_expired) !== 1)
      .map((row) => ({ ...projectDirectoryCompany(row, row.product_count), id: row.id, directory_listed_at: row.directory_listed_at })),
    sort,
  ).map(({ id, directory_listed_at, ...company }) => ({ id, ...company }));
  res.json({ items, total: items.length, sort });
}));

// 公开页切换语言时按需加载单语言配置，不重复记录访问量
router.get('/trace/:token/translations/:code', asyncHandler(async (req, res) => {
  const code = String(req.params.code || '').toLowerCase();
  if (!LANGUAGE_CODES.includes(code)) throw new HttpError(404, '不支持的语言');
  const translations = await getPublicTraceTranslations(req.params.token, code);
  res.json({ code, translations });
}));

/**
 * 公开档案「信息总览」里展示的产品标签：下发标签版式，由浏览器按已发布的产品信息渲染成图片。
 * 只在标签打开了「展示在信息总览」时提供；占位符与追溯链接都取自公开档案本身，不会泄露未发布的内容。
 */
router.get('/trace/:token/label', asyncHandler(async (req, res) => {
  // 复用公开数据的校验（已发布、订阅有效），同时拿到已发布的产品信息
  const data = await getPublicTraceData(req.params.token, req.query.lang);
  // 标签版式由产品选择（见 products.label_template_id）：展示这张二维码所属产品在「信息总览」里选定的版式
  const rows = await query(
    `SELECT t.elements,t.width_mm,t.height_mm FROM products p
     JOIN label_templates t ON t.id=p.label_template_id AND t.company_id=p.company_id AND t.deleted_at IS NULL
     WHERE p.id=? LIMIT 1`, [data.product.id]);
  if (!rows.length) throw new HttpError(404, '该二维码没有可展示的标签');
  // 标签上「产品追溯链接」占位符的地址：域名随企业（已验证企业域名优先），与二维码列表一致
  const companyId = await traceCompanyId(query, data.trace.token);
  const traceUrl = `${(await domainSettingsByCompanyId(query, companyId)).traceOrigin}/trace/${encodeURIComponent(data.trace.token)}`;
  res.json({
    elements: parseJson(rows[0].elements, []),
    widthMm: Number(rows[0].width_mm),
    heightMm: Number(rows[0].height_mm),
    // 企业类占位符取公开档案的企业资料，访客在标签上看到的企业信息与公开页一致
    values: labelValues(data.product, '', data.company),
    // 公开页只知道当前这个二维码的追溯链接：按它的维度提供给「产品追溯链接」二维码
    traceUrlById: { 1: traceUrl },
    traceIdByType: traceIdsByType([{ id: 1, type: data.trace.type }]),
  });
}));

router.post('/trace/:token/visit', asyncHandler(async (req, res) => {
  await getPublicTraceData(req.params.token);
  await recordPublicTraceVisit(req.params.token, req);
  res.status(204).end();
}));

router.post('/contact', contactLimiter, asyncHandler(async (req, res) => {
  if (req.body.website) { res.status(201).json({ message: '咨询已提交' }); return; }
  const company = required(leadText(req.body.company, 190), '请输入公司名称');
  const contact = required(leadText(req.body.contact, 190), '请输入电话或邮箱');
  const message = leadText(req.body.message, 5000);
  const plan = ['trial', 'monthly', 'yearly', 'three_year', 'five_year'].includes(req.body.plan) ? req.body.plan : 'trial';
  const definition = PLAN_DEFINITIONS[plan];
  const planName = plan === 'trial' ? '免费试用 7 天' : `${definition.name} ${definition.price} 元 / ${definition.unit}`;
  const paymentMethod = plan !== 'trial' && ['wechat', 'alipay', 'offline'].includes(req.body.paymentMethod) ? req.body.paymentMethod : '';
  const paymentMethodName = { wechat: '微信支付', alipay: '支付宝', offline: '线下对公付款' }[paymentMethod] || '未选择';
  const paymentRow = plan === 'trial' ? '' : `<tr><td><b>开通方式</b></td><td>${paymentMethodName}</td></tr>`;
  const replyEmail = normalizeEmail(contact);
  const lead = await query(
    `INSERT INTO system_leads(source,company_name,contact_name,contact,plan_code,payment_method,message,ip_address)
     VALUES('contact',?,?,?,?,?,?,?)`,
    [company, null, contact, plan, paymentMethod || null, message || null, clientIp(req) || null]);
  try {
    await sendMail({
    to: config.contactEmail,
    replyTo: isEmail(replyEmail) ? replyEmail : undefined,
    subject: `官网咨询 · ${company} · ${planName}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#17251e"><h2>电池追溯平台官网咨询</h2><table cellpadding="8" style="border-collapse:collapse;width:100%;border:1px solid #e2e8e3"><tr><td><b>公司</b></td><td>${escapeHtml(company)}</td></tr><tr><td><b>联系方式</b></td><td>${escapeHtml(contact)}</td></tr><tr><td><b>意向方案</b></td><td>${escapeHtml(planName)}</td></tr>${paymentRow}<tr><td><b>需求说明</b></td><td style="white-space:pre-wrap">${escapeHtml(message || '未填写')}</td></tr></table></div>`,
  });
    await query('UPDATE system_leads SET email_sent_at=NOW() WHERE id=?', [lead.insertId]);
  } catch (error) {
    console.error(`[系统线索 ${lead.insertId}] 通知邮件发送失败`, error);
  }
  res.status(201).json({ id: lead.insertId, message: '咨询已提交，我们会尽快与您联系' });
}));

/**
 * 公开追溯页上的「单独分享」设置：不需要登录，也不看访问者属于哪家企业。
 * 凭据是产品所属企业的分享密码——企业管理员先在「成员与企业 → 企业资料」里设置，谁知道密码谁就能在公开页设置分享；
 * 企业没设置分享密码时不允许在公开页分享。
 * 只能操作已发布、可公开访问的产品下的附件；输错密码的次数按「企业 + IP」限制，另有按 IP 的接口限流。
 */
const publicShareLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { message: '操作过于频繁，请稍后再试' } });

async function readPublicShareTarget(req) {
  const productId = Number(req.params.productId);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(attachmentId) || attachmentId <= 0) {
    throw new HttpError(404, '附件不存在');
  }
  const rows = await query(
    `SELECT a.id,a.product_id,a.company_id,a.share_token,${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired
     FROM attachments a
     JOIN products p ON p.id=a.product_id AND p.company_id=a.company_id AND p.deleted_at IS NULL AND (p.status='published' OR p.published_payload IS NOT NULL)
     JOIN companies c ON c.id=p.company_id AND c.status='active'
     WHERE a.id=? AND a.product_id=? AND a.deleted_at IS NULL`, [attachmentId, productId]);
  if (!rows.length) throw new HttpError(404, '附件不存在或产品尚未发布');
  assertSubscriptionActive(rows[0]);
  return rows[0];
}

// 公开页没有登录用户，输错密码的计数按「企业 + IP」算
const publicShareClient = (req) => `ip:${clientIp(req) || 'unknown'}`;

/** 分享设置弹窗打开时读取：企业是否设置了分享密码、这份附件是否已开启分享（链接要输入密码后才返回）。 */
router.get('/products/:productId/attachments/:attachmentId/share', publicShareLimiter, asyncHandler(async (req, res) => {
  const row = await readPublicShareTarget(req);
  const passwordRequired = await companyRequiresSharePassword(row.company_id, query);
  res.json({
    passwordRequired,
    // 企业没设置分享密码：公开页不允许分享
    passwordMissing: !passwordRequired,
    shareEnabled: Boolean(row.share_token),
    sharePath: null,
  });
}));

/** 输入企业分享密码，正确后返回这份附件现有的分享链接（还没有链接时 sharePath 为 null）。 */
router.post('/products/:productId/attachments/:attachmentId/share/unlock', publicShareLimiter, asyncHandler(async (req, res) => {
  const row = await readPublicShareTarget(req);
  await assertSharePassword({ companyId: row.company_id, userId: publicShareClient(req), password: req.body?.password, executor: query, required: true });
  res.json({ shareEnabled: Boolean(row.share_token), sharePath: row.share_token ? sharePathOf(row.share_token) : null });
}));

router.put('/products/:productId/attachments/:attachmentId/share', publicShareLimiter, asyncHandler(async (req, res) => {
  const row = await readPublicShareTarget(req);
  await assertSharePassword({ companyId: row.company_id, userId: publicShareClient(req), password: req.body?.password, executor: query, required: true });
  const result = await saveShareSetting({ row, enabled: req.body?.enabled === true, executor: query });
  logEvent('attachment.share', result.shareToken ? '公开页开启附件单独分享' : '公开页关闭附件单独分享', { productId: row.product_id, attachmentId: row.id, companyId: row.company_id }, req, 'WARN');
  res.json(result);
}));

/**
 * 未发布产品的预览附件：浏览器（react-pdf 的 fetch / 新窗口 / 下载）无法携带 Authorization 头，
 * 也不应直连对象存储域（CSP connect-src 与 CORS 都会拦），因此统一走同源代理，
 * 用短期签名代替令牌。已删除但仍在上次发布快照里的附件同样可预览。
 */
async function servePreviewAttachment(req, res, disposition) {
  const productId = Number(req.query.pid);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(attachmentId) || attachmentId <= 0) {
    throw new HttpError(404, '附件不存在');
  }
  const kind = disposition === 'attachment' ? 'download' : 'view';
  if (!verifyAttachment(productId, attachmentId, req.query.exp, req.query.sig, kind)) {
    throw new HttpError(403, '预览链接已失效，请重新打开预览');
  }
  const rows = await query(
    'SELECT id,original_name,storage_key,url,downloadable,file_size,mime_type FROM attachments WHERE id=? AND product_id=? AND deleted_at IS NULL',
    [attachmentId, productId]);
  let attachment = rows[0];
  if (!attachment) {
    const published = await query('SELECT published_payload FROM products WHERE id=? AND deleted_at IS NULL', [productId]);
    const item = parseJson(published[0]?.published_payload, null)?.attachments?.find((entry) => Number(entry.id) === attachmentId);
    if (item) {
      attachment = {
        id: item.id,
        original_name: item.original_name ?? item.originalName,
        storage_key: item.storage_key ?? item.storageKey,
        url: item.url,
        file_size: item.file_size ?? item.fileSize,
        mime_type: item.mime_type ?? item.mimeType,
        downloadable: item.downloadable === undefined ? 1 : Number(item.downloadable),
      };
    }
  }
  if (!attachment) throw new HttpError(404, '附件不存在');
  // 「仅在线预览」的附件即使拿到下载签名（或历史版未绑定动作的签名）也不能下载
  if (kind === 'download' && Number(attachment.downloadable) === 0) throw new HttpError(403, '该文件不提供下载');
  await streamStoredFile(attachment, disposition, res);
}

router.get('/preview/attachments/:attachmentId/view', asyncHandler((req, res) => servePreviewAttachment(req, res, 'inline')));
router.get('/preview/attachments/:attachmentId/download', asyncHandler((req, res) => servePreviewAttachment(req, res, 'attachment')));

async function servePublicAttachment(req, res, disposition) {
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isSafeInteger(attachmentId) || attachmentId <= 0) throw new HttpError(404, '附件不存在');
  const rows = await query(
    `SELECT t.product_id,p.company_id,p.published_payload,${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired
     FROM traces t
     JOIN products p ON p.id=t.product_id AND p.deleted_at IS NULL AND (p.status='published' OR p.published_payload IS NOT NULL)
     JOIN companies c ON c.id=t.company_id AND c.status='active'
     WHERE t.token=? AND t.deleted_at IS NULL`, [req.params.token]);
  if (!rows.length) throw new HttpError(404, '附件不存在或产品尚未发布');
  assertSubscriptionActive(rows[0]);
  const snapshot = parseJson(rows[0].published_payload, null);
  let attachment;
  if (snapshot?.attachments) {
    // 公开附件以快照为准，当前编辑中删除或新增附件不会影响已公开/已回退版本
    const item = snapshot.attachments.find((entry) => Number(entry.id) === attachmentId);
    if (item) {
      attachment = {
        id: item.id,
        original_name: item.original_name ?? item.originalName,
        storage_key: item.storage_key ?? item.storageKey,
        url: item.url,
        downloadable: item.downloadable === undefined ? 1 : Number(item.downloadable),
        file_size: item.file_size ?? item.fileSize,
        mime_type: item.mime_type ?? item.mimeType,
      };
    }
  } else {
    attachment = (await query('SELECT id,original_name,storage_key,url,downloadable,file_size,mime_type FROM attachments WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL',
      [attachmentId, rows[0].product_id, rows[0].company_id]))[0];
  }
  if (!attachment) throw new HttpError(404, '附件尚未发布');
  // 仅在线预览的附件不提供下载
  if (disposition === 'attachment' && Number(attachment.downloadable) === 0) throw new HttpError(403, '该文件不提供下载');
  await streamStoredFile(attachment, disposition, res);
}

router.get('/trace/:token/attachments/:attachmentId/view', asyncHandler((req, res) => servePublicAttachment(req, res, 'inline')));
router.get('/trace/:token/attachments/:attachmentId/download', asyncHandler((req, res) => servePublicAttachment(req, res, 'attachment')));

/**
 * 附件分享链接：给一份附件单独生成、可以单独发给客户的链接（附件本身在公开页照常显示）。
 * 链接本身就是访问凭据。企业封禁、试用到期且未开通会员、产品删除、附件删除或关闭分享后，链接失效。
 */
async function loadSharedAttachment(token) {
  if (!isShareToken(token)) throw new HttpError(404, '分享的文件不存在或已取消分享');
  const rows = await query(
    `SELECT a.id,a.original_name,a.display_name,a.storage_key,a.url,a.downloadable,a.share_token,a.file_size,a.mime_type,
       c.name AS company_name,${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired
     FROM attachments a
     JOIN products p ON p.id=a.product_id AND p.deleted_at IS NULL
     JOIN companies c ON c.id=a.company_id
     WHERE a.share_token=? AND a.deleted_at IS NULL AND c.status='active'`, [token]);
  if (!rows.length) throw new HttpError(404, '分享的文件不存在或已取消分享');
  assertSubscriptionActive(rows[0]);
  return rows[0];
}

// 分享页的信息接口限流：令牌本身是随机凭据，限流只用于挡住高频猜测
const shareLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { message: '访问过于频繁，请稍后再试' } });

router.get('/share/:token', shareLimiter, asyncHandler(async (req, res) => {
  res.json(serializeSharedAttachment(await loadSharedAttachment(req.params.token)));
}));

router.get('/share/:token/view', asyncHandler(async (req, res) => {
  await streamStoredFile(await loadSharedAttachment(req.params.token), 'inline', res);
}));

router.get('/share/:token/download', asyncHandler(async (req, res) => {
  const attachment = await loadSharedAttachment(req.params.token);
  // 「仅在线预览」的附件即使手动把链接改成 /download 也不能下载
  if (Number(attachment.downloadable) === 0) throw new HttpError(403, '该文件不提供下载');
  await streamStoredFile(attachment, 'attachment', res);
}));

router.post('/demo/leads', leadLimiter, asyncHandler(async (req, res) => {
  const lead = parseLead(req.body);
  const result = await query(
    `INSERT INTO system_leads(source,company_name,contact_name,contact,phone,message,ip_address)
     VALUES('demo',?,?,?,?,?,?)`,
    [lead.companyName || null, lead.name, lead.email, lead.phone || null, lead.message || null, clientIp(req) || null]);
  try {
    await sendMail({
      to: config.contactEmail,
      replyTo: lead.email,
      subject: 'Demo 示例产品咨询 · DEMO-1260110',
      html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#17251e"><h2>Demo 示例产品咨询</h2><p>访客在 Demo 示例档案中提交了咨询，请及时跟进。</p><table cellpadding="8" style="border-collapse:collapse;width:100%;border:1px solid #e2e8e3"><tr><td><b>联系人</b></td><td>${escapeHtml(lead.name)}</td></tr><tr><td><b>邮箱</b></td><td><a href="mailto:${escapeHtml(lead.email)}">${escapeHtml(lead.email)}</a></td></tr><tr><td><b>电话</b></td><td>${escapeHtml(lead.phone || '未提供')}</td></tr><tr><td><b>联系人企业</b></td><td>${escapeHtml(lead.companyName || '未提供')}</td></tr><tr><td><b>咨询内容</b></td><td style="white-space:pre-wrap">${escapeHtml(lead.message || '未提供')}</td></tr></table><p style="color:#718078;font-size:12px">产品：聚合物锂离子电池（示例） / DEMO-1260110 · 直接回复本邮件可联系访客。</p></div>`,
    });
    await query('UPDATE system_leads SET email_sent_at=NOW() WHERE id=?', [result.insertId]);
  } catch (error) {
    console.error(`[系统线索 ${result.insertId}] 通知邮件发送失败`, error);
  }
  res.status(201).json({ id: result.insertId, emailSent: true, message: '咨询已提交，我们会尽快与您联系' });
}));

router.post('/trace/:token/leads', leadLimiter, asyncHandler(async (req, res) => {
  const lead = parseLead(req.body);
  const rows = await query(
    `SELECT t.id AS trace_id,p.id AS product_id,p.product_name,p.model,c.id AS company_id,c.name AS company_name,
      ${SUBSCRIPTION_PUBLIC_EXPIRED_SQL} AS subscription_expired,
      recipient.email AS recipient_email,recipient.name AS recipient_name
     FROM traces t JOIN products p ON p.id=t.product_id AND p.deleted_at IS NULL AND p.status='published'
     JOIN companies c ON c.id=t.company_id AND c.status='active'
     LEFT JOIN users recipient ON recipient.id=COALESCE(c.lead_recipient_id,c.created_by) AND recipient.status='active'
     LEFT JOIN memberships recipient_membership ON recipient_membership.company_id=c.id AND recipient_membership.user_id=recipient.id
     WHERE t.token=? AND t.deleted_at IS NULL`, [req.params.token]);
  if (!rows.length) throw new HttpError(404, '追溯信息不存在或尚未发布');
  assertSubscriptionActive(rows[0]);
  const context = rows[0];
  if (!context.recipient_email || !context.recipient_name) throw new HttpError(400, '该企业暂未开放在线咨询，请通过页面中的企业联系方式联系');

  const result = await query(
    `INSERT INTO consultation_leads(company_id,product_id,trace_id,name,email,phone,company_name,message,recipient_email,ip_address)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    [context.company_id, context.product_id, context.trace_id, lead.name, lead.email, lead.phone || null,
      lead.companyName || null, lead.message || null, context.recipient_email, clientIp(req) || null]);
  let emailSent = false;
  try {
    await sendMail({
      to: context.recipient_email,
      replyTo: lead.email,
      subject: `新的产品咨询线索 · ${context.product_name} / ${context.model}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#17251e"><h2>新的产品咨询线索</h2><p>公开追溯页收到一条咨询，请及时跟进。</p><table cellpadding="8" style="border-collapse:collapse;width:100%;border:1px solid #e2e8e3"><tr><td><b>产品</b></td><td>${escapeHtml(context.product_name)} / ${escapeHtml(context.model)}</td></tr><tr><td><b>企业</b></td><td>${escapeHtml(context.company_name)}</td></tr><tr><td><b>联系人</b></td><td>${escapeHtml(lead.name)}</td></tr><tr><td><b>邮箱</b></td><td><a href="mailto:${escapeHtml(lead.email)}">${escapeHtml(lead.email)}</a></td></tr><tr><td><b>电话</b></td><td>${escapeHtml(lead.phone || '未提供')}</td></tr><tr><td><b>联系人企业</b></td><td>${escapeHtml(lead.companyName || '未提供')}</td></tr><tr><td><b>咨询内容</b></td><td style="white-space:pre-wrap">${escapeHtml(lead.message || '未提供')}</td></tr></table><p style="color:#718078;font-size:12px">追溯编号：${escapeHtml(req.params.token)} · 直接回复本邮件可联系客户。</p></div>`,
    });
    emailSent = true;
    await query('UPDATE consultation_leads SET email_sent_at=NOW() WHERE id=?', [result.insertId]);
  } catch (error) {
    console.error(`[线索 ${result.insertId}] 通知邮件发送失败`, error);
  }
  res.status(201).json({ id: result.insertId, emailSent, message: '咨询已提交，我们会尽快与您联系' });
}));

export default router;
