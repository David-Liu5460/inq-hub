import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError } from '../utils.js';
import { MAX_CHILD_PRODUCTS, productFields } from './products.js';
import { TRANSLATABLE_FIELDS } from '../../../shared/languages.js';
import { isAutoTranslatableField } from '../../../shared/autoTranslate.js';
import { COMPLIANCE_FIELDS } from '../../../shared/companyCompliance.js';
import { API_TOKEN_SCOPE_LEVELS } from './apiTokens.js';

/**
 * MCP 服务：AI 客户端（WorkBuddy / Claude 等）经 MCP 协议查询与批量修改产品。
 * 工具本身不直连数据库，而是在服务器内部逐个调用现有产品接口（携带调用方的访问令牌），
 * 权限、乐观锁、校验、翻译排队、审计日志全部沿用，不另起一套业务逻辑。
 */
export const MCP_MAX_CHANGES = 50;
export const MCP_MAX_FIELDS = 20;
const API_ORIGIN = `http://127.0.0.1:${config.port}`;
const HTTP_TIMEOUT_MS = 30000;

/** MCP 可以修改的字段：只开放结构简单的字段。内容板块（三模式富文本 / 逐项 / 轮播）与译文结构复杂，不开放。 */
export const MCP_EDITABLE_FIELDS = {
  productName: { label: '产品名称', type: 'string' },
  productNameEn: { label: '产品名称（英文）', type: 'string' },
  internalName: { label: '对内命名', type: 'string' },
  customerName: { label: '客户名称', type: 'string', hint: '仅内部管理使用，用于按客户分组子产品' },
  model: { label: '产品型号', type: 'string', hint: '同一企业的主产品中唯一' },
  batchNo: { label: '生产批次', type: 'string' },
  customerOrderNo: { label: '客户单号', type: 'string' },
  category: { label: '电池类别', type: 'string', hint: '内置写法如「便携式电池 / Portable battery」' },
  productType: { label: '产品类型', type: 'string' },
  chemistry: { label: '化学体系', type: 'string' },
  manufacturingDate: { label: '生产日期', type: 'string' },
  manufacturePlace: { label: '生产地点', type: 'string' },
  serialNo: { label: '序列号', type: 'string' },
  version: { label: '版本号', type: 'string' },
  weightG: { label: '重量', type: 'string' },
  nominalVoltage: { label: '标称电压', type: 'string' },
  capacityMah: { label: '额定容量', type: 'string' },
  energyWh: { label: '额定能量', type: 'string' },
  dimensions: { label: '尺寸', type: 'string' },
  inpNo: { label: '法规编号', type: 'string' },
  reportNo: { label: '检测报告号', type: 'string' },
  cycleLife: { label: '循环寿命', type: 'string' },
  chargeCurrent: { label: '充电电流', type: 'string' },
  dischargeCurrent: { label: '放电电流', type: 'string' },
  maxChargeCurrent: { label: '最大充电电流', type: 'string' },
  maxDischargeCurrent: { label: '最大放电电流', type: 'string' },
  chargeCutoffVoltage: { label: '充电截止电压', type: 'string' },
  dischargeCutoffVoltage: { label: '放电截止电压', type: 'string' },
  chargeTemp: { label: '充电温度', type: 'string' },
  dischargeTemp: { label: '放电温度', type: 'string' },
  storageTemp: { label: '存储温度', type: 'string' },
  thicknessExpansion: { label: '厚度膨胀', type: 'string' },
  customSpecifications: { label: '自定义规格', type: 'array', item: '每项 { name: 名称, value: 值 }' },
  hazardousSubstances: { label: '有害物质', type: 'array', item: '每项 { name: 名称, formula?: 化学式, result: 检测结果 }' },
  otherHazardousSubstances: { label: '有害物质（除铅镉汞以外）', type: 'array', item: '每项 { name: 名称, formula?: 化学式, result: 检测结果 }' },
  rawMaterials: { label: '关键原材料', type: 'array', item: '每项 { name: 名称, percentage?: 占比 }' },
  recycledContent: { label: '回收成分', type: 'array', item: '每项 { name: 名称, percentage?: 占比 }' },
  extinguishingAgents: { label: '灭火剂', type: 'string[]' },
  certifications: { label: '合规认证', type: 'string[]' },
  carbonFootprintKgCo2e: { label: '碳足迹（kgCO2e）', type: 'number' },
};

const EDITABLE_KEYS = new Set(Object.keys(MCP_EDITABLE_FIELDS));
const EDITABLE_TEXT = Object.entries(MCP_EDITABLE_FIELDS)
  .map(([key, field]) => `${key}（${field.label}${field.item ? `，${field.item}` : field.type === 'string[]' ? '，字符串数组' : ''}）`)
  .join('、');

/** 给 AI 客户端看的连接配置：请求头带访问令牌，值用环境变量引用，避免明文写进配置文件。 */
export function mcpConnectionInfo(token) {
  const url = `${config.appUrl}/mcp`;
  return {
    url,
    // 带上令牌时生成可直接粘贴的配置；不带时只给占位符（列表页不能泄露明文）
    config: {
      mcpServers: {
        'battery-qrcode': { type: 'http', url, headers: { Authorization: `Bearer ${token || '${BATTERY_MCP_TOKEN}'}` } },
      },
    },
  };
}

/**
 * 服务器内部调用产品接口：携带调用方的访问令牌与企业，走完整的鉴权、权限、限流与审计链路。
 * 失败时抛出带 status / message 的错误，由工具层转成给 AI 看的说明。
 */
export async function callProductApi({ token, companyId, traceId }, { method, path, body }) {
  let response;
  try {
    response = await fetch(`${API_ORIGIN}/api${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'x-company-id': String(companyId),
        ...(traceId ? { 'x-trace-id': traceId } : {}),
        'user-agent': 'battery-qrcode-mcp',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
  } catch (error) {
    throw new HttpError(502, `内部调用产品接口失败：${error?.message || error}`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new HttpError(response.status, data?.message || `产品接口返回 ${response.status}`);
    error.details = data?.details;
    throw error;
  }
  return data;
}

const isEmpty = (value) => value == null || value === '' || (Array.isArray(value) && value.length === 0);
/** 稳定序列化：对象键排序、去掉空值，用于判断数组 / 对象字段是否真的改了。 */
const stable = (value) => {
  if (isEmpty(value)) return 'null';
  if (Array.isArray(value)) return `[${value.filter((item) => !isEmpty(item)).map(stable).join(',')}]`;
  if (typeof value === 'object') return `{${Object.entries(value).filter(([, item]) => !isEmpty(item))
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${key}:${stable(item)}`).join(',')}}`;
  return JSON.stringify(String(value).trim());
};
const normalizeNew = (key, value) => {
  if (isEmpty(value)) return null;
  if (MCP_EDITABLE_FIELDS[key]?.type === 'number') {
    if (!Number.isFinite(Number(value))) throw new HttpError(400, `${key} 必须为数字`);
    return Number(value);
  }
  return typeof value === 'string' ? value.trim() : value;
};

/**
 * 计算一次修改实际会改动哪些字段。
 * @returns {{ patch: Object.<string, *> , changes: Array<{ field, label, from, to }> }}
 */
export function diffProductFields(detail, fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new HttpError(400, 'fields 必须是对象');
  const keys = Object.keys(fields);
  if (!keys.length) throw new HttpError(400, 'fields 不能为空');
  if (keys.length > MCP_MAX_FIELDS) throw new HttpError(400, `单个产品一次最多修改 ${MCP_MAX_FIELDS} 个字段`);
  const unknown = keys.filter((key) => !EDITABLE_KEYS.has(key));
  if (unknown.length) {
    throw new HttpError(400, `不支持修改字段：${unknown.join('、')}。可修改字段：${EDITABLE_TEXT}`);
  }
  const patch = {};
  const changes = [];
  for (const key of keys) {
    const next = normalizeNew(key, fields[key]);
    if (stable(next) === stable(detail[key])) continue;
    patch[key] = next;
    changes.push({ field: key, label: MCP_EDITABLE_FIELDS[key].label, from: isEmpty(detail[key]) ? null : detail[key], to: next });
  }
  return { patch, changes };
}

/**
 * 保存接口是整体替换（没带的字段会被清空），所以要把产品当前的全部表单字段原样带回去，再叠加本次改动。
 * 改到中文内容时请求后台翻译：只翻本次改动的可翻译字段。
 */
export function buildProductSaveBody(detail, patch) {
  const body = {};
  for (const key of Object.keys(productFields)) {
    if (Object.hasOwn(detail, key)) body[key] = detail[key];
  }
  Object.assign(body, patch);
  // productNameEn 与 translations.en.productName 是同一份数据的两个入口（镜像字段）。
  // 保存接口整体替换且会把产品当前值原样带回，若两者不一致（历史数据 / 后台改过人工译文），
  // 服务端只能二选一，表现为「改了一个被另一个覆盖」。这里在发出请求前把两者对齐：
  // 本次明确改了英文名就以新值为准，否则以人工维护的译文为准回填 productNameEn。
  const englishName = patch.productNameEn !== undefined
    ? patch.productNameEn
    : body.translations?.en?.productName ?? body.productNameEn;
  if (englishName !== undefined) {
    body.productNameEn = englishName;
    body.translations = {
      ...(body.translations || {}),
      en: { ...(body.translations?.en || {}), productName: englishName },
    };
  }
  // 模板不随保存改变：请求里不带 templateId 会被清空
  if (detail.templateId != null) body.templateId = detail.templateId;
  body.lockVersion = detail.lockVersion;
  // 普通批次号是各语言通用的编码：通过接口修改批次号时不发起翻译
  const translated = Object.keys(patch).filter((key) => TRANSLATABLE_FIELDS.includes(key) && isAutoTranslatableField(key, patch[key]));
  if (translated.length) {
    body.requestTranslation = true;
    body.translationFields = translated;
  }
  return body;
}

const statusText = (item) => {
  if (item.deletedAt) return '已删除';
  if (item.status === 'published') return item.reviewStatus === 'approved' ? '已发布' : '已发布，有未发布修改';
  return { draft: '草稿', pending: '待发布' }[item.status] || item.status || '';
};
const briefDate = (value) => (value ? String(value).replace('T', ' ').slice(0, 16) : null);
const summarize = (item) => ({
  productId: Number(item.id),
  model: item.model || '',
  productName: item.productName || '',
  internalName: item.internalName || '',
  customerName: item.customerName || '',
  // 子产品的型号通常与父产品相同，用 parentProductId / isChild 区分，避免 AI 改错对象
  parentProductId: item.parentProductId ? Number(item.parentProductId) : null,
  isChild: Boolean(item.parentProductId),
  batchNo: item.batchNo || '',
  customerOrderNo: item.customerOrderNo || '',
  status: statusText(item),
  updatedAt: briefDate(item.updatedAt),
});
const showChange = (change) => ({ 字段: change.field, 名称: change.label, 原值: change.from, 新值: change.to });

/** 列表接口每页最多 10 条；按精确值定位时翻页查找，避免目标排在后面的产品漏掉。 */
const LIST_PAGE_SIZE = 10;
const ACTIVE_STATUSES = 'draft,pending,published,edited';

async function findProductBy(callApi, params, match, label) {
  for (let page = 1; page <= 10; page += 1) {
    const query = new URLSearchParams({ ...params, page: String(page), pageSize: String(LIST_PAGE_SIZE), statuses: ACTIVE_STATUSES });
    const data = await callApi({ method: 'GET', path: `/products?${query}` });
    const found = (data.items || []).find(match);
    if (found) return callApi({ method: 'GET', path: `/products/${found.id}` });
    if ((data.items || []).length < LIST_PAGE_SIZE || page * LIST_PAGE_SIZE >= Number(data.total || 0)) break;
  }
  throw new HttpError(404, `未找到${label}产品（回收站中的产品不能操作）`);
}

/**
 * 定位产品详情：
 * - productId：主产品、子产品都能直接定位（推荐，最精确）；
 * - parentId + internalName / model：在指定主产品下定位子产品（子产品型号常与父产品相同，对内命名才是区分）；
 * - model：按型号定位主产品（型号在顶层产品中唯一）。
 * @throws {HttpError} 找不到、参数无效或产品已删除
 */
export async function resolveTarget(callApi, target) {
  if (target?.productId) {
    if (!Number.isInteger(target.productId) || target.productId <= 0) throw new HttpError(400, 'productId 无效');
    const detail = await callApi({ method: 'GET', path: `/products/${target.productId}` });
    if (detail.deletedAt) throw new HttpError(400, '该产品已删除，不能操作');
    return detail;
  }
  const parentId = Number(target?.parentId);
  if (Number.isInteger(parentId) && parentId > 0) {
    const parent = await callApi({ method: 'GET', path: `/products/${parentId}` });
    if (parent.deletedAt || parent.parentProductId) throw new HttpError(400, 'parentId 必须是未删除的主产品（子产品下不能再有子产品）');
    const internalName = String(target?.internalName || '').trim().toLowerCase();
    const model = String(target?.model || '').trim().toLowerCase();
    if (!internalName && !model) throw new HttpError(400, '定位子产品需要提供 internalName 或 model');
    const keyword = internalName || model;
    return findProductBy(
      callApi,
      { parentId: String(parentId), keyword },
      (item) => internalName
        ? String(item.internalName || '').trim().toLowerCase() === internalName
        : String(item.model || '').trim().toLowerCase() === model,
      `父产品 ${parentId} 下对内命名为「${keyword}」的子`,
    );
  }
  if (target?.parentId != null) throw new HttpError(400, 'parentId 无效');
  const model = String(target?.model || '').trim();
  if (!model) throw new HttpError(400, '需要提供 productId 或 model（主产品）；定位子产品请提供 parentId + internalName（或 model）');
  return findProductBy(
    callApi,
    { keyword: model },
    (item) => String(item.model || '').trim().toLowerCase() === model.toLowerCase(),
    `型号为「${model}」的主`,
  );
}

const failure = (index, error) => ({
  index,
  result: 'error',
  message: error?.message || String(error),
  // 版本冲突：带上最新内容与最后修改人，方便 AI 重新读取后再改
  ...(error?.details?.conflict && error.details.latest
    ? { conflict: { lockVersion: error.details.latest.lockVersion, updatedAt: error.details.latest.updatedAt, updatedBy: error.details.latest.updatedBy } }
    : {}),
});

/**
 * 批量修改：对每个产品先读最新内容、算出差异；apply 为 false（默认）时只返回预览。
 * 逐个执行、逐个返回结果，单个失败不影响其它产品。
 */
export async function runProductUpdates({ callApi, changes, apply = false }) {
  if (!Array.isArray(changes) || !changes.length) throw new HttpError(400, 'changes 不能为空');
  if (changes.length > MCP_MAX_CHANGES) throw new HttpError(400, `单次最多修改 ${MCP_MAX_CHANGES} 个产品`);
  const results = [];
  for (const [index, change] of changes.entries()) {
    try {
      const detail = await resolveTarget(callApi, change);
      const { patch, changes: diff } = diffProductFields(detail, change.fields);
      const base = { index, productId: Number(detail.id), model: detail.model, productName: detail.productName };
      if (!diff.length) {
        results.push({ ...base, result: 'unchanged', message: '内容与当前一致，无需修改' });
        continue;
      }
      if (!apply) {
        results.push({ ...base, result: 'preview', changes: diff.map(showChange) });
        continue;
      }
      const saved = await callApi({ method: 'PUT', path: `/products/${detail.id}`, body: buildProductSaveBody(detail, patch) });
      results.push({
        ...base,
        result: 'saved',
        changes: diff.map(showChange),
        lockVersion: saved.lockVersion,
        translationQueued: Boolean(saved.translationQueued),
        message: saved.message,
      });
    } catch (error) {
      results.push(failure(index, error));
    }
  }
  return { apply, total: results.length, results };
}

export const MCP_MAX_CREATES = 20;

/**
 * 新建产品的请求体：只接受可修改字段 + 必填的产品名称与型号；内容板块留空，企业统一配置的板块默认继承。
 * asDraft=true 存为草稿：平台默认「新建即发布首版并签发二维码」，AI 新建的产品要等人确认后再发布。
 */
export function buildProductCreateBody(fields) {
  const { patch } = diffProductFields({}, fields);
  if (!patch.productName) throw new HttpError(400, '产品名称（productName）为必填项');
  if (!patch.model) throw new HttpError(400, '产品型号（model）为必填项');
  return { ...patch, inheritedFields: [...COMPLIANCE_FIELDS], asDraft: true };
}

/**
 * 批量新建：默认只预览（校验字段、检查型号是否重复）；apply=true 才真正创建。
 * 默认存为草稿；publish=true 且令牌有发布权限时走平台默认的「新建即发布首版」，没有发布权限的令牌会被服务端强制存为草稿。
 */
export async function runProductCreates({ callApi, products, publish = false, apply = false }) {
  if (!Array.isArray(products) || !products.length) throw new HttpError(400, 'products 不能为空');
  if (products.length > MCP_MAX_CREATES) throw new HttpError(400, `单次最多新建 ${MCP_MAX_CREATES} 个产品`);
  const seen = new Set();
  const results = [];
  for (const [index, item] of products.entries()) {
    try {
      const body = buildProductCreateBody(item.fields);
      const model = String(body.model).trim().toLowerCase();
      if (seen.has(model)) throw new HttpError(400, '本批次里有重复的型号');
      seen.add(model);
      const existing = await callApi({ method: 'GET', path: `/products?keyword=${encodeURIComponent(body.model)}&pageSize=10&statuses=draft,pending,published,edited,deleted` });
      if ((existing.items || []).some((product) => String(product.model || '').trim().toLowerCase() === model)) {
        throw new HttpError(409, `型号「${body.model}」已存在，型号在同一企业内必须唯一`);
      }
      const fields = Object.fromEntries(Object.entries(body).filter(([key]) => EDITABLE_KEYS.has(key)));
      if (!apply) {
        results.push({ index, result: 'preview', model: body.model, fields, willPublish: publish, message: publish ? '将新建并直接发布首版' : '将新建为草稿，需确认后再发布' });
        continue;
      }
      const created = await callApi({ method: 'POST', path: '/products', body: { ...body, asDraft: !publish } });
      results.push({
        index,
        result: 'created',
        productId: Number(created.id),
        model: body.model,
        published: Boolean(created.autoPublished),
        translationQueued: Boolean(created.translationQueued),
        message: created.message,
      });
    } catch (error) {
      results.push({ ...failure(index, error), model: item?.fields?.model || '' });
    }
  }
  return { apply, publish, total: results.length, results };
}

/**
 * 批量新建子产品：复制父产品的全部内容与附件，生成独立草稿（不自动发布）。
 * fields 给定时在复制基础上叠加字段改动；默认只预览，apply=true 才真正创建。
 */
export async function runChildProductCreates({ callApi, parentId, children, apply = false }) {
  if (!Number.isInteger(parentId) || parentId <= 0) throw new HttpError(400, 'parentId 无效，必须指定主产品');
  if (!Array.isArray(children) || !children.length) throw new HttpError(400, 'children 不能为空');
  if (children.length > MCP_MAX_CREATES) throw new HttpError(400, `单次最多新建 ${MCP_MAX_CREATES} 个子产品`);
  const parent = await callApi({ method: 'GET', path: `/products/${parentId}` });
  if (parent.deletedAt) throw new HttpError(400, '该主产品已删除，不能添加子产品');
  if (parent.parentProductId) throw new HttpError(400, '子产品下不能再添加子产品');
  const current = await callApi({ method: 'GET', path: `/products?parentId=${parentId}&page=1&pageSize=${LIST_PAGE_SIZE}&statuses=${ACTIVE_STATUSES}` });
  const existingCount = Number(current.total || 0);
  if (existingCount + children.length > MAX_CHILD_PRODUCTS) {
    throw new HttpError(400, `该主产品已有 ${existingCount} 个子产品，再加 ${children.length} 个将超过 ${MAX_CHILD_PRODUCTS} 个上限`);
  }
  const seen = new Set();
  const plans = children.map((item, index) => {
    const internalName = String(item?.internalName || '').trim();
    if (!internalName) throw new HttpError(400, `第 ${index + 1} 个子产品缺少 internalName（对内命名，例如「客户 A · 欧盟版」）`);
    const key = internalName.toLowerCase();
    if (seen.has(key)) throw new HttpError(400, `本批次对内命名重复：${internalName}`);
    seen.add(key);
    const customerName = String(item?.customerName || '').trim().slice(0, 190) || null;
    // 对内命名与客户名称在 children[] 顶层维护，避免与 fields 里的同名字段冲突
    const fields = { ...(item.fields || {}) };
    delete fields.internalName;
    delete fields.customerName;
    const diff = Object.keys(fields).length ? diffProductFields({}, fields) : { patch: {}, changes: [] };
    return { internalName, customerName, fields, patch: diff.patch, changes: diff.changes };
  });
  const results = [];
  for (const [index, plan] of plans.entries()) {
    try {
      if (!apply) {
        results.push({
          index, result: 'preview', internalName: plan.internalName,
          changes: plan.changes.map(showChange),
          message: `将复制主产品内容与附件，新建为草稿子产品「${plan.internalName}」${plan.changes.length ? '，并叠加字段改动' : ''}`,
        });
        continue;
      }
      const created = await callApi({ method: 'POST', path: `/products/${parentId}/children`, body: { internalName: plan.internalName, customerName: plan.customerName } });
      const detail = await callApi({ method: 'GET', path: `/products/${created.id}` });
      let saved = null;
      if (Object.keys(plan.patch).length) {
        saved = await callApi({ method: 'PUT', path: `/products/${created.id}`, body: buildProductSaveBody(detail, plan.patch) });
      }
      results.push({
        index, result: 'created', productId: Number(created.id), parentProductId: parentId,
        internalName: plan.internalName, model: detail.model || '',
        published: false, changes: plan.changes.map(showChange),
        lockVersion: saved?.lockVersion ?? detail.lockVersion,
        message: created.message || '已新建子产品（草稿）',
      });
    } catch (error) {
      results.push({ ...failure(index, error), internalName: plan.internalName });
    }
  }
  return { apply, parentProductId: parentId, total: results.length, results };
}

/** 把已有主产品关联为指定主产品的子产品：只改父子关系，内容、已发布版本与二维码不变。 */
export async function runChildProductAttaches({ callApi, parentId, productIds, apply = false }) {
  if (!Number.isInteger(parentId) || parentId <= 0) throw new HttpError(400, 'parentId 无效，必须指定主产品');
  if (!Array.isArray(productIds) || !productIds.length) throw new HttpError(400, 'productIds 不能为空');
  const ids = [...new Set(productIds.map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) throw new HttpError(400, 'productIds 中没有有效的产品 ID');
  if (ids.length > MCP_MAX_CREATES) throw new HttpError(400, `单次最多关联 ${MCP_MAX_CREATES} 个产品`);
  const parent = await callApi({ method: 'GET', path: `/products/${parentId}` });
  if (parent.deletedAt || parent.parentProductId) throw new HttpError(400, 'parentId 必须是未删除的主产品');
  const candidates = await callApi({ method: 'GET', path: `/products/${parentId}/children/candidates` });
  const byId = new Map((candidates.items || []).map((item) => [Number(item.id), item]));
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length) throw new HttpError(400, `这些产品不能关联为子产品：${unknown.join('、')}（仅限本企业未删除、无父产品的其它主产品）`);
  const items = ids.map((id) => byId.get(id));
  if (!apply) {
    return {
      apply, parentProductId: parentId, total: items.length,
      results: items.map((item, index) => ({
        index, result: 'preview', productId: Number(item.id), model: item.model || '',
        internalName: item.internalName || '', productName: item.productName || '',
        message: '将关联为子产品，产品内容、已发布版本与二维码均不变',
      })),
    };
  }
  const data = await callApi({ method: 'POST', path: `/products/${parentId}/children/attach`, body: { productIds: ids } });
  return {
    apply, parentProductId: parentId, total: items.length,
    results: items.map((item, index) => ({ index, result: 'attached', productId: Number(item.id), model: item.model || '' })),
    message: data.message, directCount: data.directCount, nestedCount: data.nestedCount,
  };
}

/** 触发补译：只补尚未翻译的语言和未译出的字段，已有译文不会重翻。直接执行（不覆盖已有内容，无需预览）。 */
export async function runProductTranslates({ callApi, targets }) {
  if (!Array.isArray(targets) || !targets.length) throw new HttpError(400, 'targets 不能为空');
  if (targets.length > MCP_MAX_CHANGES) throw new HttpError(400, `单次最多翻译 ${MCP_MAX_CHANGES} 个产品`);
  const results = [];
  for (const [index, target] of targets.entries()) {
    try {
      const detail = await resolveTarget(callApi, target);
      const data = await callApi({ method: 'POST', path: `/products/${detail.id}/translate`, body: {} });
      results.push({ index, productId: Number(detail.id), model: detail.model, productName: detail.productName, queued: Boolean(data.queued), message: data.message });
    } catch (error) {
      results.push(failure(index, error));
    }
  }
  return { total: results.length, results };
}

/**
 * 发布：默认只预览每个产品当前的状态与是否会发布；apply=true 才执行。
 * 已经是最新发布状态（已发布且没有未发布修改）的产品会被跳过。
 */
export async function runProductPublish({ callApi, targets, apply = false }) {
  if (!Array.isArray(targets) || !targets.length) throw new HttpError(400, 'targets 不能为空');
  if (targets.length > MCP_MAX_CHANGES) throw new HttpError(400, `单次最多发布 ${MCP_MAX_CHANGES} 个产品`);
  const rows = [];
  const results = [];
  for (const [index, target] of targets.entries()) {
    try {
      const detail = await resolveTarget(callApi, target);
      const current = detail.status === 'published' && detail.reviewStatus === 'approved';
      rows.push({ id: Number(detail.id), publish: !current });
      results.push({
        index, productId: Number(detail.id), model: detail.model, productName: detail.productName, status: statusText(detail),
        action: current ? 'skip' : 'publish',
        ...(current ? {} : { message: '将发布当前内容，公开页立即更新' }),
        // 译文还没齐全时发布会自动补译，完成后同步进公开快照
        ...(['pending', 'running'].includes(detail.translationStatus) ? { note: '多语言正在后台翻译，发布后译文完成会自动更新到公开页' } : {}),
      });
    } catch (error) {
      results.push(failure(index, error));
    }
  }
  if (!apply) return { apply, total: results.length, results };
  const productIds = rows.filter((row) => row.publish).map((row) => row.id);
  const outcome = new Map();
  // 统一整理执行结果：去掉预览阶段的说明字段，没被提交发布的产品标记 not_published
  const finalize = (extra) => ({
    ...extra,
    total: results.length,
    results: results.map(({ action, note, ...item }) => ({
      ...item,
      ...(outcome.get(item.productId) || (action === 'publish' ? { result: 'not_published' } : { result: 'skipped', message: '已是最新发布状态' })),
    })),
  });
  if (!productIds.length) return finalize({ message: '没有需要发布的产品' });
  const data = await callApi({ method: 'POST', path: '/products/publish-batch', body: { productIds, createModelQrcode: true } });
  for (const item of data.published || []) outcome.set(Number(item.id), { result: 'published', versionNo: item.versionNo, qrcodes: item.qrcodes || 0 });
  for (const id of data.skipped || []) outcome.set(Number(id), { result: 'skipped', message: '已是最新发布状态' });
  for (const item of data.failed || []) outcome.set(Number(item.id), { result: 'failed', message: item.message });
  return finalize({ message: data.message, translationQueuedCount: data.translationQueuedCount || 0 });
}

const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 1) }] });
const fail = (message, extra = {}) => ({ ...text({ error: message, ...extra }), isError: true });

/**
 * 创建一个 MCP 服务实例（无会话状态：每个请求一个实例）。
 * @param callApi  (method, path, body?) => Promise<any>，已携带调用方的令牌与企业
 * @param scope    令牌权限：read 只读时写工具直接拒绝
 * @param onCall   工具调用留痕：(tool, args) => void
 */
export function createMcpServer({ callApi, scope = 'read', onCall = () => {} }) {
  const server = new McpServer({ name: 'battery-qrcode', version: '1.0.0' });
  // 权限三级递进：可修改的工具要求 write 及以上；新建即发布、发布要求 publish
  const level = API_TOKEN_SCOPE_LEVELS[scope] ?? 0;
  const writable = level >= API_TOKEN_SCOPE_LEVELS.write;
  const canPublish = level >= API_TOKEN_SCOPE_LEVELS.publish;
  const readOnlyError = '当前访问令牌为只读，不能修改产品。请在后台「AI 访问令牌」页创建一个可修改的令牌。';
  const noPublishError = '当前访问令牌没有发布权限。请在后台「AI 访问令牌」页创建一个「可修改并发布」的令牌。';
  const call = async (tool, args, fn) => {
    onCall(tool, args);
    try {
      return text(await fn(args));
    } catch (error) {
      if (error?.details?.conflict) {
        return fail(error.message, { conflict: { lockVersion: error.details.latest?.lockVersion, updatedAt: error.details.latest?.updatedAt, updatedBy: error.details.latest?.updatedBy } });
      }
      return fail(error?.message || String(error));
    }
  };
  const idSchema = z.number().int().positive();

  server.registerTool('list_companies', {
    title: '列出可访问的企业',
    description: '返回当前访问令牌所属账号所在的企业，以及令牌绑定的企业（只能操作绑定企业的产品）。一般先调用一次确认企业。',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async (args) => call('list_companies', args, async () => {
    const list = await callApi({ method: 'GET', path: '/companies' });
    return {
      companies: (Array.isArray(list) ? list : []).map((item) => ({ id: Number(item.id), name: item.name || item.name_en || '', role: item.role || '' })),
      hint: '本令牌只能操作创建时所属的企业，无需在调用时指定企业。',
    };
  }));

  server.registerTool('search_products', {
    title: '搜索产品',
    description: `按型号、名称、批次、客户单号模糊搜索产品。默认只搜主产品；传 parentId 时只搜该主产品下的子产品（结果与主产品型号常相同，用 internalName 区分）。每页最多 10 条，用 page 翻页。详细内容用 get_product。`,
    inputSchema: {
      keyword: z.string().max(100).optional().describe('型号 / 名称 / 对内命名 / 批次 / 客户单号关键词'),
      parentId: idSchema.optional().describe('主产品 ID：传入时只搜索它的子产品；不传时只搜索主产品'),
      statuses: z.string().optional().describe('状态筛选，逗号分隔：draft 草稿 / pending 待发布 / published 已发布 / edited 已发布但有未发布修改 / deleted 已删除。默认不含回收站'),
      page: z.number().int().positive().default(1),
    },
    annotations: { readOnlyHint: true },
  }, async (args) => call('search_products', args, async () => {
    const params = new URLSearchParams({ page: String(args.page || 1), pageSize: '10' });
    if (args.keyword) params.set('keyword', args.keyword);
    if (args.parentId) params.set('parentId', String(args.parentId));
    if (args.statuses) params.set('statuses', args.statuses);
    const data = await callApi({ method: 'GET', path: `/products?${params}` });
    return { total: data.total, page: data.page, pageSize: data.pageSize, items: (data.items || []).map(summarize) };
  }));

  server.registerTool('get_product', {
    title: '查询产品详情',
    description: `返回主产品或子产品的可修改字段当前值、发布状态与版本号（lockVersion）。修改前先调用它确认当前内容；子产品用 productId 定位（型号常与父产品相同）。可修改字段：${EDITABLE_TEXT}`,
    inputSchema: { productId: idSchema.describe('产品 ID（主产品或子产品），可从 search_products / list_child_products 获得') },
    annotations: { readOnlyHint: true },
  }, async (args) => call('get_product', args, async () => {
    const detail = await callApi({ method: 'GET', path: `/products/${args.productId}` });
    const fields = {};
    for (const key of EDITABLE_KEYS) fields[key] = isEmpty(detail[key]) ? null : detail[key];
    return {
      ...summarize(detail),
      lockVersion: detail.lockVersion,
      hasUnpublishedChanges: detail.status === 'published' && detail.reviewStatus !== 'approved',
      translationStatus: detail.translationStatus || 'idle',
      fields,
    };
  }));

  server.registerTool('list_child_products', {
    title: '列出子产品与整族二维码',
    description: '列出某个主产品下的全部子产品（发布状态、对内命名、二维码数）及整族二维码链接。子产品型号常与父产品相同，用这里的 productId 或 internalName 定位后再修改。',
    inputSchema: { parentProductId: idSchema.describe('主产品 ID，可从 search_products 获得') },
    annotations: { readOnlyHint: true },
  }, async (args) => call('list_child_products', args, async () => {
    const data = await callApi({ method: 'GET', path: `/products/${args.parentProductId}/family` });
    return {
      parentProductId: args.parentProductId,
      children: (data.children || []).map((item) => ({ ...summarize(item), hasPublishedVersion: Boolean(item.hasPublishedVersion), traceCount: Number(item.traceCount || 0) })),
      traces: (data.traces || []).map((item) => ({
        productId: Number(item.productId), isParent: Boolean(item.isParent), type: item.type,
        value: item.value, url: item.url, model: item.model || '', internalName: item.internalName || '',
      })),
    };
  }));

  server.registerTool('update_products', {
    title: '批量修改产品（默认只预览）',
    description: [
      '按 productId 修改主产品或多个子产品；按型号只能定位主产品，子产品请用 productId 或 parentId + internalName 定位。默认只返回「将要改什么」的预览，不写库；',
      '必须先把预览结果给用户看、得到明确同意后，再用 apply=true 执行同样的修改。',
      '逐个执行、逐个返回结果，单个失败不影响其它产品。',
      '已发布的产品修改后公开页不会立即变化，需要用户在后台重新发布。',
      `可修改字段：${EDITABLE_TEXT}。传空字符串或空数组表示清空。`,
    ].join(''),
    inputSchema: {
      changes: z.array(z.object({
        productId: idSchema.optional().describe('产品 ID（主产品或子产品，最精确；与 model 二选一，优先）'),
        parentId: idSchema.optional().describe('父产品 ID：与 internalName 或 model 组合定位子产品'),
        internalName: z.string().max(190).optional().describe('子产品的对内命名（配合 parentId 使用，子产品型号常与父产品相同）'),
        model: z.string().max(100).optional().describe('产品型号（不传 parentId 时仅定位主产品，顶层唯一）'),
        fields: z.record(z.string(), z.unknown()).describe('要修改的字段，只传需要改的'),
      })).min(1).max(MCP_MAX_CHANGES),
      apply: z.boolean().default(false).describe('false 只预览（默认）；true 真正保存'),
    },
    annotations: { destructiveHint: true, readOnlyHint: false },
  }, async (args) => {
    if (!writable) return fail(readOnlyError);
    const run = () => runProductUpdates({ callApi, changes: args.changes, apply: args.apply === true });
    return args.apply === true ? call('update_products', args, run) : call('update_products_preview', args, run);
  });

  server.registerTool('list_product_revisions', {
    title: '查看产品版本历史',
    description: '返回产品最近 10 次保存的版本记录（版本号、改动字段、操作人、时间）。修改出错时用它找到要回滚到的版本。',
    inputSchema: { productId: idSchema },
    annotations: { readOnlyHint: true },
  }, async (args) => call('list_product_revisions', args, async () => {
    const data = await callApi({ method: 'GET', path: `/products/${args.productId}/revisions` });
    return {
      productId: args.productId,
      currentVersionNo: data.currentVersionNo,
      items: (data.items || []).map((item) => ({
        revisionId: Number(item.id), version: Number(item.lockVersion), source: item.source,
        changedFields: item.changedFields || [], operator: item.operatorName || '', savedAt: briefDate(item.createdAt),
      })),
    };
  }));

  server.registerTool('restore_product_revision', {
    title: '回滚产品到某个历史版本',
    description: '把产品内容整体回滚到一次历史保存。回滚本身也会生成新版本，可以再次回滚。执行前必须得到用户确认。',
    inputSchema: {
      productId: idSchema,
      revisionId: idSchema.describe('版本记录 ID，来自 list_product_revisions'),
    },
    annotations: { destructiveHint: true },
  }, async (args) => {
    if (!writable) return fail(readOnlyError);
    return call('restore_product_revision', args, async () => {
      const data = await callApi({ method: 'POST', path: `/products/${args.productId}/revisions/${args.revisionId}/restore`, body: {} });
      return { productId: args.productId, revisionId: args.revisionId, message: data.message || '已回滚', hint: '已发布的产品需要重新发布后公开页才会更新。' };
    });
  });

  // 主产品与子产品共用同一套定位参数：子产品用 productId 或 parentId + internalName/model
  const targetSchema = z.object({
    productId: idSchema.optional().describe('产品 ID（主产品或子产品，最精确；与 model 二选一，优先）'),
    parentId: idSchema.optional().describe('父产品 ID：与 internalName 或 model 组合定位子产品'),
    internalName: z.string().max(190).optional().describe('子产品的对内命名（配合 parentId 使用）'),
    model: z.string().max(100).optional().describe('产品型号（不传 parentId 时仅定位主产品，顶层唯一）'),
  });

  server.registerTool('create_products', {
    title: '批量新建产品（默认只预览、存草稿）',
    description: [
      '新建多个主产品（新建子产品请用 create_child_products）。默认只预览（校验必填与字段、检查型号是否重复），apply=true 才真正创建。',
      '新建的产品默认是草稿，公开页看不到，需要确认后用 publish_products 发布；',
      'publish=true 时走平台默认的「新建即发布首版并自动生成型号二维码」，会立即对外公开，必须得到用户明确同意。',
      '只能填写基础字段，内容板块（安全警告、废弃物管理等）需用户在后台编辑器里补充。',
      `可填写字段：${EDITABLE_TEXT}。其中 productName（产品名称）与 model（产品型号）必填。`,
    ].join(''),
    inputSchema: {
      products: z.array(z.object({ fields: z.record(z.string(), z.unknown()).describe('产品字段，含必填的 productName 与 model') })).min(1).max(MCP_MAX_CREATES),
      publish: z.boolean().default(false).describe('false 存为草稿（默认）；true 新建即发布首版'),
      apply: z.boolean().default(false).describe('false 只预览（默认）；true 真正创建'),
    },
    annotations: { destructiveHint: true },
  }, async (args) => {
    if (!writable) return fail(readOnlyError);
    if (args.publish === true && !canPublish) return fail('当前访问令牌没有发布权限，不能新建即发布；可以先新建为草稿（publish=false），再由用户在后台发布。');
    return call(args.apply === true ? 'create_products' : 'create_products_preview', args,
      () => runProductCreates({ callApi, products: args.products, publish: args.publish === true, apply: args.apply === true }));
  });

  server.registerTool('create_child_products', {
    title: '批量新建子产品（默认只预览、存草稿）',
    description: [
      '在某个主产品下新建子产品：复制父产品的全部内容与附件，各子产品独立发布与生成二维码。',
      '子产品默认存为草稿，公开页看不到；使用 productId 或 parentId + internalName 定位后再用 publish_products 发布。',
      'internalName（对内命名，例如「客户 A · 欧盟版」）用于区分型号相同的子产品；customerName（客户名称）可选，用于按客户分组子产品；fields 可在复制基础上叠加字段改动。',
      '默认只预览（校验字段、命名与数量上限），apply=true 才真正创建。',
      `可填写字段：${EDITABLE_TEXT}。`,
    ].join(''),
    inputSchema: {
      parentProductId: idSchema.describe('主产品 ID，可从 search_products 获得'),
      children: z.array(z.object({
        internalName: z.string().min(1).max(190).describe('子产品对内命名，例如「客户 A · 欧盟版」'),
        customerName: z.string().max(190).optional().describe('客户名称（仅内部管理，用于按客户分组子产品）'),
        fields: z.record(z.string(), z.unknown()).optional().describe('要叠加的字段改动，只传需要改的'),
      })).min(1).max(MCP_MAX_CREATES),
      apply: z.boolean().default(false).describe('false 只预览（默认）；true 真正创建'),
    },
    annotations: { destructiveHint: true },
  }, async (args) => {
    if (!writable) return fail(readOnlyError);
    return call(args.apply === true ? 'create_child_products' : 'create_child_products_preview', args,
      () => runChildProductCreates({ callApi, parentId: args.parentProductId, children: args.children, apply: args.apply === true }));
  });

  server.registerTool('attach_child_products', {
    title: '关联已有产品为子产品（默认只预览）',
    description: '把本企业下已有的主产品关联为某个主产品的子产品，只改父子关系，产品内容、已发布版本与二维码均不变。默认只预览候选与结果，apply=true 才执行；执行前必须得到用户确认。',
    inputSchema: {
      parentProductId: idSchema.describe('主产品 ID，可从 search_products 获得'),
      productIds: z.array(idSchema).min(1).max(MCP_MAX_CREATES).describe('要关联为主产品子产品的产品 ID 列表'),
      apply: z.boolean().default(false).describe('false 只预览（默认）；true 真正关联'),
    },
    annotations: { destructiveHint: true },
  }, async (args) => {
    if (!writable) return fail(readOnlyError);
    return call(args.apply === true ? 'attach_child_products' : 'attach_child_products_preview', args,
      () => runChildProductAttaches({ callApi, parentId: args.parentProductId, productIds: args.productIds, apply: args.apply === true }));
  });

  server.registerTool('translate_products', {
    title: '触发产品多语言翻译',
    description: '让产品在后台补译多语言：只补尚未翻译的语言和未译出的字段，已有译文不会重译，英文人工译文会保留。翻译在后台进行，稍后用 get_product 的 translationStatus 查看进度。',
    inputSchema: { targets: z.array(targetSchema).min(1).max(MCP_MAX_CHANGES) },
    annotations: { destructiveHint: false, openWorldHint: true },
  }, async (args) => {
    if (!writable) return fail(readOnlyError);
    return call('translate_products', args, async () => {
      const data = await runProductTranslates({ callApi, targets: args.targets });
      return { ...data, hint: '翻译在后台进行，已发布且没有未发布修改的产品，译文完成后会自动更新到公开页。' };
    });
  });

  server.registerTool('publish_products', {
    title: '发布产品（默认只预览）',
    description: '把主产品或子产品的当前内容发布到公开页，立即对外生效（子产品各自独立发布与生成二维码）。默认只预览每个产品的当前状态，apply=true 才执行；执行前必须得到用户确认。已发布且没有未发布修改的产品会被跳过。',
    inputSchema: {
      targets: z.array(targetSchema).min(1).max(MCP_MAX_CHANGES),
      apply: z.boolean().default(false).describe('false 只预览（默认）；true 真正发布'),
    },
    annotations: { destructiveHint: true },
  }, async (args) => {
    if (!canPublish) return fail(noPublishError);
    return call(args.apply === true ? 'publish_products' : 'publish_products_preview', args,
      () => runProductPublish({ callApi, targets: args.targets, apply: args.apply === true }));
  });

  return server;
}
