import assert from 'node:assert/strict';
import { test } from 'node:test';

// 主超级管理员由 SUPER_ADMIN_EMAIL 识别；在导入 config 前设置环境变量（每个测试文件独立进程）
process.env.SUPER_ADMIN_EMAIL = 'Root@Example.com ';
const { isRootSuperuser, publicUser } = await import('../src/middleware/auth.js');

test('主超级管理员：按 SUPER_ADMIN_EMAIL 识别（忽略大小写与首尾空格），登录态用户带该标记', () => {
  assert.equal(isRootSuperuser('root@example.com'), true);
  assert.equal(isRootSuperuser('  ROOT@example.com  '), true);
  assert.equal(isRootSuperuser('admin@example.com'), false);
  assert.equal(isRootSuperuser(''), false);
  assert.deepEqual(publicUser({ id: 1, email: 'root@example.com', name: '系统管理员', is_superuser: 1 }),
    { id: 1, email: 'root@example.com', name: '系统管理员', isSuperuser: true, isRootSuperuser: true });
  assert.equal(publicUser({ id: 2, email: 'a@b.c', name: '普通超级管理员', is_superuser: 1 }).isRootSuperuser, false);
});
