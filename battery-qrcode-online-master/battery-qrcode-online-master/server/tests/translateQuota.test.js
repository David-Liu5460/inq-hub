import test from 'node:test';
import assert from 'node:assert/strict';
import { maskEmail, maskPhone } from '../src/utils.js';
import { buildTranslatePlan } from '../src/services/translator.js';
import { productPayload as cleanProductPayload } from '../src/services/products.js';
import { getTranslateTask, serializeTranslateTask, startTranslateTask } from '../src/services/translateTasks.js';

test('联系方式打码：邮箱保留首字符与域名，电话保留前后各几位', () => {
  assert.equal(maskEmail('alice@example.com'), 'a***@example.com');
  assert.equal(maskEmail('@example.com'), '****@example.com');
  assert.equal(maskEmail(''), '***');
  assert.equal(maskPhone('13812345678'), '138******78');
  assert.equal(maskPhone('12345'), '*****');
  assert.equal(maskPhone(''), '');
});

test('产品图片清洗：仅保留 URL、最多 5 张', () => {
  const data = cleanProductPayload({ productName: '电池', model: 'M-1', images: ['https://cdn.example.com/a.jpg', '/uploads/x.png', { url: 'https://cdn.example.com/b.webp' }, '', '  '] });
  assert.deepEqual(JSON.parse(data.images), ['https://cdn.example.com/a.jpg', '/uploads/x.png', 'https://cdn.example.com/b.webp']);
  assert.equal(cleanProductPayload({ productName: '电池', model: 'M-1' }).images, null);
  assert.throws(() => cleanProductPayload({ productName: '电池', model: 'M-1', images: ['javascript:alert(1)'] }), /图片地址无效/);
  assert.throws(() => cleanProductPayload({ productName: '电池', model: 'M-1', images: Array.from({ length: 6 }, (_, i) => `https://a.com/${i}.jpg`) }), /最多上传 5 张/);
});

test('翻译计划：仅补充模式跳过已填满的语言', () => {
  const fields = { productName: '电池', category: '便携式电池' };
  const existing = { en: { productName: 'Battery', category: 'Portable' }, de: {} };
  const supplement = buildTranslatePlan({ fields, targetLanguages: ['en', 'de', 'fr'], existing });
  assert.deepEqual(supplement.tasks.map((item) => item.language), ['de', 'fr']);
  const overwrite = buildTranslatePlan({ fields, targetLanguages: ['en', 'de'], existing, overwrite: true });
  assert.equal(overwrite.tasks.length, 2);
  assert.throws(() => buildTranslatePlan({ fields: {}, targetLanguages: ['en'] }), /请先填写中文内容/);
  assert.throws(() => buildTranslatePlan({ fields, targetLanguages: ['ja'] }), /不支持的语言代码/);
});

test('批次号多语言：普通批次号不翻译、译文被清理，说明文字式的批次保留译文', () => {
  // 表单内机器翻译：普通批次号不进入翻译计划，说明文字式的批次照常翻译
  const plainPlan = buildTranslatePlan({ fields: { productName: '电池', batchNo: '20261005-001' }, targetLanguages: ['en'] });
  assert.deepEqual(Object.keys(plainPlan.source), ['productName']);
  const describedPlan = buildTranslatePlan({ fields: { batchNo: '标注在电池上，格式为 YYYYMMDD' }, targetLanguages: ['en'] });
  assert.equal(describedPlan.source.batchNo, '标注在电池上，格式为 YYYYMMDD');
  // 保存产品：普通批次号残留的各语言批次译文被清掉，避免公开页显示过期的说明文字
  const plain = cleanProductPayload({
    productName: '电池', model: 'M-1', batchNo: '20261005-001',
    translations: { en: { productName: 'Battery', batchNo: 'Marked on the battery' }, de: { batchNo: 'Auf der Batterie' } },
  });
  const plainTranslations = JSON.parse(plain.translations);
  assert.equal(plainTranslations.en.batchNo, undefined);
  assert.equal(plainTranslations.en.productName, 'Battery');
  assert.deepEqual(plainTranslations.de, {}, '其它语言里残留的批次译文同样被清掉');
  const described = cleanProductPayload({
    productName: '电池', model: 'M-1', batchNo: '标注在电池上，格式为 YYYYMMDD',
    translations: { en: { productName: 'Battery', batchNo: 'Marked on the battery, in YYYYMMDD format' } },
  });
  assert.equal(JSON.parse(described.translations).en.batchNo, 'Marked on the battery, in YYYYMMDD format');
  // 制造日期同理：具体日期不翻译、译文被清理，说明文字（如「详见实物」）保留译文
  assert.throws(() => buildTranslatePlan({ fields: { manufacturingDate: '2026-10-05' }, targetLanguages: ['en'] }), /请先填写中文内容/, '只有具体日期时没有可翻译内容');
  assert.equal(buildTranslatePlan({ fields: { manufacturingDate: '详见实物' }, targetLanguages: ['en'] }).source.manufacturingDate, '详见实物');
  const plainDate = cleanProductPayload({
    productName: '电池', model: 'M-1', manufacturingDate: '2026-10-05',
    translations: { en: { manufacturingDate: 'See the actual product' }, de: { manufacturingDate: 'Siehe Produkt' } },
  });
  assert.equal(JSON.parse(plainDate.translations).en.manufacturingDate, undefined);
  assert.deepEqual(JSON.parse(plainDate.translations).de, {});
  const describedDate = cleanProductPayload({
    productName: '电池', model: 'M-1', manufacturingDate: '详见实物',
    translations: { en: { manufacturingDate: 'See the actual product' } },
  });
  assert.equal(JSON.parse(describedDate.translations).en.manufacturingDate, 'See the actual product');
  // 订单号、序列号同理：普通编号的残留译文被清理，说明文字的译文保留
  const plainOrder = cleanProductPayload({
    productName: '电池', model: 'M-1', customerOrderNo: 'PO 2026-001', serialNo: 'SN-0001',
    translations: { en: { customerOrderNo: 'See the contract', serialNo: 'On the shell' }, de: { serialNo: 'Auf der Rückseite' } },
  });
  assert.equal(JSON.parse(plainOrder.translations).en.customerOrderNo, undefined);
  assert.deepEqual(JSON.parse(plainOrder.translations).de, {});
  const describedOrder = cleanProductPayload({
    productName: '电池', model: 'M-1', customerOrderNo: '详见合同',
    translations: { en: { customerOrderNo: 'See the contract' } },
  });
  assert.equal(JSON.parse(describedOrder.translations).en.customerOrderNo, 'See the contract');
});

test('翻译任务：记录进度与结果，失败不依赖套餐配额', async () => {
  const runOk = async (onProgress) => {
    onProgress({ done: 0, total: 2, language: null });
    onProgress({ done: 1, total: 2, language: 'en' });
    return { translations: { en: { productName: 'Battery' } }, warnings: [], count: 1 };
  };
  const id = startTranslateTask({ companyId: 1, userId: 2, run: runOk });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const task = getTranslateTask(id);
  assert.equal(task.status, 'done');
  assert.equal(serializeTranslateTask(task).count, 1);
  assert.equal(task.progress.done, 1);

  const idFail = startTranslateTask({ companyId: 1, userId: 2, run: async () => { throw new Error('未开通服务'); } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(getTranslateTask(idFail).status, 'failed');
  assert.equal(getTranslateTask(idFail).error, '未开通服务');
  assert.equal(getTranslateTask('missing'), null);
});
