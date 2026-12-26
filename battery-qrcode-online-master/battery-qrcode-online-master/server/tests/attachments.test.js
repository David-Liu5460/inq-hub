import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAttachmentDisplayName, ATTACHMENT_TYPES, ATTACHMENT_TYPE_VALUES } from '../../shared/productOptions.js';

test('附件类型只区分检测报告与证书两种', () => {
  assert.deepEqual(ATTACHMENT_TYPES.map((item) => item.value), ['report', 'certificate']);
  assert.equal(ATTACHMENT_TYPE_VALUES.has('report'), true);
  assert.equal(ATTACHMENT_TYPE_VALUES.has('certificate'), true);
  assert.equal(ATTACHMENT_TYPE_VALUES.has('msds'), false);
});

test('附件展示名称默认取文件名', () => {
  assert.equal(resolveAttachmentDisplayName('', 'UN38.3 测试报告.pdf', false), 'UN38.3 测试报告.pdf');
  assert.equal(resolveAttachmentDisplayName('   ', 'MSDS.pdf', false), 'MSDS.pdf');
  assert.equal(resolveAttachmentDisplayName(undefined, '证书.pdf', false), '证书.pdf');
});

test('单份附件可自定义展示名称，批量上传时逐份取各自文件名', () => {
  assert.equal(resolveAttachmentDisplayName('IEC 62133 报告', 'a.pdf', false), 'IEC 62133 报告');
  assert.equal(resolveAttachmentDisplayName('IEC 62133 报告', 'a.pdf', true), 'a.pdf');
  assert.equal(resolveAttachmentDisplayName('IEC 62133 报告', 'b.pdf', true), 'b.pdf');
});
