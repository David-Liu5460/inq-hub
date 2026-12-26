import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aliyunLanguage, buildChunks, buildTranslateSystemPrompt, clearTranslateEngineCooldown, flattenText, hasContent, protectText, qwenLanguage, requestOnce,
  resolveTranslateEngines, restoreText, splitText, stripModelWrapping, translateFields, translateProductFields, translateTexts, unflattenText,
} from '../src/services/translator.js';
import { config } from '../src/config.js';
import { createTranslationStats, curatedCategoryTranslation } from '../src/services/translator.js';
import { splitCategoryOption } from '../../shared/productOptions.js';

const source = {
  productName: '聚合物锂离子电池',
  category: '便携式电池 / Portable battery',
  rawMaterials: [{ name: '锂', percentage: 2.48 }, { name: '钴', percentage: 1.1 }],
  certifications: ['CE', 'UN38.3'],
  complianceStatement: { mode: 'html', html: '<p>本产品符合 <strong>IEC 62133-2</strong> 标准，标称电压 3.7V。</p>' },
  safetyWarnings: { mode: 'list', items: [{ icon: { url: '/uploads/icons/fire.png' }, text: '远离火源。' }, { icon: null, text: '禁止拆解。' }] },
  unknownField: '不应被翻译',
};

// 模拟阿里云机器翻译：保留标签与编号，给每行加上语言标记
const fakeRequest = async ({ text, targetLanguage, formatType }) => {
  fakeRequest.calls.push({ formatType, targetLanguage });
  return text.split('\n').map((line) => `[${targetLanguage}] ${line}`).join('\n');
};
fakeRequest.calls = [];

test('展平与还原保留数组结构和数字节点', () => {
  const flat = flattenText(source);
  assert.equal(flat['rawMaterials[0].name'], '锂');
  assert.equal(flat['certifications[1]'], 'UN38.3');
  assert.equal(flat['rawMaterials[0].percentage'], undefined);
  const restored = unflattenText(source, Object.fromEntries(Object.keys(flat).map((path) => [path, `${flat[path]}!`])));
  assert.equal(restored.rawMaterials[0].percentage, 2.48);
  assert.equal(restored.rawMaterials[1].name, '钴!');
  assert.equal(restored.certifications[1], 'UN38.3!');
});

test('语言代码映射：克罗地亚语用 hbs，其余保持一致', () => {
  assert.equal(aliyunLanguage('hr'), 'hbs');
  assert.equal(aliyunLanguage('en'), 'en');
  assert.equal(aliyunLanguage('zh'), 'zh');
  assert.equal(aliyunLanguage('no'), 'no');
  // Qwen-MT：挪威语用书面语，克罗地亚语还原为 hr，爱尔兰语不支持（返回 null，交给兜底引擎）
  assert.equal(qwenLanguage('no'), 'Norwegian Bokmål');
  assert.equal(qwenLanguage('hbs'), 'hr');
  assert.equal(qwenLanguage('ga'), null);
  assert.equal(qwenLanguage('de'), 'de');
});

test('超长文本按自然断点切分且可还原', () => {
  const long = '标称电压为 3.7V，循环寿命不少于 300 次。'.repeat(260);
  assert.ok(long.length > 4500);
  const pieces = splitText(long);
  assert.ok(pieces.length > 1);
  assert.ok(pieces.every((piece) => piece.length <= 4500));
  assert.equal(pieces.join(''), long);
  assert.equal(hasContent('  '), false);
  assert.equal(hasContent([]), false);
  assert.equal(hasContent([{ name: '锂' }]), true);
});

test('编号/链接/单位保护后原样还原，占位符被改写时返回 null', () => {
  const text = '本产品符合 IEC 62133-2 与 UN38.3，标称电压 3.7V，详见 https://example.com/a?b=1';
  const { masked, tokens } = protectText(text);
  assert.ok(tokens.includes('IEC 62133-2'));
  assert.ok(!masked.includes('UN38.3'));
  assert.equal(restoreText(masked, tokens), text);
  assert.equal(restoreText(masked.replace('Zq1qZ', 'ONU38.3'), tokens), null);
});

test('纯字母认证缩写与化学体系代号原样保留，普通单词不受影响', () => {
  const { masked, tokens } = protectText('符合 CE、RoHS、MSDS、REACH 要求，体系为 Li-Ion / LFP，型号 IFR26700，支持 Cell to Pack');
  assert.ok(tokens.includes('CE'));
  assert.ok(tokens.includes('RoHS'));
  assert.ok(tokens.includes('MSDS'));
  assert.ok(tokens.includes('REACH'));
  assert.ok(tokens.includes('Li-Ion'));
  assert.ok(tokens.includes('LFP'));
  assert.ok(tokens.includes('IFR26700'));
  assert.ok(masked.includes('Cell to Pack'), '非代号单词不保护');
  // 大小写敏感：小写 ce / lfp 是普通词，不改写
  const lower = protectText('the ce label and lfp pack');
  assert.equal(lower.tokens.length, 0);
});

test('占位符被机器翻译改写时退回直译，不丢失内容', async () => {
  const mangle = async ({ text }) => text.split('\n').map((line) => line.replace(/Zq\d+qZ/g, 'X')).join('\n');
  const result = await translateFields({ productName: '电池 UN38.3' }, 'fr', mangle);
  assert.equal(result.failed.length, 0);
  // 第一次（带占位符）被改写，自动改用原文重试，编号不会被丢成 X
  assert.equal(result.fields.productName, '电池 UN38.3');
});

test('批量分组不超出单次请求上限', () => {
  const entries = [1, 2, 3, 4].map((index) => ({ path: `p${index}`, text: '电'.repeat(2000) }));
  const chunks = buildChunks(entries, 4500);
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every((chunk) => chunk.reduce((sum, item) => sum + item.text.length + 1, 0) <= 4501));
});

test('单语言翻译：富文本走 html 格式，纯文本批量合并', async () => {
  fakeRequest.calls = [];
  const result = await translateFields(source, 'en', fakeRequest);
  assert.equal(result.failed.length, 0);
  const html = fakeRequest.calls.filter((item) => item.formatType === 'html');
  assert.equal(html.length, 1);
  assert.ok(fakeRequest.calls.some((item) => item.formatType === 'text'));
  assert.match(result.fields.productName, /^\[en\] /);
  // 板块负载：自由编排还原为 html，逐项保留图标并回填译文
  assert.equal(result.fields.complianceStatement.mode, 'html');
  assert.match(result.fields.complianceStatement.html, /<strong>/);
  assert.match(result.fields.complianceStatement.html, /IEC 62133-2/);
  assert.match(result.fields.complianceStatement.html, /3\.7V/);
  assert.deepEqual(result.fields.safetyWarnings.items[0].icon, { url: '/uploads/icons/fire.png' });
  assert.match(result.fields.safetyWarnings.items[0].text, /^\[en\] 远离火源/);
  assert.match(result.fields.safetyWarnings.items[1].text, /^\[en\] 禁止拆解/);
  assert.equal(result.fields.rawMaterials[0].percentage, 2.48);
  assert.equal(result.fields.certifications.length, 2);
});

test('共享的比例与化学式不被机器翻译改写', async () => {
  fakeRequest.calls = [];
  const result = await translateFields({
    rawMaterials: [{ name: '锂', percentage: '1-5' }],
    hazardousSubstances: [{ name: '六氟磷酸锂', formula: 'LiPF₆', result: '含有' }],
  }, 'en', fakeRequest);
  assert.equal(result.fields.rawMaterials[0].percentage, '1-5');
  assert.equal(result.fields.hazardousSubstances[0].formula, 'LiPF₆');
  assert.match(result.fields.rawMaterials[0].name, /^\[en\] /);
  assert.match(result.fields.hazardousSubstances[0].result, /^\[en\] /);
});

test('占位提示短文本批量翻译保持顺序并去重', async () => {
  fakeRequest.calls = [];
  const result = await translateTexts(['铝', '石墨', '铝'], 'en', fakeRequest);
  assert.deepEqual(result, ['[en] 铝', '[en] 石墨', '[en] 铝']);
  assert.equal(fakeRequest.calls.length, 1);
});

test('内置电池类别：英文直接取英文部分，其它语言用固定译文或只翻译中文部分并拼回英文', async () => {
  // 事故：整串交给引擎会把英文再翻一遍，英文页显示成「Portable battery/Portable battery」
  const noEngine = async () => { throw new Error('不应调用引擎'); };
  assert.equal((await translateFields({ category: '工业电池 / Industrial battery' }, 'en', noEngine)).fields.category, 'Industrial battery');
  // 预置示例用到的类别：25 种语言都有与示例页一致的人工译文，不调用引擎
  const french = await translateFields({ category: '便携式电池 / Portable battery' }, 'fr', noEngine);
  assert.equal(french.fields.category, 'Batterie portable / Portable battery');
  assert.equal(curatedCategoryTranslation('便携式电池 / Portable battery', 'ga'), 'Ceallraí iniompartha / Portable battery');
  // 其它内置类别没有固定译文：只把中文部分交给引擎，再拼回英文部分
  const german = await translateFields({ category: '工业电池 / Industrial battery' }, 'de', fakeRequest);
  assert.equal(german.fields.category, '[de] 工业电池 / Industrial battery');
  // 自定义类别不是内置选项，「中文 / English」照常整串翻译
  const custom = await translateFields({ category: '无人机电池 / Drone battery' }, 'en', fakeRequest);
  assert.equal(custom.fields.category, '[en] 无人机电池 / Drone battery');
  // 其它语言翻译中文部分失败：留空并汇总到失败列表，公开页按「英文 → 中文」回退
  const failed = await translateFields({ category: '工业电池 / Industrial battery' }, 'de', async () => { throw new Error('timeout'); });
  assert.equal(failed.fields.category, '');
  assert.equal(failed.failed.length, 1);
  assert.equal(splitCategoryOption('便携式电池 / Portable battery').en, 'Portable battery');
  assert.equal(splitCategoryOption('无人机电池'), null);
  assert.equal(curatedCategoryTranslation('无人机电池', 'fr'), null);
});

test('批量翻译按语言并发，且仅补充空白字段', async () => {
  const result = await translateProductFields({
    fields: source,
    targetLanguages: ['en', 'de', 'fr'],
    existing: { en: { productName: '人工校对的英文名' }, de: { productName: 'Manuell', category: 'Kategorie' } },
    overwrite: false,
    request: fakeRequest,
  });
  assert.equal(result.count, 3);
  assert.equal(result.translations.en.productName, undefined);
  assert.equal(result.translations.en.category, 'Portable battery', '内置类别的英文直接取英文部分，不经引擎');
  assert.equal(result.translations.de.productName, undefined);
  assert.equal(result.translations.de.category, undefined);
  assert.match(result.translations.fr.productName, /^\[fr\] /);
  assert.equal(result.translations.fr.unknownField, undefined);
  assert.deepEqual(result.warnings, []);
});

test('覆盖模式与非法语言校验', async () => {
  const overwritten = await translateProductFields({
    fields: { productName: '电池' }, targetLanguages: ['en'],
    existing: { en: { productName: '旧译文' } }, overwrite: true, request: fakeRequest,
  });
  assert.match(overwritten.translations.en.productName, /^\[en\] /);
  await assert.rejects(
    () => translateProductFields({ fields: { productName: '电池' }, targetLanguages: ['xx'], request: fakeRequest }),
    /不支持的语言代码/,
  );
  await assert.rejects(
    () => translateProductFields({ fields: {}, targetLanguages: ['en'], request: fakeRequest }),
    /请先填写中文内容/,
  );
});

test('单语言失败被汇总为警告，不影响其他语言', async () => {
  const result = await translateProductFields({
    fields: { productName: '电池' }, targetLanguages: ['en', 'de'],
    request: async (payload) => {
      if (payload.targetLanguage === 'en') throw new Error('未开通服务（错误码 10010）');
      return fakeRequest(payload);
    },
  });
  assert.equal(result.count, 1);
  assert.ok(result.translations.de.productName.startsWith('[de]'));
  assert.match(result.warnings.join(' '), /10010/);
});

const readParam = (body, key) => new RegExp(`(?:^|&)${key}=([^&]*)`).exec(String(body))?.[1] || null;

test('引擎优先级：通用版在前、专业版兜底，配置相同时只调一次', () => {
  assert.deepEqual(resolveTranslateEngines('TranslateGeneral', 'Translate'), ['TranslateGeneral', 'Translate']);
  assert.deepEqual(resolveTranslateEngines('Translate', 'TranslateGeneral'), ['Translate', 'TranslateGeneral']);
  assert.deepEqual(resolveTranslateEngines('TranslateGeneral', 'TranslateGeneral'), ['TranslateGeneral']);
});

test('通用版欠费后回退专业版，并在熔断期内直接走专业版', async () => {
  clearTranslateEngineCooldown();
  const originalFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, options) => {
      const action = readParam(options.body, 'Action');
      calls.push({ action, scene: readParam(options.body, 'Scene') });
      if (action === 'TranslateGeneral') {
        return { json: async () => ({ Code: 10013, Message: '账号服务没有开通或已欠费' }) };
      }
      return { json: async () => ({ Code: 200, Data: { Translated: 'Li-ion cell' } }) };
    };
    const payload = { text: '锂离子电芯', sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text' };
    assert.equal(await requestOnce(payload, ['TranslateGeneral', 'Translate']), 'Li-ion cell');
    assert.deepEqual(calls.map((call) => call.action), ['TranslateGeneral', 'Translate']);
    // 通用版只接受 general，专业版沿用配置场景，避免 10004 参数错误
    assert.equal(calls[0].scene, 'general');
    assert.equal(calls[1].scene, 'description');

    calls.length = 0;
    assert.equal(await requestOnce(payload, ['TranslateGeneral', 'Translate']), 'Li-ion cell');
    // 通用版已熔断：不再重复发起必然失败的请求，节省配额与耗时
    assert.deepEqual(calls.map((call) => call.action), ['Translate']);
  } finally {
    globalThis.fetch = originalFetch;
    clearTranslateEngineCooldown();
  }
});

test('参数类错误会回退但不熔断首选引擎', async () => {
  clearTranslateEngineCooldown();
  const originalFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, options) => {
      const action = readParam(options.body, 'Action');
      calls.push(action);
      if (action === 'TranslateGeneral') return { json: async () => ({ Code: 10004, Message: '参数出错' }) };
      return { json: async () => ({ Code: 200, Data: { Translated: 'ok' } }) };
    };
    const payload = { text: '电芯', sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text' };
    await requestOnce(payload, ['TranslateGeneral', 'Translate']);
    await requestOnce(payload, ['TranslateGeneral', 'Translate']);
    assert.deepEqual(calls, ['TranslateGeneral', 'Translate', 'TranslateGeneral', 'Translate']);
  } finally {
    globalThis.fetch = originalFetch;
    clearTranslateEngineCooldown();
  }
});

test('引擎调用统计：记录每个引擎的失败原因，成功后标记实际使用的引擎', async () => {
  clearTranslateEngineCooldown();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      const action = readParam(options.body, 'Action');
      if (action === 'TranslateGeneral') return { json: async () => ({ Code: 10004, Message: '参数出错' }) };
      return { json: async () => ({ Code: 200, Data: { Translated: 'ok' } }) };
    };
    const stats = createTranslationStats();
    const payload = { text: '电芯', sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text' };
    assert.equal(await requestOnce(payload, ['TranslateGeneral', 'Translate'], stats), 'ok');
    assert.equal(payload.usedEngine, 'Translate');
    assert.deepEqual(stats.engineErrors, [{ engine: 'TranslateGeneral', reason: '缺少必要参数（TranslateGeneral 错误码 10004）' }]);
  } finally {
    globalThis.fetch = originalFetch;
    clearTranslateEngineCooldown();
  }
});

test('Qwen-MT 调用：OpenAI 兼容接口与 translation_options，爱尔兰语不支持直接回退', async () => {
  clearTranslateEngineCooldown();
  const originalFetch = globalThis.fetch;
  const bodies = [];
  try {
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      bodies.push({ url: String(url), auth: options.headers.Authorization, model: body.model, messages: body.messages, options: body.translation_options });
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: ' Lithium battery ' } }] }) };
    };
    const payload = { text: '锂电池', sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text' };
    assert.equal(await requestOnce(payload, ['qwen']), 'Lithium battery', '去掉首尾空白');
    assert.equal(payload.usedEngine, 'qwen');
    assert.match(bodies[0].url, /\/compatible-mode\/v1\/chat\/completions$/);
    assert.match(bodies[0].auth, /^Bearer /);
    assert.equal(bodies[0].model, 'qwen-mt-flash');
    // 只有一条 user 消息，语言通过 translation_options 指定
    assert.deepEqual(bodies[0].messages, [{ role: 'user', content: '锂电池' }]);
    assert.deepEqual(bodies[0].options, { source_lang: 'zh', target_lang: 'en' });

    // 爱尔兰语 Qwen-MT 不支持：不发请求，直接回退阿里云
    bodies.length = 0;
    globalThis.fetch = async (url, options) => {
      const action = readParam(options.body, 'Action');
      if (action) return { ok: true, status: 200, json: async () => ({ Code: 200, Data: { Translated: `ga:${action}` } }) };
      return { ok: false, status: 400, json: async () => ({ error: { code: 'unsupported_language', message: '不应到这里' } }) };
    };
    const irish = { text: '锂电池', sourceLanguage: 'zh', targetLanguage: 'ga', formatType: 'text' };
    assert.equal(await requestOnce(irish, ['qwen', 'TranslateGeneral']), 'ga:TranslateGeneral');
    assert.equal(irish.usedEngine, 'TranslateGeneral');
  } finally {
    globalThis.fetch = originalFetch;
    clearTranslateEngineCooldown();
  }
});

test('Qwen-MT Key 无效时熔断并回退阿里云；限流 429 可重试且不熔断', async () => {
  clearTranslateEngineCooldown();
  const originalFetch = globalThis.fetch;
  try {
    let qwenCalls = 0;
    globalThis.fetch = async (url, options) => {
      if (String(url).endsWith('/chat/completions')) {
        qwenCalls += 1;
        return { ok: false, status: 401, json: async () => ({ error: { code: 'invalid_api_key', message: 'Invalid API-KEY' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ Code: 200, Data: { Translated: 'fallback' } }) };
    };
    const payload = { text: '锂电池', sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text' };
    assert.equal(await requestOnce(payload, ['qwen', 'TranslateGeneral']), 'fallback');
    assert.equal(payload.usedEngine, 'TranslateGeneral');
    assert.equal(await requestOnce(payload, ['qwen', 'TranslateGeneral']), 'fallback');
    assert.equal(qwenCalls, 1, '熔断期内不再请求 Qwen-MT');

    clearTranslateEngineCooldown();
    let limitedCalls = 0;
    globalThis.fetch = async () => {
      limitedCalls += 1;
      return { ok: false, status: 429, json: async () => ({ error: { code: 'throttling', message: 'Requests rate limit exceeded' } }) };
    };
    await assert.rejects(() => requestOnce(payload, ['qwen']), (error) => error.retryable && error.rateLimited && !error.engineFault);
    await assert.rejects(() => requestOnce(payload, ['qwen']), /Requests rate limit exceeded/);
    assert.equal(limitedCalls, 2, '限流不是账号故障，不熔断，下次仍会请求');
    // 输出超长被截断：按失败处理，截断的译文不能入库
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '被截断的半句' } }] }) });
    await assert.rejects(() => requestOnce(payload, ['qwen']), (error) => /截断/.test(error.message) && error.retryable);
  } finally {
    globalThis.fetch = originalFetch;
    clearTranslateEngineCooldown();
  }
});

test('stripModelWrapping：去掉代码围栏与成对英文双引号，中文引号与内部含引号的不动', () => {
  assert.equal(stripModelWrapping('```\nLithium battery\n```'), 'Lithium battery');
  assert.equal(stripModelWrapping('```html\n<p>Cell</p>\n```'), '<p>Cell</p>');
  assert.equal(stripModelWrapping('"Lithium battery"'), 'Lithium battery');
  assert.equal(stripModelWrapping('“锂电池”'), '“锂电池”');
  assert.equal(stripModelWrapping('"所谓 "电池" 指的是"'), '"所谓 "电池" 指的是"');
  assert.equal(stripModelWrapping('  Lithium battery  '), 'Lithium battery');
  assert.equal(stripModelWrapping(''), '');
});

test('buildTranslateSystemPrompt：指定语种、保留占位符，多行与 HTML 各有约束', () => {
  const single = buildTranslateSystemPrompt({ sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text', lineCount: 1 });
  assert.match(single, /into English/);
  assert.match(single, /Zq0qZ/);
  assert.match(single, /single line/);
  assert.doesNotMatch(single, /HTML/);
  const multi = buildTranslateSystemPrompt({ sourceLanguage: 'zh', targetLanguage: 'de', formatType: 'html', lineCount: 3 });
  assert.match(multi, /into Deutsch \(德语\)/);
  assert.match(multi, /exactly 3 lines/);
  assert.match(multi, /HTML fragment/);
});

test('通用大模型（套餐支持模型）走提示词模式：system 提示词代替 translation_options，输出剥掉围栏', async () => {
  clearTranslateEngineCooldown();
  const originalFetch = globalThis.fetch;
  const qwen = config.translate.qwen;
  const original = { mode: qwen.mode, model: qwen.model };
  const bodies = [];
  try {
    qwen.mode = 'prompt';
    qwen.model = 'deepseek-v4.1-flash';
    globalThis.fetch = async (url, options) => {
      bodies.push(JSON.parse(options.body));
      return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '```\nLithium battery\n```' } }] }) };
    };
    const payload = { text: '锂电池 Zq0qZ', sourceLanguage: 'zh', targetLanguage: 'en', formatType: 'text' };
    assert.equal(await requestOnce(payload, ['qwen']), 'Lithium battery');
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].model, 'deepseek-v4.1-flash');
    assert.equal(bodies[0].translation_options, undefined, '通用模型不认 translation_options');
    assert.equal(bodies[0].temperature, 0);
    assert.equal(bodies[0].messages[0].role, 'system');
    assert.match(bodies[0].messages[0].content, /into English/);
    assert.match(bodies[0].messages[0].content, /Zq0qZ/);
    assert.deepEqual(bodies[0].messages[1], { role: 'user', content: '锂电池 Zq0qZ' });
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(qwen, original);
    clearTranslateEngineCooldown();
  }
});

test('译文残留中文的判定：非日语译文含汉字视为未译出；日语译文本身含汉字不算', async () => {
  const { hasResidualCjk } = await import('../src/services/translationCache.js');
  // 线上真实案例：Qwen-MT 把「异常」原样留在了法语译文里
  assert.equal(hasResidualCjk('fr', "de dommage ou d'échauffement异常 de la batterie"), true);
  assert.equal(hasResidualCjk('fr', 'de dommage ou de échauffement anormal de la batterie'), false);
  assert.equal(hasResidualCjk('ja', '電池の異常な発熱'), false);
  assert.equal(hasResidualCjk('fr', ''), false);
  assert.equal(hasResidualCjk('fr', null), false);
});
