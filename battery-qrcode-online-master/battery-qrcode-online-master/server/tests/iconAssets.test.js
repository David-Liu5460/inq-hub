import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSystemIcon, systemIconUrl, SYSTEM_ICON_ALIAS, SYSTEM_ICON_KEYS } from '../../shared/iconAssets.js';
import { SECTION_BUILTIN_ICONS } from '../../shared/sectionContent.js';
import fs from 'node:fs';
import path from 'node:path';

test('内置合规符号：图片文件齐全，CDN 地址带版本目录', () => {
  const dir = path.join(import.meta.dirname, '../../shared/system-icons/png');
  for (const key of SYSTEM_ICON_KEYS) {
    const file = path.join(dir, `${key}.png`);
    assert.ok(fs.existsSync(file), `缺少 ${key}.png`);
    // PNG 文件头 + 512×512 尺寸，保证标签印刷清晰
    const header = fs.readFileSync(file).subarray(0, 24);
    assert.equal(header.readUInt32BE(16), 512, `${key} 宽度`);
    assert.equal(header.readUInt32BE(20), 512, `${key} 高度`);
  }
  assert.equal(systemIconUrl('ce'), 'https://cdn.topfar-battery.com/battery-qrcode/system-icons/v2/ce.png');
  assert.equal(systemIconUrl('not-exist'), '');
  assert.equal(resolveSystemIcon(' ce '), 'ce');
});

test('旧版自绘图标 key 自动映射到对应的合规符号', () => {
  for (const [legacyKey, key] of Object.entries(SYSTEM_ICON_ALIAS)) {
    assert.equal(resolveSystemIcon(legacyKey), key, legacyKey);
    assert.ok(SYSTEM_ICON_KEYS.includes(key), `${key} 应在合规符号清单里`);
    // 旧 key 仍在白名单内，存量产品保存时不会被丢弃
    assert.ok(SECTION_BUILTIN_ICONS.includes(legacyKey), legacyKey);
  }
  assert.equal(resolveSystemIcon('lead-free'), '', '无铅没有合规图稿，不映射');
});

test('合规符号 key 都在逐项图标白名单内', () => {
  for (const key of SYSTEM_ICON_KEYS) assert.ok(SECTION_BUILTIN_ICONS.includes(key), key);
});
