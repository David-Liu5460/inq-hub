/**
 * 复制产品的跨企业决策逻辑（纯函数，不依赖数据库，便于回归测试）。
 *
 * 源产品读取仍受当前企业上下文约束；目标企业单独校验，避免传入任意 companyId
 * 把产品写进自己无权限的企业。跨企业复制时还必须断开与源企业数据的外键关联。
 */

/**
 * 校验复制的目标企业。
 * - 目标就是当前企业：同企业复制，沿用既有行为，不再做成员校验。
 * - 其他企业：必须是当前用户所属、状态正常、订阅未过期且具备编辑权限的企业。
 *
 * @returns {{ok: boolean, crossCompany: boolean, error: string}}
 */
export function validateCopyTarget({ targetCompanyId, currentCompanyId, membership, permission = 'edit' }) {
  if (targetCompanyId === currentCompanyId) return { ok: true, crossCompany: false, error: '' };
  if (!membership) return { ok: false, crossCompany: true, error: '您不是该企业的成员，无法复制到该企业' };
  if (membership.companyStatus && membership.companyStatus !== 'active') {
    return { ok: false, crossCompany: true, error: '目标企业已被封禁，无法复制' };
  }
  if (membership.subscriptionExpired) {
    return { ok: false, crossCompany: true, error: '目标企业服务已到期，无法复制产品' };
  }
  const permissions = Array.isArray(membership.permissions) ? membership.permissions : [];
  if (!['owner', 'admin'].includes(membership.role) && !permissions.includes(permission)) {
    return { ok: false, crossCompany: true, error: '您在目标企业缺少编辑权限，无法复制' };
  }
  return { ok: true, crossCompany: true, error: '' };
}

/**
 * 跨企业复制需要置空的关联字段：
 * - template_id 指向源企业的产品模板（外键）；
 * - parent_product_id 指向源企业的父产品（外键 ON DELETE CASCADE），
 *   若原样带入，源企业删除父产品会连带删掉目标企业的副本。
 * 副本因此成为独立主产品，型号唯一性按目标企业重新校验。
 */
export function crossCompanyLinkOverrides(crossCompany) {
  return crossCompany ? { template_id: null, parent_product_id: null } : {};
}

/**
 * 按列取复制值。overrides 中显式给出的 null 必须生效，
 * 不能用 `??` 取值（null ?? 源值 会回退成源值，导致关联字段没被断开）。
 */
export function copyColumnValues(columns, source, overrides) {
  return columns.map((column) => (
    Object.prototype.hasOwnProperty.call(overrides, column) ? overrides[column] : source[column]
  ));
}

/**
 * 复制产品的译文处理：译文列随复制一并写入（内容与源产品完全一致，副本不用再重翻）。
 * 名称变化时，各语言的产品名译文仍是源产品的旧名——丢弃让它按新名称单独重翻。
 * @param {object|string|null} translations 源产品译文（对象或 JSON 文本）
 * @param {boolean} nameChanged 复制时填写的名称是否与源产品不同
 * @returns {object|null} 名称未变返回原值；名称变了返回去掉产品名译文后的译文
 */
export function copyProductTranslations(translations, nameChanged) {
  if (!nameChanged) return translations ?? null;
  let source = translations;
  if (typeof source === 'string') {
    try { source = JSON.parse(source); } catch { source = null; }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const next = {};
  for (const [language, fields] of Object.entries(source)) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
    const { productName, ...rest } = fields;
    if (Object.keys(rest).length) next[language] = rest;
  }
  return next;
}

/**
 * 复制产品的翻译基线（「译文对应的中文源」）：与译文同规则随复制一并带走，
 * 副本之后修改中文内容时，编辑页按基线对比发现改动并重翻对应字段。
 * 名称变化时丢弃产品名的旧基线，与 copyProductTranslations 丢弃旧产品名译文配套。
 */
export function copyTranslatedSource(source, nameChanged) {
  let parsed = source;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = null; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  if (!nameChanged) return parsed;
  const { productName, ...rest } = parsed;
  return Object.keys(rest).length ? rest : null;
}

/** 已完成的翻译状态可以随复制继承：副本首次发布不会再把 24 种语言全量重翻一遍。 */
export function inheritableTranslationStatus(status) {
  return status === 'done' || status === 'failed';
}
