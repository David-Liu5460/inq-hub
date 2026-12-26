/**
 * 建库脚本与迁移脚本的一致性检查。
 *
 * 线上的库是一路执行迁移升级上来的，而全新部署用的是 schema.sql 一次性建表。两者最终结构必须一致：
 * 任何一次迁移给表加了列，都要同步写进 schema.sql，否则全新部署的环境会缺列，
 * 代码里用到该列的接口（例如复制产品、添加子产品）一调用就报服务器异常。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const databaseDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../database');

/** schema.sql 里每张表的列名。 */
function schemaColumns(schema) {
  const tables = new Map();
  for (const [, table, body] of schema.matchAll(/^CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)^\) ENGINE/gm)) {
    const columns = [...body.matchAll(/^\s{2}([a-z_0-9]+)\s+(?:BIGINT|VARCHAR|TEXT|MEDIUMTEXT|LONGTEXT|JSON|ENUM|TINYINT|SMALLINT|INT|DECIMAL|DATETIME|CHAR|DATE|TIMESTAMP)\b/gm)]
      .map((match) => match[1]);
    tables.set(table, new Set(columns));
  }
  return tables;
}

test('迁移给表加的列与新建的表都已同步到 schema.sql（全新部署与升级上来的库结构一致）', () => {
  const schema = fs.readFileSync(path.join(databaseDir, 'schema.sql'), 'utf8');
  const tables = schemaColumns(schema);
  assert.ok(tables.size >= 30, `schema.sql 应包含全部数据表，实际 ${tables.size} 张`);

  const files = fs.readdirSync(path.join(databaseDir, 'migrate'))
    .filter((file) => file.endsWith('.cjs') && !file.startsWith('._')).sort();
  const sources = new Map(files.map((file) => [file, fs.readFileSync(path.join(databaseDir, 'migrate', file), 'utf8')]));

  const missing = [];
  const unknownTables = new Set();
  for (const [index, file] of files.entries()) {
    const source = sources.get(file);
    // 迁移新建的表必须也写进 schema.sql
    for (const [, table] of source.matchAll(/CREATE TABLE IF NOT EXISTS\s+`?(\w+)/gi)) {
      if (!tables.has(table)) unknownTables.add(`${file}: ${table}`);
    }
    for (const [, table, column] of source.matchAll(/ALTER TABLE\s+`?(\w+)`?\s+ADD\s+(?:COLUMN\s+)?`?(\w+)`?\s+(?:BIGINT|VARCHAR|TEXT|MEDIUMTEXT|LONGTEXT|JSON|ENUM|TINYINT|SMALLINT|INT|DECIMAL|DATETIME|CHAR|DATE|TIMESTAMP|BOOLEAN)\b/gi)) {
      if (!tables.has(table)) { unknownTables.add(`${file}: ${table}`); continue; }
      if (tables.get(table).has(column)) continue;
      // 之后被迁移删掉的列不算缺（删除语句里的列名有的是写死的，有的来自同文件里的字面量数组）
      const droppedLater = files.slice(index + 1).some((later) => {
        const text = sources.get(later);
        if (!/DROP COLUMN/i.test(text)) return false;
        return new RegExp(`DROP COLUMN(?: IF EXISTS)?\\s+\`?${column}\`?\\b`, 'i').test(text)
          || new RegExp(`['"]${column}['"]`).test(text);
      });
      if (!droppedLater) missing.push(`${file}: ${table}.${column}`);
    }
  }

  assert.deepEqual([...unknownTables], [], '迁移新建的表没有写进 schema.sql');
  assert.deepEqual(missing, [], '迁移新增的列没有写进 schema.sql，全新部署的库会缺这些列');
});
