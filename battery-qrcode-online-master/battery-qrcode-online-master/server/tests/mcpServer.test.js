import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_EDITABLE_FIELDS, buildProductSaveBody, resolveTarget, runChildProductCreates, runChildProductAttaches } from '../src/services/mcpServer.js';
import { productFields, productPayload } from '../src/services/products.js';
import { TRANSLATABLE_FIELDS } from '../../shared/languages.js';

const parent = { id: 1, model: 'TY-100', productName: '测试主产品', parentProductId: null };
const child = { id: 10, model: 'TY-100', productName: '测试主产品', internalName: '客户 A · 欧盟版', parentProductId: 1, lockVersion: 1 };

function makeApi(handler) {
  const calls = [];
  return {
    calls,
    callApi: async (request) => {
      calls.push(request);
      return handler(request);
    },
  };
}

test('定位产品：productId 可直接定位子产品（型号相同的场景）', async () => {
  const { callApi } = makeApi((request) => {
    assert.equal(request.path, '/products/10');
    return child;
  });
  const detail = await resolveTarget(callApi, { productId: 10 });
  assert.equal(detail.id, 10);
  assert.equal(detail.parentProductId, 1);
});

test('定位子产品：parentId + internalName 精确匹配，不受父产品型号相同影响', async () => {
  const { callApi, calls } = makeApi((request) => {
    if (request.path === '/products/1') return parent;
    const params = new URLSearchParams(request.path.split('?')[1]);
    if (request.path.startsWith('/products?')) {
      assert.equal(params.get('parentId'), '1');
      assert.equal(params.get('keyword'), '客户 a · 欧盟版');
      return {
        items: [
          { id: 9, model: 'TY-100', internalName: '客户 B' },
          { id: 10, model: 'TY-100', internalName: '客户 A · 欧盟版' },
        ],
        total: 2,
      };
    }
    if (request.path === '/products/10') return child;
    throw new Error(`未预期的调用：${request.path}`);
  });
  const detail = await resolveTarget(callApi, { parentId: 1, internalName: '客户 A · 欧盟版', model: 'TY-100' });
  assert.equal(detail.id, 10);
  assert.ok(calls.some((call) => call.path.includes('parentId=1')));
});

test('定位子产品：parentId 下没有 internalName 或 model 时提示参数不足', async () => {
  const { callApi } = makeApi((request) => (request.path === '/products/1' ? parent : {}));
  await assert.rejects(
    () => resolveTarget(callApi, { parentId: 1 }),
    (error) => error.status === 400 && /internalName 或 model/.test(error.message),
  );
});

test('批量新建子产品：预览不写库，apply 复制父产品后叠加字段改动并存草稿', async () => {
  const preview = makeApi((request) => {
    if (request.path === '/products/1') return parent;
    if (request.path.startsWith('/products?')) return { items: [], total: 0 };
    throw new Error(`预览阶段不应调用：${request.method} ${request.path}`);
  });
  const previewResult = await runChildProductCreates({
    callApi: preview.callApi,
    parentId: 1,
    children: [{ internalName: '客户 A · 欧盟版', fields: { customerOrderNo: 'PO-2026-01' } }],
  });
  assert.equal(previewResult.apply, false);
  assert.equal(previewResult.results[0].result, 'preview');
  assert.equal(previewResult.results[0].changes[0]['字段'], 'customerOrderNo');

  const applied = makeApi((request) => {
    if (request.path === '/products/1') return parent;
    if (request.path.startsWith('/products?')) return { items: [], total: 0 };
    if (request.method === 'POST' && request.path === '/products/1/children') return { id: 11, message: '已添加子产品' };
    if (request.path === '/products/11') return { ...child, id: 11, internalName: '客户 A · 欧盟版', lockVersion: 1 };
    if (request.method === 'PUT' && request.path === '/products/11') return { lockVersion: 2 };
    throw new Error(`未预期的调用：${request.method} ${request.path}`);
  });
  const result = await runChildProductCreates({
    callApi: applied.callApi,
    parentId: 1,
    children: [{ internalName: '客户 A · 欧盟版', fields: { customerOrderNo: 'PO-2026-01', internalName: '不应覆盖' } }],
    apply: true,
  });
  assert.equal(result.results[0].result, 'created');
  assert.equal(result.results[0].productId, 11);
  assert.equal(result.results[0].parentProductId, 1);
  assert.equal(result.results[0].published, false);
  const createCall = applied.calls.find((call) => call.method === 'POST' && call.path === '/products/1/children');
  assert.equal(createCall.body.internalName, '客户 A · 欧盟版');
  const saveCall = applied.calls.find((call) => call.method === 'PUT' && call.path === '/products/11');
  assert.equal(saveCall.body.customerOrderNo, 'PO-2026-01');
  assert.equal(saveCall.body.internalName, '客户 A · 欧盟版');
  assert.equal(saveCall.body.lockVersion, 1);
});

test('批量新建子产品：超过单主产品子产品上限时整批拒绝', async () => {
  const { callApi } = makeApi((request) => {
    if (request.path === '/products/1') return parent;
    return { items: [], total: 50 };
  });
  await assert.rejects(
    () => runChildProductCreates({ callApi, parentId: 1, children: [{ internalName: '客户 C' }] }),
    (error) => error.status === 400 && /超过 50 个上限/.test(error.message),
  );
});

test('关联已有产品为子产品：候选校验、预览不写库、apply 才改父子关系', async () => {
  const candidates = { items: [{ id: 2, model: 'TY-200', internalName: '待关联 A' }] };
  const handler = (request) => {
    if (request.path === '/products/1') return parent;
    if (request.path === '/products/1/children/candidates') return candidates;
    if (request.method === 'POST' && request.path === '/products/1/children/attach') return { message: '已关联 1 个产品', directCount: 1 };
    throw new Error(`未预期的调用：${request.method} ${request.path}`);
  };
  const previewApi = makeApi(handler);
  const preview = await runChildProductAttaches({ callApi: previewApi.callApi, parentId: 1, productIds: [2] });
  assert.equal(preview.results[0].result, 'preview');
  assert.ok(!previewApi.calls.some((call) => call.method === 'POST'));

  const appliedApi = makeApi(handler);
  const result = await runChildProductAttaches({ callApi: appliedApi.callApi, parentId: 1, productIds: [2], apply: true });
  assert.equal(result.results[0].result, 'attached');
  const attachCall = appliedApi.calls.find((call) => call.method === 'POST');
  assert.deepEqual(attachCall.body.productIds, [2]);

  const invalidApi = makeApi(handler);
  await assert.rejects(
    () => runChildProductAttaches({ callApi: invalidApi.callApi, parentId: 1, productIds: [999] }),
    (error) => error.status === 400 && /不能关联为子产品/.test(error.message),
  );
});

test('子产品下不能再添加子产品', async () => {
  const { callApi } = makeApi(() => ({ ...child, deletedAt: null }));
  await assert.rejects(
    () => runChildProductCreates({ callApi, parentId: 10, children: [{ internalName: '客户 D' }] }),
    (error) => error.status === 400 && /子产品下不能再添加子产品/.test(error.message),
  );
});

test('MCP 可编辑字段全部落在 productFields 中（否则接口会静默丢弃）', () => {
  const missing = Object.keys(MCP_EDITABLE_FIELDS).filter((key) => !Object.hasOwn(productFields, key));
  assert.deepEqual(missing, [], `MCP 暴露了 productPayload 不接收的字段：${missing.join('、')}`);
});

test('MCP 保存链路：每个可编辑字段改动都能落库（镜像字段 productNameEn 也不被旧译文覆盖）', () => {
  const sample = {
    productName: '新名称', internalName: '新内部名', model: 'NEW-01', batchNo: 'B-2', customerOrderNo: 'PO-2',
    category: '便携式电池', productType: '软包电池', chemistry: 'LFP', manufacturingDate: '2026-01-02',
    manufacturePlace: '广东深圳', serialNo: 'SN-2', version: 'V2', weightG: '61', nominalVoltage: '3.8',
    capacityMah: '5100', energyWh: '19', dimensions: '11x21x31', inpNo: 'INP-2', reportNo: 'R-2',
    cycleLife: '600', chargeCurrent: '2A', dischargeCurrent: '3A', maxChargeCurrent: '4A', maxDischargeCurrent: '5A',
    chargeCutoffVoltage: '4.3V', dischargeCutoffVoltage: '2.8V', chargeTemp: '0~45', dischargeTemp: '-20~60',
    storageTemp: '-10~40', thicknessExpansion: '5%', carbonFootprintKgCo2e: 13.5,
    customSpecifications: [{ name: '容量', value: '5100mAh' }],
    hazardousSubstances: [{ name: '铅', formula: 'Pb', result: '未检出' }],
    rawMaterials: [{ name: '石墨', percentage: 90 }],
    recycledContent: [{ name: '钴', percentage: 12 }],
    extinguishingAgents: ['干粉'], certifications: ['UN38.3'],
  };
  const detail = {
    productName: '旧名称', productNameEn: 'Old English Name', internalName: '旧内部名', model: 'OLD-01',
    lockVersion: 7, templateId: 3,
    translations: { en: { productName: 'Old English Name' }, de: { productName: 'Alter Name' } },
  };
  const jsonKeys = ['customSpecifications', 'hazardousSubstances', 'rawMaterials', 'recycledContent', 'extinguishingAgents', 'certifications'];
  for (const [key, value] of Object.entries(sample)) {
    const body = buildProductSaveBody(detail, { [key]: value });
    const saved = productPayload(body);
    const expected = jsonKeys.includes(key) ? JSON.stringify(value) : value;
    assert.equal(saved[productFields[key]], expected, `字段 ${key} 改动未落库`);
  }
  // 英文名：本次改了新值，旧译文不能覆盖
  const enSaved = productPayload(buildProductSaveBody(detail, { productNameEn: 'New English Name' }));
  assert.equal(enSaved.product_name_en, 'New English Name');
  assert.equal(JSON.parse(enSaved.translations).en.productName, 'New English Name');
  // 改其它字段时，人工英文译文不能被旧的 product_name_en 覆盖
  const otherSaved = productPayload(buildProductSaveBody({
    ...detail, productNameEn: 'Stale English', translations: { en: { productName: 'Human English' } },
  }, { internalName: '只改内部名' }));
  assert.equal(otherSaved.product_name_en, 'Human English');
  assert.equal(JSON.parse(otherSaved.translations).en.productName, 'Human English');
});

test('MCP 翻译触发范围：只中文字段变更请求翻译，英文名/型号等非可译字段不触发', () => {
  const detail = { productName: '旧名', productNameEn: 'Old', model: 'M-1', lockVersion: 1, translations: {} };
  const chinese = buildProductSaveBody(detail, { productName: '新名', category: '新类别', model: 'M-2' });
  assert.equal(chinese.requestTranslation, true);
  assert.deepEqual(chinese.translationFields, ['productName', 'category']);
  const english = buildProductSaveBody(detail, { productNameEn: 'New' });
  assert.equal(english.requestTranslation, undefined);
  assert.equal(english.translationFields, undefined);
  assert.ok(TRANSLATABLE_FIELDS.includes('productName') && !TRANSLATABLE_FIELDS.includes('productNameEn'));
});
