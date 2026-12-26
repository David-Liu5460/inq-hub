import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, transaction } from '../db.js';
import { config } from '../config.js';
import { authenticate, companyContext, invalidateUserSessions, isOwner, requireAdmin, requireOwner, requirePermission } from '../middleware/auth.js';
import { sendMail } from '../services/mailer.js';
import { seedDemoForCompany } from '../services/demoSeed.js';
import { asyncHandler, clientIp, HttpError, isEmail, isStrongPassword, maskEmail, maskPhone, normalizeEmail, pageParams, parseJson, randomToken, required } from '../utils.js';
import { agreementHtmlFor, describePlan, maskAgreementPrices, serializeAgreementReview, signAgreement, signablePlans } from '../services/serviceAgreement.js';
import { createPaymentProof, listPaymentProofs } from '../services/paymentProofs.js';
import { describePlanGroup } from '../services/planGroups.js';
import { normalizeTheme, normalizeThemeConfig } from '../../../shared/traceThemes.js';
import { normalizeSectionOrder } from '../../../shared/sectionOrder.js';
import { assertUniqueCompanyName, findCompanyByName, serializeDuplicateCompany } from '../services/companyNames.js';
import { normalizeWebsiteInput } from '../../../shared/websiteUrl.js';
import { isOwnAssetUrl } from '../services/richText.js';
import { findComplianceRow, saveCompliance, seedCompanyCompliance, serializeCompliance, translateAllCompliance } from '../services/companyCompliance.js';
import { bindLogContext, logEvent, requestContext } from '../services/auditLog.js';
import { API_TOKEN_EXPIRY_DAYS, API_TOKEN_EXPIRY_LABELS, API_TOKEN_SCOPE_LABELS, API_TOKEN_SCOPE_LEVELS, allowedTokenScopes, API_TOKEN_PERMISSION, createApiToken, listApiTokens, maxTokenScope, resumeApiToken, revealApiToken, revokeApiToken, updateApiTokenExpiry, updateApiTokenScope } from '../services/apiTokens.js';
import { mcpConnectionInfo } from '../services/mcpServer.js';
import { PREMIUM_PRICE, PREMIUM_UNIT } from '../../../shared/premium.js';
import { hashSharePassword, normalizeSharePassword } from '../services/attachmentShare.js';
import { bankAccountForViewer } from '../services/bankAccount.js';
import { invalidateDomainCache, normalizeCustomDomain, verifyCustomDomainForwarding } from '../services/customDomains.js';

const router = Router();
const permissions = ['edit', 'delete', 'publish', 'profile', 'leads', 'members', 'api_tokens'];
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// 欧盟授权代表（DoC 声明文件第 2 节用）：在「DoC 统一配置」页单独维护，[请求字段, 列名, 长度]
const EU_REP_FIELDS = [['euRepName', 'eu_rep_name', 190], ['euRepAddress', 'eu_rep_address', 2000], ['euRepContact', 'eu_rep_contact', 80], ['euRepPhone', 'eu_rep_phone', 80], ['euRepEmail', 'eu_rep_email', 190]];

/**
 * 邀请链接状态（公开接口）。不再把「已接受」「已过期」都报成「无效或已过期」：
 * status = pending（可接受）/ accepted（已被某账号接受，返回是谁、何时）/ expired（已过期）。
 */
router.get('/invitations/:token', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT i.email,i.expires_at,i.accepted_at,i.created_at,c.name AS company_name,u.id AS registered,u.name AS registered_name
     FROM invitations i JOIN companies c ON c.id=i.company_id
     LEFT JOIN users u ON u.email=i.email WHERE i.token=?`, [req.params.token]);
  if (!rows.length) throw new HttpError(404, '邀请链接无效');
  const row = rows[0];
  const base = { email: row.email, companyName: row.company_name, registered: Boolean(row.registered) };
  if (row.accepted_at) {
    return res.json({
      ...base, status: 'accepted', acceptedAt: row.accepted_at, acceptedBy: row.registered_name || row.email,
    });
  }
  if (new Date(row.expires_at) < new Date()) return res.json({ ...base, status: 'expired', expiresAt: row.expires_at, createdAt: row.created_at });
  res.json({ ...base, status: 'pending', expiresAt: row.expires_at });
}));

router.use(authenticate);

router.post('/invitations/:token/accept', asyncHandler(async (req, res) => {
  const result = await transaction(async (tx) => {
    const rows = await tx.query(
      `SELECT i.*,c.name AS company_name FROM invitations i JOIN companies c ON c.id=i.company_id
       WHERE i.token=? FOR UPDATE`, [req.params.token]);
    if (!rows.length) throw new HttpError(404, '邀请链接无效');
    const invite = rows[0];
    if (invite.accepted_at) {
      throw new HttpError(409, `账号 ${invite.email} 已于${String(invite.accepted_at).slice(0, 16).replace('T', ' ')}接受加入 ${invite.company_name} 的邀请，邀请链接只能使用一次`);
    }
    if (new Date(invite.expires_at) < new Date()) throw new HttpError(410, '邀请链接已过期，请联系企业管理员重新发送邀请');
    if (invite.email !== req.user.email) throw new HttpError(403, `该邀请仅限 ${invite.email} 使用`);
    await tx.query('INSERT IGNORE INTO memberships(company_id,user_id,role,permissions) VALUES(?,?,?,?)', [invite.company_id, req.user.id, 'member', JSON.stringify([])]);
    await tx.query('UPDATE invitations SET accepted_at=NOW() WHERE id=?', [invite.id]);
    return { companyId: invite.company_id, companyName: invite.company_name };
  });
  res.json({ ...result, message: '已成功加入企业' });
}));

// 新建企业前的名称查重：只返回打码后的创建人信息，引导用户走邀请加入流程
router.get('/check-name', asyncHandler(async (req, res) => {
  const name = String(req.query.name || '').trim().slice(0, 190);
  if (!name) { res.json({ exists: false }); return; }
  const existing = await findCompanyByName(query, name);
  res.json(existing ? serializeDuplicateCompany(existing, req.user.id) : { exists: false });
}));

router.get('/', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT c.*,m.role,m.permissions,creator.name AS creator_name,creator.email AS creator_email
     FROM memberships m JOIN companies c ON c.id=m.company_id
     LEFT JOIN users creator ON creator.id=c.created_by
     WHERE m.user_id=? ORDER BY c.id DESC`, [req.user.id]);
  res.json(rows.map((row) => {
    // 分享密码的哈希、企业域名验证令牌不下发；企业域名只告诉前端是否已启用
    const { share_password_hash, custom_domain_token, custom_domain, custom_domain_verified_at, ...safe } = row;
    // 对公收款账户：仅企业创建人可见（付款/续费属创建人职责），管理员与普通成员不下发
    return {
      ...safe,
      customDomain: custom_domain || null,
      customDomainVerified: Boolean(custom_domain && custom_domain_verified_at),
      sharePasswordSet: Boolean(share_password_hash),
      bankAccount: bankAccountForViewer(row, row.role === 'owner'),
      permissions: parseJson(row.permissions, []),
    };
  }));
}));

router.post('/', asyncHandler(async (req, res) => {
  const name = required(req.body.name, '请输入企业名称');
  // 列宽 190：超长在这里拦下并给出明确提示，而不是让数据库报「数据过长」变成服务器异常
  if (name.length > 190) throw new HttpError(400, '企业名称不能超过 190 个字符');
  const { companyId } = await transaction(async (tx) => {
    // 前端查重可被绕过，事务内再校验一次，避免同名企业重复创建
    await assertUniqueCompanyName(tx.query, name, req.user.id);
    const result = await tx.query(
      // 线索接收账号默认是企业创建人，后续可在「成员与企业」中改派
      `INSERT INTO companies(name,name_en,brand,credit_code,address,address_en,postal_code,phone,contact_person,contact_person_en,email,website,created_by,lead_recipient_id,plan_code,plan_expires_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'trial',DATE_ADD(NOW(),INTERVAL 7 DAY))`,
      // 联系人与企业邮箱默认取创建人账号信息，企业可在资料中随时修改
      [name, req.body.nameEn || null, req.body.brand || null, req.body.creditCode || null, req.body.address || null,
        req.body.addressEn || null, req.body.postalCode || null, req.body.phone || null,
        req.body.contactPerson || req.user.name || null, req.body.contactPersonEn || null,
        req.body.email || req.user.email || null, normalizeWebsiteInput(req.body.website, HttpError), req.user.id, req.user.id]);
    await tx.query('INSERT INTO memberships(company_id,user_id,role,permissions) VALUES(?,?,?,?)', [result.insertId, req.user.id, 'owner', JSON.stringify(permissions)]);
    // 新企业默认带一份脱敏示例产品与示例模板，便于直接体验产品字段和模板用法（服务内部幂等）。
    // 示例产品的多语言译文是随代码发布的固定译文，播种时直接写入，不再排队机器翻译
    await seedDemoForCompany(tx, result.insertId, req.user.id);
    // 企业级「安全与合规」统一配置：新企业默认带一份预置内容（与示例模板同一份文案），产品默认引用
    await seedCompanyCompliance(tx.query, result.insertId, req.user.id);
    return { companyId: result.insertId };
  });
  res.status(201).json({ id: companyId, planCode: 'trial', message: '企业创建成功，已获得 7 天免费试用，并生成 1 个预置产品（含型号二维码）与 1 个产品模板' });
}));

router.use('/:companyId', (req, res, next) => {
  req.headers['x-company-id'] = req.params.companyId;
  next();
}, companyContext);

/**
 * 套餐与服务协议：当前套餐、高级功能加购、可选购的套餐、已签署的协议（含最新一份的正文）。
 * 企业内所有成员都可查看。
 */
router.get('/:companyId/agreement', asyncHandler(async (req, res) => {
  const [company] = await query('SELECT * FROM companies WHERE id=?', [req.company.id]);
  if (!company) throw new HttpError(404, '企业不存在');
  const premiumExpiresAt = company.premium_expires_at;
  const premiumTime = premiumExpiresAt ? new Date(String(premiumExpiresAt).replace(' ', 'T')).getTime() : NaN;
  const rows = await query(
    `SELECT a.id,a.plan_code,a.plan_name,a.plan_price,a.plan_unit,a.agreement_no,a.signer_name,a.signed_at,
       a.review_status,a.review_remark,a.reviewed_at,r.name AS reviewed_by_name
     FROM company_agreements a LEFT JOIN users r ON r.id=a.reviewed_by
     WHERE a.company_id=? ORDER BY a.id DESC LIMIT 20`,
    [req.company.id]);
  const agreements = rows.map((row) => ({
    id: row.id,
    planCode: row.plan_code,
    planName: row.plan_name,
    planPrice: row.plan_price,
    planUnit: row.plan_unit,
    agreementNo: row.agreement_no,
    signerName: row.signer_name,
    signedAt: row.signed_at,
    ...serializeAgreementReview(row),
  }));
  let latest = null;
  if (agreements.length) {
    const [content] = await query('SELECT content FROM company_agreements WHERE id=? AND company_id=?', [agreements[0].id, req.company.id]);
    latest = { ...agreements[0], html: agreementHtmlFor({ ...agreements[0], content: content.content }) };
  }
  const owner = isOwner(req.company);
  const payload = {
    plan: describePlan(company),
    premium: { expiresAt: premiumExpiresAt, active: Number.isFinite(premiumTime) && premiumTime > Date.now() },
    // 套餐共享组（系统管理员配置）：企业内只读展示「与 xx 公司共享套餐」
    planGroup: await describePlanGroup(query, req.company.id),
    plans: signablePlans(),
    agreements,
    latest,
    // 价格、在线签约与付费凭证仅企业创建人可见 / 可操作
    canSign: owner,
    canViewPrice: owner,
  };
  res.json(owner ? payload : maskAgreementPrices(payload));
}));

// 付费凭证：仅企业创建人上传付款截图并查看实付金额，等待系统管理员审核；通过后自动开通或续费所选套餐
router.get('/:companyId/payment-proofs', requireOwner, asyncHandler(async (req, res) => {
  res.json({ items: await listPaymentProofs(query, req.company.id) });
}));

router.post('/:companyId/payment-proofs', requireOwner, asyncHandler(async (req, res) => {
  const proof = await createPaymentProof({ executor: query, companyId: req.company.id, userId: req.user.id, body: req.body });
  res.status(201).json({ proof, message: '付费凭证已提交，待系统管理员审核' });
}));

/** 读取某一份已签署协议的正文快照（正文含金额，仅创建人可读；仅审核通过后带乙方电子章）。 */
router.get('/:companyId/agreement/:id', requireOwner, asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT a.id,a.plan_code,a.plan_name,a.agreement_no,a.signer_name,a.signed_at,a.content,
       a.review_status,a.review_remark,a.reviewed_at,r.name AS reviewed_by_name
     FROM company_agreements a LEFT JOIN users r ON r.id=a.reviewed_by
     WHERE a.id=? AND a.company_id=?`,
    [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '协议不存在');
  const row = rows[0];
  res.json({
    id: row.id, planCode: row.plan_code, planName: row.plan_name, agreementNo: row.agreement_no,
    signerName: row.signer_name, signedAt: row.signed_at, html: agreementHtmlFor(row),
    ...serializeAgreementReview(row),
  });
}));

/**
 * 在线签署服务购买协议：甲方在线手写电子签名，正文（含签名图片）在服务端按当时的模板生成并保存快照。
 * 已购买套餐的按当前套餐签署；未购买的必须先选一个套餐（或选自定义、自填价格与服务期限），协议内容随所选套餐生成。
 */
router.post('/:companyId/agreement', requireOwner, asyncHandler(async (req, res) => {
  const signerName = String(req.body?.signerName || '').trim().slice(0, 80);
  if (!signerName) throw new HttpError(400, '请填写签署人姓名');
  const [company] = await query('SELECT * FROM companies WHERE id=?', [req.company.id]);
  if (!company) throw new HttpError(404, '企业不存在');
  const result = await signAgreement({
    row: company, planCode: req.body?.planCode, custom: req.body?.custom, signerName, signature: req.body?.signature,
    userId: req.user.id, ip: clientIp(req), executor: query,
  });
  if (!result) throw new HttpError(400, '请选择要购买的套餐');
  res.status(201).json({
    id: result.id, agreementNo: result.agreementNo, html: result.html, reviewStatus: result.reviewStatus,
    message: '协议已提交，待后台审核；审核通过后加盖电子章',
  });
}));

router.put('/:companyId', requirePermission('profile'), asyncHandler(async (req, res) => {
  const fields = ['name', 'name_en', 'brand', 'credit_code', 'address', 'address_en', 'postal_code', 'phone', 'contact_person', 'contact_person_en', 'email', 'website', 'logo_url'];
  const bodyKey = { name_en: 'nameEn', brand: 'brand', credit_code: 'creditCode', address_en: 'addressEn', postal_code: 'postalCode', contact_person: 'contactPerson', contact_person_en: 'contactPersonEn', logo_url: 'logoUrl' };
  const values = fields.map((field) => req.body[bodyKey[field] || field] ?? null);
  // 企业名称去掉首尾空白再校验：纯空白的名称与「名称为空」是同一回事，不能原样存进库
  values[0] = String(values[0] ?? '').trim();
  if (values[0].length > 190) throw new HttpError(400, '企业名称不能超过 190 个字符');
  values[fields.indexOf('website')] = normalizeWebsiteInput(req.body.website, HttpError);
  // 企业 Logo 只能引用本平台上传的图片，不接受任意外部图片地址
  if (values[fields.indexOf('logo_url')] && !isOwnAssetUrl(values[fields.indexOf('logo_url')])) {
    throw new HttpError(400, '企业 Logo 只能使用本平台上传的图片，不支持外部图片链接');
  }
  if (!values[0]) throw new HttpError(400, '企业名称不能为空');
  // 主题只在前端显式提交时更新，避免未传值时被 NULL 覆盖
  const params = [...values];
  const themeSuffix = req.body.theme == null ? '' : ',theme=?';
  if (req.body.theme != null) params.push(normalizeTheme(req.body.theme));
  const themeConfigSuffix = req.body.themeConfig == null ? '' : ',theme_config=?';
  if (req.body.themeConfig != null) params.push(JSON.stringify(normalizeThemeConfig(req.body.themeConfig)));
  // 公开档案模块展示顺序：仅在前端显式提交时更新
  const sectionOrderSuffix = req.body.sectionOrder == null ? '' : ',section_order=?';
  if (req.body.sectionOrder != null) params.push(JSON.stringify(normalizeSectionOrder(req.body.sectionOrder)));
  // 公开档案水印：仅在前端显式提交时更新，避免未传值时被覆盖成关闭
  const watermarkSuffix = req.body.watermarkEnabled == null ? '' : ',watermark_enabled=?,watermark_text=?';
  if (req.body.watermarkEnabled != null) {
    params.push(req.body.watermarkEnabled ? 1 : 0);
    params.push(String(req.body.watermarkText ?? '').trim().slice(0, 190) || null);
  }
  // 有害物质标题的「（除镉铅汞外）」说明：仅在前端显式提交时更新
  const hazardSuffix = req.body.hazardExclusionNote == null ? '' : ',hazard_exclusion_note=?';
  if (req.body.hazardExclusionNote != null) params.push(req.body.hazardExclusionNote ? 1 : 0);
  await query(`UPDATE companies SET ${fields.map((field) => `${field}=?`).join(',')}${themeSuffix}${themeConfigSuffix}${sectionOrderSuffix}${watermarkSuffix}${hazardSuffix} WHERE id=?`, [...params, req.company.id]);
  res.json({ message: '企业资料已更新' });
}));

/** 欧盟联系人资料：欧盟授权代表（名称、地址）与欧盟代理联系人（联系人、电话、邮箱），显示在 DoC 声明文件第 2 节。 */
router.get('/:companyId/eu-representative', requirePermission('profile'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT eu_rep_name,eu_rep_address,eu_rep_contact,eu_rep_phone,eu_rep_email FROM companies WHERE id=?', [req.company.id]);
  const row = rows[0] || {};
  res.json({ euRepName: row.eu_rep_name || '', euRepAddress: row.eu_rep_address || '', euRepContact: row.eu_rep_contact || '', euRepPhone: row.eu_rep_phone || '', euRepEmail: row.eu_rep_email || '' });
}));

/** 保存欧盟联系人（授权代表 + 代理联系人，均非必填）：只更新这五列，不触碰企业其它资料；全部留空即表示没有。与企业资料一样不受订阅到期限制。 */
router.put('/:companyId/eu-representative', requirePermission('profile'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const email = String(body.euRepEmail ?? '').trim().slice(0, 190);
  if (email && !isEmail(email)) throw new HttpError(400, '欧盟代理联系人邮箱格式不正确');
  const values = EU_REP_FIELDS.map(([key, , maxLength]) => (key === 'euRepEmail' ? email : String(body[key] ?? '').trim().slice(0, maxLength)) || null);
  await query(`UPDATE companies SET ${EU_REP_FIELDS.map(([, column]) => `${column}=?`).join(',')} WHERE id=?`, [...values, req.company.id]);
  res.json({ message: '欧盟联系人已保存' });
}));

/**
 * 企业自愿公开目录开关：只影响目录是否展示，不改企业资料。
 * 首次开启时记录公开时间；关闭即一键退出，再次开启刷新公开时间。
 */
const customDomainStatus = (row) => ({ customDomain: row.custom_domain || null, customDomainVerified: Boolean(row.custom_domain && row.custom_domain_verified_at) });

/**
 * 设置或清除企业域名（仅企业创建人）。保存后处于「待验证」：需调用验证接口确认该域名的请求已转发到本平台后才启用，
 * 修改域名会清空此前的验证结果并更换验证令牌。一个域名只能属于一家企业。
 */
router.put('/:companyId/custom-domain', requireOwner, asyncHandler(async (req, res) => {
  const domain = normalizeCustomDomain(req.body?.domain, HttpError);
  const [company] = await query('SELECT id,custom_domain,custom_domain_verified_at FROM companies WHERE id=?', [req.company.id]);
  if (!company) throw new HttpError(404, '企业不存在');
  if ((domain || null) === (company.custom_domain || null)) {
    // 域名没变：保留已有验证结果，不重复置为待验证
    res.json({ ...customDomainStatus(company), message: company.custom_domain_verified_at ? '企业域名没有变化，无需重新验证' : '企业域名没有变化，请验证转发' });
    return;
  }
  if (domain) {
    const taken = await query('SELECT id FROM companies WHERE custom_domain=? AND id<>? LIMIT 1', [domain, req.company.id]);
    if (taken.length) throw new HttpError(409, '该域名已被其他企业使用');
  }
  try {
    await query('UPDATE companies SET custom_domain=?,custom_domain_verified_at=NULL,custom_domain_token=? WHERE id=?',
      [domain, domain ? randomToken(16) : null, req.company.id]);
  } catch (error) {
    // 并发设置同一个域名时由唯一索引兜底
    if (error?.code === 'ER_DUP_ENTRY') throw new HttpError(409, '该域名已被其他企业使用');
    throw error;
  }
  invalidateDomainCache(req.company.id);
  logEvent('company.customDomain', domain ? `设置企业域名 ${domain}（待验证）` : '清除企业域名', { domain }, req, 'WARN');
  res.json({
    customDomain: domain,
    customDomainVerified: false,
    message: domain ? '企业域名已保存，验证转发通过后开始用于新生成的二维码' : '企业域名已清除，之后新生成的二维码使用平台域名',
  });
}));

/** 验证企业域名的请求是否已转发到本平台；通过后启用该域名。 */
router.post('/:companyId/custom-domain/verify', requireOwner, asyncHandler(async (req, res) => {
  const [company] = await query('SELECT id,custom_domain,custom_domain_token FROM companies WHERE id=?', [req.company.id]);
  if (!company?.custom_domain) throw new HttpError(400, '请先填写企业域名');
  let token = company.custom_domain_token;
  if (!token) {
    token = randomToken(16);
    await query('UPDATE companies SET custom_domain_token=? WHERE id=?', [token, req.company.id]);
  }
  const result = await verifyCustomDomainForwarding(company.custom_domain, token);
  if (!result.ok) throw new HttpError(400, `验证未通过：${result.reason}`);
  await query('UPDATE companies SET custom_domain_verified_at=NOW() WHERE id=?', [req.company.id]);
  invalidateDomainCache(req.company.id);
  logEvent('company.customDomainVerify', `企业域名 ${company.custom_domain} 验证通过`, { domain: company.custom_domain }, req);
  res.json({
    customDomain: company.custom_domain,
    customDomainVerified: true,
    message: '验证通过，之后新生成的二维码、短链接与标签二维码使用企业域名；此前已生成的链接不受影响',
  });
}));

router.put('/:companyId/directory', requirePermission('profile'), asyncHandler(async (req, res) => {
  const listed = Boolean(req.body?.directoryListed);
  await query(
    'UPDATE companies SET directory_listed=?, directory_listed_at=? WHERE id=?',
    [listed ? 1 : 0, listed ? new Date() : null, req.company.id]);
  res.json({
    directoryListed: listed,
    message: listed ? '已公开到企业目录，可随时关闭退出' : '已退出企业目录',
  });
}));

router.put('/:companyId/theme', requirePermission('profile'), asyncHandler(async (req, res) => {
  // 仅更新公开档案风格（主题 + 紧凑主题配色/版式），不影响企业其它资料
  const theme = normalizeTheme(req.body.theme);
  const themeConfig = normalizeThemeConfig(req.body.themeConfig);
  await query('UPDATE companies SET theme=?,theme_config=? WHERE id=?', [theme, JSON.stringify(themeConfig), req.company.id]);
  res.json({ message: '企业默认风格已保存', theme, themeConfig });
}));

// 企业级「安全与合规」统一配置：全企业一份内容、只翻译一次，产品默认引用（需要时单个板块单独配置）。
// 与产品翻译一样按产品编辑权限开放，不按套餐或次数限制。
router.get('/:companyId/compliance', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(serializeCompliance(await findComplianceRow(query, req.company.id)));
}));

router.put('/:companyId/compliance', requirePermission('edit'), asyncHandler(async (req, res) => {
  // 把本次请求的链路上下文带进保存流程与随后的后台翻译任务，任务日志可用同一个 Trace-ID 检索
  const result = await bindLogContext(requestContext(req), () => saveCompliance({ companyId: req.company.id, userId: req.user.id, body: req.body || {} }));
  res.json({ ...result, message: result.translationQueued ? '已保存，改动的板块正在后台翻译，完成后自动更新全部产品的公开页' : '已保存，全部产品的公开页已更新' });
}));

router.post('/:companyId/compliance/translate', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(await bindLogContext(requestContext(req), () => translateAllCompliance({ companyId: req.company.id })));
}));

router.put('/:companyId/lead-recipient', requireAdmin, asyncHandler(async (req, res) => {
  const userId = req.body.userId == null || req.body.userId === '' ? null : Number(req.body.userId);
  if (userId != null) {
    if (!Number.isInteger(userId) || userId <= 0) throw new HttpError(400, '请选择有效的线索接收账号');
    const members = await query(
      "SELECT u.id FROM memberships m JOIN users u ON u.id=m.user_id AND u.status='active' WHERE m.company_id=? AND u.id=?",
      [req.company.id, userId]);
    if (!members.length) throw new HttpError(400, '线索接收账号必须是本企业的有效成员');
  }
  await query('UPDATE companies SET lead_recipient_id=? WHERE id=?', [userId, req.company.id]);
  res.json({ userId, message: userId ? '线索接收账号已设置' : '已取消线索接收账号' });
}));

// 企业「分享密码」：仅企业管理员可设置。设置后，成员在公开追溯页上生成或查看附件的单独分享链接前必须输入这个密码
// （管理后台不受影响）。
// password 传空字符串表示清除密码。必须挂在 `/:companyId` 的企业上下文中间件之后（requireAdmin 依赖 req.company）。
router.put('/:companyId/share-password', requireAdmin, asyncHandler(async (req, res) => {
  const password = normalizeSharePassword(req.body?.password);
  await query('UPDATE companies SET share_password_hash=? WHERE id=?', [password ? await hashSharePassword(password) : null, req.company.id]);
  logEvent('company.sharePassword', password ? '设置分享密码' : '清除分享密码', {}, req, 'WARN');
  res.json({ sharePasswordSet: Boolean(password), message: password ? '分享密码已设置，在公开页生成或查看附件分享链接时需要输入' : '分享密码已清除' });
}));

router.get('/:companyId/leads', requirePermission('leads'), asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const [rows, count] = await Promise.all([
    query(`SELECT l.id,l.name,l.email,l.phone,l.company_name AS lead_company_name,l.message,l.recipient_email,l.email_sent_at,l.created_at,
      p.product_name,p.model,t.token AS trace_token
      FROM consultation_leads l
      LEFT JOIN products p ON p.id=l.product_id
      LEFT JOIN traces t ON t.id=l.trace_id
      WHERE l.company_id=? ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`,
      [req.company.id, pageSize, offset]),
    query('SELECT COUNT(*) AS total FROM consultation_leads WHERE company_id=?', [req.company.id]),
  ]);
  // 未加购高级功能时，客户联系方式打码展示，加购后完整展示
  const contactVisible = Boolean(req.company.premiumActive);
  const items = contactVisible ? rows : rows.map((row) => ({
    ...row,
    email: maskEmail(row.email),
    phone: maskPhone(row.phone),
    contactMasked: true,
  }));
  res.json({ items, contactVisible, total: count[0].total, page, pageSize });
}));

router.get('/:companyId/members', (req, res, next) => {
  if (['owner', 'admin'].includes(req.company.role) || req.company.permissions.includes('members')) return next();
  return next(new HttpError(403, '仅企业管理员或成员管理者可查看成员列表'));
}, asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT m.id,m.role,m.permissions,m.created_at,u.id AS user_id,u.name,u.email
     FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=? ORDER BY m.role='owner' DESC,m.id`, [req.company.id]);
  res.json(rows.map((row) => ({ ...row, userId: row.user_id, permissions: parseJson(row.permissions, []) })));
}));

router.put('/:companyId/members/:memberId/permissions', requirePermission('members'), asyncHandler(async (req, res) => {
  const selected = Array.isArray(req.body.permissions) ? req.body.permissions.filter((item) => permissions.includes(item)) : [];
  const rows = await query('SELECT role FROM memberships WHERE id=? AND company_id=?', [req.params.memberId, req.company.id]);
  if (!rows.length) throw new HttpError(404, '成员不存在');
  if (rows[0].role === 'owner') throw new HttpError(400, '创建人默认拥有全部权限');
  await query('UPDATE memberships SET permissions=? WHERE id=? AND company_id=?', [JSON.stringify(selected), req.params.memberId, req.company.id]);
  res.json({ message: '权限已更新' });
}));

// 企业管理员重置本企业成员密码；超级管理员账号不在此处重置
router.put('/:companyId/members/:memberId/password', requireAdmin, asyncHandler(async (req, res) => {
  if (!isStrongPassword(req.body.password)) throw new HttpError(400, '密码至少 8 位，且包含字母和数字');
  const rows = await query('SELECT user_id FROM memberships WHERE id=? AND company_id=?', [req.params.memberId, req.company.id]);
  if (!rows.length) throw new HttpError(404, '成员不存在');
  const targetId = rows[0].user_id;
  const users = await query('SELECT is_superuser FROM users WHERE id=?', [targetId]);
  if (!users.length) throw new HttpError(404, '账号不存在');
  if (users[0].is_superuser) throw new HttpError(400, '超级管理员账号请使用系统管理重置');
  await query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(req.body.password, 12), targetId]);
  // 重置后该成员的旧登录态全部失效，只能用新密码重新登录
  await invalidateUserSessions(targetId);
  res.json({ message: '密码已重置，该成员现有登录态已失效，可使用新密码登录' });
}));

router.delete('/:companyId/members/:memberId', requirePermission('members'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT role,user_id FROM memberships WHERE id=? AND company_id=?', [req.params.memberId, req.company.id]);
  if (!rows.length) throw new HttpError(404, '成员不存在');
  if (rows[0].role === 'owner') throw new HttpError(400, '请先转移创建人身份');
  await transaction(async (tx) => {
    await tx.query('DELETE FROM memberships WHERE id=? AND company_id=?', [req.params.memberId, req.company.id]);
    await tx.query('UPDATE companies SET lead_recipient_id=NULL WHERE id=? AND lead_recipient_id=?', [req.company.id, rows[0].user_id]);
  });
  res.json({ message: '成员已移出企业' });
}));

// ---- AI 访问令牌：成员为自己的账号创建，供 WorkBuddy / Claude 等 AI 客户端经 MCP 接入 ----
// 令牌以创建人的身份调用，只能访问产品查询 / 新建 / 修改 / 翻译 / 发布 / 版本回滚接口。
// 管理入口按「AI 访问令牌」权限开放：创建人 / 管理员默认拥有，其它成员由管理员在「成员与企业」里授权。
// MCP 是高级功能：企业需加购「高级功能包」才能创建令牌、才能接入；列表始终可看，便于管理已有令牌。
// 加购提示：金额仅创建人可见，管理员/普通成员只看到开通指引，不显示定价
const MCP_PREMIUM_REQUIRED_OWNER = `AI 客户端接入（MCP）是高级功能，需要企业加购「高级功能包」（${PREMIUM_PRICE} 元 / ${PREMIUM_UNIT}）后使用，请联系客服开通`;
const MCP_PREMIUM_REQUIRED_MEMBER = 'AI 客户端接入（MCP）是高级功能，需要企业加购「高级功能包」后使用，请联系企业创建人或客服开通';

router.get('/:companyId/api-tokens', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  const items = await listApiTokens(req.company.id, req.user.id);
  const premiumMessage = req.company.premiumActive
    ? null
    : (isOwner(req.company) ? MCP_PREMIUM_REQUIRED_OWNER : MCP_PREMIUM_REQUIRED_MEMBER);
  res.json({
    items, mcp: mcpConnectionInfo(), premiumActive: Boolean(req.company.premiumActive), premiumMessage,
    allowedScopes: allowedTokenScopes(req.company.role, req.company.permissions),
    expiryOptions: API_TOKEN_EXPIRY_DAYS.map((days) => ({ value: days, label: API_TOKEN_EXPIRY_LABELS[days] })),
  });
}));

router.post('/:companyId/api-tokens', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  if (!req.company.premiumActive) throw new HttpError(403, isOwner(req.company) ? MCP_PREMIUM_REQUIRED_OWNER : MCP_PREMIUM_REQUIRED_MEMBER);
  // 令牌权限不能超过创建人本人：没有「编辑信息」创建不了可修改令牌，没有「发布信息」创建不了可修改并发布令牌
  const maxScope = maxTokenScope(req.company.role, req.company.permissions);
  if (API_TOKEN_SCOPE_LEVELS[req.body?.scope] > API_TOKEN_SCOPE_LEVELS[maxScope]) {
    throw new HttpError(400, `令牌权限不能超过你本人：你当前最多只能创建「${API_TOKEN_SCOPE_LABELS[maxScope]}」令牌（可修改需要「编辑信息」权限，发布需要「发布信息」权限）`);
  }
  const { id, token } = await createApiToken({
    companyId: req.company.id, userId: req.user.id,
    name: req.body.name, scope: req.body.scope, expiresInDays: req.body.expiresInDays,
  });
  const [row] = await query('SELECT id,name,token_prefix,scope,expires_at,created_at FROM api_tokens WHERE id=?', [id]);
  logEvent('apiToken.create', '创建 AI 访问令牌', { tokenId: Number(id), name: row.name, scope: row.scope, expiresAt: row.expires_at }, req);
  res.status(201).json({ item: row, token, mcp: mcpConnectionInfo() });
}));

// 取回令牌明文：供「复制令牌」（填到 WorkBuddy 连接配置）与「复制配置」（带真实令牌的 MCP 配置）使用。会暴露令牌明文，按 WARN 级别留痕
router.get('/:companyId/api-tokens/:tokenId/config', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  const token = await revealApiToken(Number(req.params.tokenId), req.company.id, req.user.id);
  logEvent('apiToken.reveal', '复制 AI 访问令牌（明文）', { tokenId: Number(req.params.tokenId) }, req, 'WARN');
  res.json(mcpConnectionInfo(token));
}));

// 修改已发放令牌的权限：令牌明文不变，AI 客户端无需重新配置，保存后立即生效。
// 与创建一样，权限不能超过创建人本人当前的最高权限。
router.put('/:companyId/api-tokens/:tokenId/scope', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  const scope = req.body?.scope;
  const maxScope = maxTokenScope(req.company.role, req.company.permissions);
  if (API_TOKEN_SCOPE_LEVELS[scope] === undefined) throw new HttpError(400, '令牌权限无效');
  if (API_TOKEN_SCOPE_LEVELS[scope] > API_TOKEN_SCOPE_LEVELS[maxScope]) {
    throw new HttpError(400, `令牌权限不能超过你本人：你当前最多只能设置为「${API_TOKEN_SCOPE_LABELS[maxScope]}」（可修改需要「编辑信息」权限，发布需要「发布信息」权限）`);
  }
  const tokenId = Number(req.params.tokenId);
  const result = await updateApiTokenScope(tokenId, req.company.id, req.user.id, scope);
  logEvent('apiToken.scope', '修改 AI 访问令牌权限', {
    tokenId, name: result.name, from: result.previousScope, to: result.scope,
  }, req);
  res.json({
    item: { id: tokenId, scope: result.scope },
    message: result.unchanged ? '令牌权限未变化' : `令牌权限已改为「${API_TOKEN_SCOPE_LABELS[scope]}」，立即生效，AI 客户端无需重新配置`,
  });
}));

// 修改有效期（从当前时刻重新计算），令牌明文与权限不变，立即生效。
router.put('/:companyId/api-tokens/:tokenId/expiry', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  const tokenId = Number(req.params.tokenId);
  const result = await updateApiTokenExpiry(tokenId, req.company.id, req.user.id, req.body?.expiresInDays);
  logEvent('apiToken.expiry', '修改 AI 访问令牌有效期', { tokenId, expiresInDays: result.expiresInDays, expiresAt: result.expiresAt }, req);
  res.json({ item: result, message: `有效期已改为「${API_TOKEN_EXPIRY_LABELS[result.expiresInDays]}」，立即生效` });
}));

// 暂停是可逆的：恢复时令牌明文不变，AI 客户端配置无需改动。暂停且已过期的令牌可同时指定新有效期一步恢复。
router.post('/:companyId/api-tokens/:tokenId/resume', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  const tokenId = Number(req.params.tokenId);
  const ok = await resumeApiToken(tokenId, req.company.id, req.user.id, req.body?.expiresInDays);
  if (!ok) throw new HttpError(409, '恢复失败，请重试');
  logEvent('apiToken.resume', '恢复 AI 访问令牌', { tokenId, expiresInDays: req.body?.expiresInDays ?? null }, req);
  res.json({ message: '令牌已恢复使用，AI 客户端无需重新配置' });
}));

router.delete('/:companyId/api-tokens/:tokenId', requirePermission(API_TOKEN_PERMISSION), asyncHandler(async (req, res) => {
  const tokenId = Number(req.params.tokenId);
  const [row] = await query('SELECT id,name FROM api_tokens WHERE id=? AND company_id=? AND user_id=?', [tokenId, req.company.id, req.user.id]);
  if (!row) throw new HttpError(404, '令牌不存在');
  await revokeApiToken(tokenId, req.company.id, req.user.id);
  logEvent('apiToken.pause', '暂停 AI 访问令牌', { tokenId, name: row.name }, req);
  res.json({ message: '令牌已暂停使用，使用该令牌的 AI 客户端会立即失效；可在列表恢复' });
}));

router.post('/:companyId/transfer', requireAdmin, asyncHandler(async (req, res) => {
  if (req.company.role !== 'owner') throw new HttpError(403, '仅创建人可转移企业');
  const users = await query('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
  if (!(await bcrypt.compare(String(req.body.password || ''), users[0].password_hash))) throw new HttpError(400, '密码验证失败');
  const targetId = Number(req.body.userId);
  await transaction(async (tx) => {
    const targets = await tx.query('SELECT id FROM memberships WHERE company_id=? AND user_id=? FOR UPDATE', [req.company.id, targetId]);
    if (!targets.length) throw new HttpError(404, '目标账号不是本企业成员');
    await tx.query("UPDATE memberships SET role='member' WHERE company_id=? AND user_id=?", [req.company.id, req.user.id]);
    await tx.query("UPDATE memberships SET role='owner',permissions=? WHERE company_id=? AND user_id=?", [JSON.stringify(permissions), req.company.id, targetId]);
    // 创建人转移后，线索接收账号若仍是原创建人（或未设置），一并改派给新创建人
    await tx.query(
      'UPDATE companies SET created_by=?,lead_recipient_id=IF(lead_recipient_id IS NULL OR lead_recipient_id=?,?,lead_recipient_id) WHERE id=?',
      [targetId, req.user.id, targetId, req.company.id]);
  });
  res.json({ message: '企业创建人身份已转移' });
}));

router.post('/:companyId/invitations', requirePermission('members'), asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!isEmail(email)) throw new HttpError(400, '请输入有效邮箱');
  const members = await query(
    'SELECT u.id FROM users u JOIN memberships m ON m.user_id=u.id WHERE u.email=? AND m.company_id=?', [email, req.company.id]);
  if (members.length) throw new HttpError(409, '该邮箱对应账号已是企业成员');
  const token = randomToken();
  await query('INSERT INTO invitations(company_id,inviter_id,email,token,expires_at) VALUES(?,?,?,?,DATE_ADD(NOW(),INTERVAL 7 DAY))', [req.company.id, req.user.id, email, token]);
  const link = `${config.appUrl}/invite/${token}`;
  await sendMail({
    to: email,
    subject: `${req.company.name} 邀请您协作管理电池追溯信息`,
    html: `<div style="font-family:Arial,sans-serif;color:#17231e"><h2>${escapeHtml(req.company.name)}</h2><p>邀请您加入企业协作空间。链接 7 天内有效。</p><p><a href="${link}" style="color:#17634a">接受邀请</a></p><p>${link}</p></div>`,
  });
  const users = await query('SELECT id FROM users WHERE email=?', [email]);
  if (users.length) {
    await query('INSERT INTO notifications(user_id,type,title,content,data) VALUES(?,?,?,?,?)',
      [users[0].id, 'invitation', `邀请加入 ${req.company.name}`, '您收到一份企业协作邀请。', JSON.stringify({ token, companyId: req.company.id })]);
  }
  res.status(201).json({ token, link, registered: users.length > 0, message: '邀请已发送' });
}));

export default router;
