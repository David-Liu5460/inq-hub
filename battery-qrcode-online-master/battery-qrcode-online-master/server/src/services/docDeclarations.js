// DoC 符合性声明文件：企业维护签名库，产品开启开关并选用一份签名后，文件按当前数据实时生成（不落快照）。
// 注意：db.query 直接返回 rows 数组（不是 mysql2 的 [rows, fields]）；JSON 列会被 mysql2 解析成对象返回。
import { query } from '../db.js';
import { HttpError } from '../utils.js';
import { logSystem } from './auditLog.js';
import { DOC_FIELDS, cleanDocStamp } from '../../../shared/docConfig.js';
import { LANGUAGE_CODES } from '../../../shared/languages.js';
import { AUTO_TRANSLATE_TARGETS } from '../../../shared/autoTranslate.js';
import { cleanSignature } from '../../../shared/serviceAgreement.js';
import { findComplianceRow, serializeCompliance } from './companyCompliance.js';
import { getPublicDocProduct } from './publicTrace.js';
import { traceStatusCondition } from './traceRecycleBin.js';
import { serializeProduct } from './products.js';
import { isTranslationConfigured, translateFields } from './translator.js';

const text = (value, max = 190) => String(value ?? '').trim().slice(0, max);
/**
 * 声明文件里按语言展示的产品字段：产品自己的译文里取，取不到依次回退英文、中文原值。
 * 生产批次、序列号只有写成说明文字时才有译文（普通编号各语言通用，不会出现在译文里）。
 */
const LOCALIZED_PRODUCT_FIELDS = ['productName', 'category', 'productType', 'batchNo', 'serialNo'];

const asObject = (value) => {
  if (value == null) return {};
  if (typeof value === 'string') { try { return JSON.parse(value); } catch { return {}; } }
  return typeof value === 'object' && !Array.isArray(value) ? value : {};
};

const serializeSignature = (row) => ({
  id: row.id, name: row.name, nameEn: row.name_en || '', title: row.title || '', place: row.place || '',
  signature: row.signature, signedAt: row.signed_at, inUse: Number(row.in_use || 0), isDefault: Boolean(Number(row.is_default)),
  deletedAt: row.deleted_at || null,
});

/** 签名库里每份签名被多少个未删除产品选用（列表展示、删除前校验用）。 */
async function signatureUsage(companyId) {
  const rows = await query(
    'SELECT doc_signature_id,COUNT(*) AS total FROM products WHERE company_id=? AND deleted_at IS NULL AND doc_signature_id IS NOT NULL GROUP BY doc_signature_id',
    [companyId]);
  return new Map(rows.map((row) => [Number(row.doc_signature_id), Number(row.total)]));
}

/** 企业签名库列表：statuses=deleted 查看回收站，默认只看正常签名。 */
export async function listDocSignatures(companyId, statuses = null) {
  const filter = traceStatusCondition(statuses, 'ds');
  const rows = await query(`SELECT ds.* FROM doc_signatures ds WHERE ds.company_id=? AND ${filter} ORDER BY ds.id DESC`, [companyId]);
  const usage = await signatureUsage(companyId);
  return rows.map((row) => ({ ...serializeSignature(row), inUse: usage.get(Number(row.id)) || 0 }));
}

/**
 * 把签名的职务、地点翻译成全部目标语言并写回签名库（只做一次）。
 * translateProductFields 只接受产品定义里的字段名，这里用的是单语言的 translateFields。
 * 同一份签名并发生成文件时只跑一次；失败时打日志，文件里回退显示中文原文，下次再补译。
 */
const translating = new Map();
async function ensureSignatureTranslations(row) {
  if (Object.keys(asObject(row.translations)).length) return row;
  const source = Object.fromEntries(Object.entries({ title: row.title, place: row.place }).filter(([, value]) => text(value)));
  if (!Object.keys(source).length || !isTranslationConfigured()) return row;
  if (translating.has(Number(row.id))) return row;
  translating.set(Number(row.id), true);
  try {
    // 逐种目标语言翻译；某个语言失败只影响该语言（文件里回退显示中文），不影响其它语言
    const translations = {};
    for (const code of AUTO_TRANSLATE_TARGETS) {
      try {
        const result = await translateFields(source, code);
        const picked = Object.fromEntries(Object.keys(source)
          .filter((key) => text(result.fields?.[key]))
          .map((key) => [key, text(result.fields[key], 400)]));
        if (Object.keys(picked).length) translations[code] = picked;
      } catch (error) {
        logSystem('WARN', 'DoC 签名的职务、地点翻译失败，该语言回退显示中文', { signatureId: row.id, language: code, error: error?.message || String(error) }, { companyId: row.company_id });
      }
    }
    if (Object.keys(translations).length) {
      await query('UPDATE doc_signatures SET translations=? WHERE id=?', [JSON.stringify(translations), row.id]);
      return { ...row, translations };
    }
  } finally {
    translating.delete(Number(row.id));
  }
  return row;
}

/**
 * 新增一份签名：姓名必填，手写签名图经 cleanSignature 校验；签署日期取创建当天，写入声明文件。
 * 职务、地点的译文在后台补（不阻塞保存），期间声明文件里这两个字段先显示中文。
 */
export async function createDocSignature({ companyId, userId, body = {} }) {
  const name = text(body.name, 80);
  if (!name) throw new HttpError(400, '请填写签署人姓名');
  const signature = cleanSignature(body.signature);
  if (!signature) throw new HttpError(400, '请在线手写签名，或上传签名图片');
  const result = await query(
    'INSERT INTO doc_signatures(company_id,name,name_en,title,place,signature,created_by) VALUES(?,?,?,?,?,?,?)',
    [companyId, name, text(body.nameEn, 80) || null, text(body.title, 120) || null, text(body.place, 190) || null, signature, userId]);
  // 企业的第一份签名自动成为默认签名：产品开启声明文件时默认选用
  const counts = await query('SELECT COUNT(*) AS total FROM doc_signatures WHERE company_id=? AND deleted_at IS NULL', [companyId]);
  if (Number(counts[0].total) <= 1) await query('UPDATE doc_signatures SET is_default=1 WHERE id=?', [result.insertId]);
  const rows = await query('SELECT * FROM doc_signatures WHERE id=?', [result.insertId]);
  void ensureSignatureTranslations(rows[0]).catch((error) => logSystem('WARN', 'DoC 签名翻译任务异常', { signatureId: result.insertId, error: error?.stack || String(error) }, { companyId }));
  return serializeSignature(rows[0]);
}

/**
 * 设置企业默认签名（每家企业最多一份）：产品开启声明文件时默认选用。
 * label 为 false 时取消默认。签名不存在或不属于该企业时 404。
 */
export async function setDefaultDocSignature({ companyId, id, label = true }) {
  const rows = await query('SELECT id FROM doc_signatures WHERE id=? AND company_id=? AND deleted_at IS NULL', [id, companyId]);
  if (!rows.length) throw new HttpError(404, '签名不存在');
  const next = label ? 1 : 0;
  await query('UPDATE doc_signatures SET is_default=0 WHERE company_id=? AND is_default<>0', [companyId]);
  if (next) await query('UPDATE doc_signatures SET is_default=1 WHERE id=? AND company_id=? AND deleted_at IS NULL', [id, companyId]);
  const updated = await query('SELECT * FROM doc_signatures WHERE id=? AND deleted_at IS NULL', [id]);
  const usage = await signatureUsage(companyId);
  return { ...serializeSignature(updated[0]), inUse: usage.get(Number(id)) || 0 };
}

/** 删除签名：仍被产品选用时拒绝；移入回收站后不再参与默认签名与声明文件生成，可恢复。 */
export async function deleteDocSignature({ companyId, id, userId }) {
  const rows = await query('SELECT id FROM doc_signatures WHERE id=? AND company_id=? AND deleted_at IS NULL', [id, companyId]);
  if (!rows.length) throw new HttpError(404, '签名不存在');
  const usage = (await signatureUsage(companyId)).get(Number(id)) || 0;
  if (usage > 0) throw new HttpError(400, `有 ${usage} 个产品正在使用这份签名，请先在产品里改选其它签名`);
  await query('UPDATE doc_signatures SET deleted_at=NOW(),deleted_by=?,is_default=0 WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [userId, id, companyId]);
}

/** 从回收站恢复签名。 */
export async function restoreDocSignature({ companyId, id }) {
  const result = await query(
    'UPDATE doc_signatures SET deleted_at=NULL,deleted_by=NULL WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
    [id, companyId]);
  if (!result.affectedRows) throw new HttpError(404, '回收站中没有这份签名');
}

/** 产品保存时校验：所选签名必须属于本企业且未进入回收站。 */
export async function assertDocSignature(companyId, signatureId) {
  if (!signatureId) return;
  const rows = await query('SELECT id FROM doc_signatures WHERE id=? AND company_id=? AND deleted_at IS NULL', [signatureId, companyId]);
  if (!rows.length) throw new HttpError(400, '所选的声明文件签名不存在，请重新选择');
}

/** 企业的电子章：{ stamp }，stamp 为透明底电子章的 PNG data URL，没有时为空字符串。 */
export async function getCompanyDocStamp(companyId) {
  const rows = await query('SELECT doc_stamp FROM companies WHERE id=?', [companyId]);
  if (!rows.length) throw new HttpError(404, '企业不存在');
  return { stamp: cleanDocStamp(rows[0].doc_stamp) };
}

/**
 * 设置企业的电子章：全企业共用一个，盖在所有声明文件落款的签名旁。
 * stamp 为空表示取消盖章；只接受 PNG data URL（透明底在上传时由浏览器校验）。
 */
export async function setCompanyDocStamp({ companyId, stamp }) {
  const next = String(stamp ?? '');
  if (next && !cleanDocStamp(next)) throw new HttpError(400, '电子章格式不正确，请上传透明底的 PNG 图片');
  const result = await query('UPDATE companies SET doc_stamp=? WHERE id=?', [next || null, companyId]);
  if (!result.affectedRows) {
    const exists = await query('SELECT id FROM companies WHERE id=?', [companyId]);
    if (!exists.length) throw new HttpError(404, '企业不存在');
  }
  return { stamp: next, message: next ? '电子章已保存，声明文件落款处会自动盖章' : '已取消盖章' };
}

/**
 * 组装声明文件数据：内容全部取传入的当前值，由调用方决定来源
 * （后台预览取产品当前保存值，公开页取已发布快照）。固定文案与各语言的取值由前端按所选语言处理。
 * @param product serializeProduct 后的产品（带 translations）
 * @param company companies 表原始行
 * @param compliance serializeCompliance 后的企业配置
 * @param signature doc_signatures 表原始行（已确保带译文）
 * @param stampEnabled 产品是否盖章；不传时取 product.docStampEnabled（默认盖章，产品可以单独关闭）
 */
export function buildProductDoc({ product, company, compliance, signature, stampEnabled = product?.docStampEnabled !== false }) {
  const clauses = { zh: Object.fromEntries(DOC_FIELDS.map((field) => [field, text(compliance?.fields?.[field], 4000)])) };
  for (const code of LANGUAGE_CODES) {
    if (code === 'zh') continue;
    const fields = compliance?.translations?.[code];
    // 只带真正译出过的语言，避免出现「English」标签下是中文的情况
    const translated = Object.fromEntries(DOC_FIELDS.map((field) => [field, text(fields?.[field], 4000)]));
    if (DOC_FIELDS.some((field) => translated[field])) clauses[code] = translated;
  }
  // 产品名称、类别、类型：按语言取产品自己的译文
  const names = {};
  for (const [code, fields] of Object.entries(asObject(product.translations))) {
    const picked = Object.fromEntries(LOCALIZED_PRODUCT_FIELDS
      .filter((field) => text(fields?.[field]))
      .map((field) => [field, text(fields[field], 400)]));
    if (Object.keys(picked).length) names[code] = picked;
  }
  const signatureTranslations = asObject(signature.translations);
  const slug = text(product.model, 40).replace(/[^A-Za-z0-9\u4e00-\u9fff-]/g, '') || 'MODEL';
  return {
    docNo: `DC${company.id}-${slug}`,
    product: {
      model: text(product.model), productName: text(product.productName), category: text(product.category),
      productType: text(product.productType), chemistry: text(product.chemistry),
      nominalVoltage: text(product.nominalVoltage, 80), capacityMah: text(product.capacityMah, 80),
      weightG: text(product.weightG, 80), manufacturePlace: text(product.manufacturePlace),
      batchNo: text(product.batchNo, 120), serialNo: text(product.serialNo, 120),
      certifications: Array.isArray(product.certifications) ? product.certifications : [],
    },
    names,
    manufacturer: {
      name: text(company.name), nameEn: text(company.name_en), brand: text(company.brand),
      creditCode: text(company.credit_code, 80), address: text(company.address, 1000), addressEn: text(company.address_en, 1000),
      postalCode: text(company.postal_code, 20), contactPerson: text(company.contact_person, 80),
      contactPersonEn: text(company.contact_person_en, 80), phone: text(company.phone, 80), email: text(company.email, 190),
      website: text(company.website, 190),
    },
    euRepresentative: {
      name: text(company.eu_rep_name), address: text(company.eu_rep_address, 1000),
      contact: text(company.eu_rep_contact, 80), phone: text(company.eu_rep_phone, 80), email: text(company.eu_rep_email, 190),
    },
    clauses,
    signature: {
      signerName: text(signature.name, 80), signerNameEn: text(signature.name_en, 80),
      title: text(signature.title, 120), place: text(signature.place, 190),
      titleByLang: Object.fromEntries(Object.entries(signatureTranslations).map(([code, fields]) => [code, text(fields?.title, 200)]).filter(([, value]) => value)),
      placeByLang: Object.fromEntries(Object.entries(signatureTranslations).map(([code, fields]) => [code, text(fields?.place, 300)]).filter(([, value]) => value)),
      signedAt: signature.signed_at, image: signature.signature,
    },
    // 企业电子章：全企业共用，盖在落款的签名上；没有上传、或产品关闭了盖章时不显示
    stamp: { image: stampEnabled ? cleanDocStamp(company.doc_stamp) : '' },
  };
}

/** 企业资料 + DoC 统一条款 + 指定签名，组装成文件。 */
async function assembleDoc(product, companyId, signatureId) {
  const companyRows = await query('SELECT * FROM companies WHERE id=?', [companyId]);
  if (!companyRows.length) throw new HttpError(404, '企业不存在');
  const signatureRows = await query('SELECT * FROM doc_signatures WHERE id=? AND company_id=? AND deleted_at IS NULL', [signatureId, companyId]);
  if (!signatureRows.length) throw new HttpError(400, '请先为该产品选择声明文件签名');
  // 不在请求里等翻译（全部语言约需半分钟）：新增签名时已在后台预翻译；这里只对还没有译文的签名触发一次后台补译，本次先回退显示中文
  void ensureSignatureTranslations(signatureRows[0]).catch((error) => logSystem('WARN', 'DoC 签名翻译任务异常', { signatureId: signatureId, error: error?.stack || String(error) }, { companyId }));
  const signature = signatureRows[0];
  const compliance = serializeCompliance(await findComplianceRow(query, companyId));
  return buildProductDoc({ product, company: companyRows[0], compliance, signature });
}

/** 后台预览：取产品当前保存的数据（编辑后保存即可看到最新文件，不需要发布）。 */
export async function getProductDoc({ productId, companyId }) {
  const rows = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, companyId]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
  const product = serializeProduct(rows[0]);
  if (!product.docEnabled) throw new HttpError(400, '请先在产品编辑页的「合规声明区块」开启在线生成 DoC');
  return assembleDoc(product, companyId, product.docSignatureId);
}

/** 公开访问：产品内容取已发布快照（与访客看到的公开页一致），开关、所选签名与是否盖章取当前行。 */
export async function getPublicDocByToken(token) {
  const { product, companyId, signatureId, stampEnabled } = await getPublicDocProduct(text(token, 120));
  if (!signatureId) throw new HttpError(404, '声明文件未开启');
  // 公开页的产品来自发布快照（不含是否盖章），以产品当前行为准
  return assembleDoc({ ...product, docStampEnabled: stampEnabled }, companyId, signatureId);
}
