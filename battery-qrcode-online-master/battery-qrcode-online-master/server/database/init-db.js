import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { config } from '../src/config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const connection = await mysql.createConnection({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  multipleStatements: true,
});

try {
  const dbName = config.db.database.replace(/[^a-zA-Z0-9_]/g, '');
  if (!dbName) throw new Error('DB_NAME 只能包含字母、数字和下划线');
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await connection.query(`USE \`${dbName}\``);
  const schema = await fs.readFile(path.join(dirname, 'schema.sql'), 'utf8');
  await connection.query(schema);
  console.log(`数据库 ${dbName} 初始化完成`);

  const adminEmail = String(process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = String(process.env.SUPER_ADMIN_PASSWORD || '');
  if (adminEmail) {
    if (!/^\S+@\S+\.\S+$/.test(adminEmail)) throw new Error('SUPER_ADMIN_EMAIL 格式不正确');
    if (adminPassword.length < 8 || !/[A-Za-z]/.test(adminPassword) || !/\d/.test(adminPassword)) {
      throw new Error('SUPER_ADMIN_PASSWORD 至少 8 位且包含字母和数字');
    }
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await connection.query(
      `INSERT INTO users(email,password_hash,name,is_superuser,status) VALUES(?,?,?,1,'active')
       ON DUPLICATE KEY UPDATE is_superuser=1,status='active',ban_reason=NULL,name=VALUES(name)`,
      [adminEmail, passwordHash, process.env.SUPER_ADMIN_NAME || '系统管理员']);
    console.log(`超级管理员已初始化：${adminEmail}`);
  } else {
    console.log('未配置 SUPER_ADMIN_EMAIL，跳过超级管理员初始化');
  }
} finally {
  await connection.end();
}
