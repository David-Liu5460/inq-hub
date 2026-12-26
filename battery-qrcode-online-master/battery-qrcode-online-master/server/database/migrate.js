import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';

const require = createRequire(import.meta.url);
const dirname = path.dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const conn = await mysql.createConnection(config.db);

try {
  // 执行状态以脚本文件名为唯一身份；编号仅用于排序和可读性，不作为判重依据。
  await conn.query(`CREATE TABLE IF NOT EXISTS _data_migrations (
    script VARCHAR(190) NOT NULL PRIMARY KEY,
    id VARCHAR(40) NOT NULL,
    name VARCHAR(190) NOT NULL,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY idx_migration_id (id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // 过滤 ._ 开头的 AppleDouble 文件（macOS 打包解压残留），避免被当成迁移脚本加载
  const files = (await fs.readdir(path.join(dirname, 'migrate')))
    .filter((file) => file.endsWith('.cjs') && !file.startsWith('._'))
    .sort();
  const migrations = files.map((file) => ({
    file, script: path.basename(file, '.cjs'), migration: require(path.join(dirname, 'migrate', file)),
  }));
  // 编号只决定执行顺序，同号脚本必须显式报错，避免顺序含糊；判重不再依赖它。
  const migrationIds = new Map();
  for (const { file, migration } of migrations) {
    if (migrationIds.has(migration.id)) {
      throw new Error(`迁移编号重复：${migrationIds.get(migration.id)} 与 ${file} 都使用 ${migration.id}。编号仅用于排序，请给其中一个脚本换号`);
    }
    migrationIds.set(migration.id, file);
  }

  // 旧表以编号为主键：同一编号先后放过两个不同脚本时，后一个会被误判为已执行而永久跳过。
  // 首次运行自动升级（幂等）：按 id+name 回填存量记录，磁盘上已消失的历史脚本标记为 legacy 保留。
  const [scriptColumns] = await conn.query("SHOW COLUMNS FROM _data_migrations LIKE 'script'");
  const [primaryKeys] = await conn.query("SHOW INDEX FROM _data_migrations WHERE Key_name='PRIMARY'");
  const legacyTable = !scriptColumns.length || primaryKeys[0]?.Column_name !== 'script';
  if (legacyTable && dryRun) console.log('[dry-run] 迁移记录表仍以编号为键，正式执行时会升级为按脚本文件名登记');
  if (legacyTable && !dryRun) {
    if (!scriptColumns.length) {
      await conn.query('ALTER TABLE _data_migrations ADD COLUMN script VARCHAR(190) NULL AFTER name');
    }
    for (const { script, migration } of migrations) {
      await conn.query('UPDATE _data_migrations SET script=? WHERE id=? AND name=? AND script IS NULL',
        [script, migration.id, migration.name]);
    }
    await conn.query("UPDATE _data_migrations SET script=CONCAT('legacy:',id,':',name) WHERE script IS NULL");
    await conn.query('ALTER TABLE _data_migrations MODIFY script VARCHAR(190) NOT NULL, DROP PRIMARY KEY, ADD PRIMARY KEY (script)');
    console.log('迁移记录表已升级：执行状态按脚本文件名登记，不再依赖编号');
  }

  for (const { file, script, migration } of migrations) {
    // dry-run 且旧表未升级时，只能按 id+name 近似判重，不写任何数据库对象。
    const [applied] = legacyTable && dryRun
      ? await conn.query('SELECT name FROM _data_migrations WHERE id=?', [migration.id])
      : await conn.query('SELECT script FROM _data_migrations WHERE script=?', [script]);
    const alreadyApplied = applied.length
      && (legacyTable && dryRun ? applied[0].name === migration.name : true);
    if (alreadyApplied && !args.has('--force')) continue;
    console.log(`${dryRun ? '[dry-run] ' : ''}执行迁移 ${file}`);
    if (dryRun) continue;
    await migration.up({ conn, log: (message) => console.log(`  ${message}`) });
    await conn.query(`INSERT INTO _data_migrations(script,id,name) VALUES(?,?,?)
      ON DUPLICATE KEY UPDATE name=VALUES(name), applied_at=CURRENT_TIMESTAMP`, [script, migration.id, migration.name]);
  }
  console.log('数据库迁移完成');
} finally {
  await conn.end();
  // 迁移脚本可能间接用到服务层的全局连接池（例如 079 走翻译缓存），池里的空闲连接会让进程无法退出。
  // 部署脚本靠进程退出判断迁移结束，这里必须显式关闭。
  const { pool } = await import('../src/db.js');
  await pool.end();
}
