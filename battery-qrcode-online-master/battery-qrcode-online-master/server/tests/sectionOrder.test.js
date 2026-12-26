import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SECTION_ORDER, PUBLIC_SECTIONS, normalizeSectionOrder } from '../../shared/sectionOrder.js';

test('默认顺序覆盖全部模块，标签齐全', () => {
  assert.equal(DEFAULT_SECTION_ORDER.length, PUBLIC_SECTIONS.length);
  assert.deepEqual(PUBLIC_SECTIONS.map((item) => item.key), DEFAULT_SECTION_ORDER);
  assert.ok(PUBLIC_SECTIONS.every((item) => item.label && item.labelEn));
});

test('空值与非法输入回退默认顺序', () => {
  for (const value of [null, undefined, '', {}, [], ['unknown', 123], 'overview,manufacturer']) {
    assert.deepEqual(normalizeSectionOrder(value), DEFAULT_SECTION_ORDER);
  }
});

test('自定义顺序保留有效项、去重并按默认顺序补齐缺失模块', () => {
  const input = ['reports', 'materials', 'reports', 'bogus', 'overview'];
  const result = normalizeSectionOrder(input);
  assert.equal(result.length, DEFAULT_SECTION_ORDER.length);
  assert.equal(new Set(result).size, DEFAULT_SECTION_ORDER.length);
  assert.deepEqual(result.slice(0, 3), ['reports', 'materials', 'overview']);
  // 缺失模块按默认顺序补齐在末尾
  assert.deepEqual(result.slice(3), DEFAULT_SECTION_ORDER.filter((key) => !['reports', 'materials', 'overview'].includes(key)));
});

test('完整合法排列原样返回', () => {
  const reversed = [...DEFAULT_SECTION_ORDER].reverse();
  assert.deepEqual(normalizeSectionOrder(reversed), reversed);
});
