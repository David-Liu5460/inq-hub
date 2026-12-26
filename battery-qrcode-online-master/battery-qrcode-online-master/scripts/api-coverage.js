/**
 * 接口覆盖清单：跑完接口测试后，回答「服务端一共有多少个接口，其中多少个被真实请求过，还剩哪些没测」。
 *
 * 用法：npm run test:api
 *   1. 从源码解析出全部接口（app.js 的挂载路径 + 各路由文件的 router.get/post/...）
 *   2. 执行全部接口测试（server/tests/api*.test.js），测试每发一个请求就记一条
 *   3. 比对并输出未覆盖清单；带 --strict 时只要有未覆盖的接口就以非零退出
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'server/src');
const strict = process.argv.includes('--strict');

/** 解析路由文件，得到 [{ method, path }]（path 为挂载之后的相对路径）。 */
function routesOf(file) {
  const source = fs.readFileSync(path.join(srcDir, 'routes', file), 'utf8');
  const routes = [];
  const pattern = /router\.(get|post|put|patch|delete|all)\(\s*(\[(.*?)\]|'([^']+)')/g;
  for (const match of source.matchAll(pattern)) {
    const method = match[1].toUpperCase();
    const paths = match[3] ? [...match[3].matchAll(/'([^']+)'/g)].map((item) => item[1]) : [match[4]];
    for (const routePath of paths) routes.push({ method, path: routePath });
  }
  return routes;
}

/** app.js 里「路由变量 → 挂载路径」与「路由变量 → 文件」的对应关系。 */
function collectEndpoints() {
  const app = fs.readFileSync(path.join(srcDir, 'app.js'), 'utf8');
  const files = new Map([...app.matchAll(/import (\w+) from '\.\/routes\/([\w-]+\.js)'/g)].map((m) => [m[1], m[2]]));
  const endpoints = [];
  const unknown = [];
  for (const match of app.matchAll(/app\.use\('([^']+)',\s*(\w+Routes)\)/g)) {
    const [, prefix, variable] = match;
    const file = files.get(variable);
    if (!file) { unknown.push(variable); continue; }
    for (const route of routesOf(file)) {
      endpoints.push({ method: route.method, path: `${prefix.replace(/\/$/, '')}${route.path === '/' && prefix !== '/' ? '' : route.path}`, module: file.replace('.js', '') });
    }
  }
  // 页面路由与健康检查不在 app.js 的 use 列表里，单独补上
  for (const match of app.matchAll(/app\.get\('([^']+)'/g)) endpoints.push({ method: 'GET', path: match[1], module: 'app' });
  return { endpoints, unknown };
}

/** 实际请求路径能否对上某个接口定义（定义里的 :id 之类匹配任意一段，* 匹配剩余部分）。 */
function matches(endpoint, requestPath) {
  const defined = endpoint.path.split('/').filter(Boolean);
  const actual = requestPath.split('?')[0].split('/').filter(Boolean);
  return defined.length === actual.length
    && defined.every((segment, index) => segment.startsWith(':') || segment === '*' || segment === actual[index]);
}

const { endpoints, unknown } = collectEndpoints();
if (unknown.length) {
  console.error(`无法识别的路由变量：${[...new Set(unknown)].join(', ')}（请检查 scripts/api-coverage.js 的解析规则）`);
  process.exit(2);
}

const coverageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bq-api-coverage-'));
const coverageFile = path.join(coverageDir, 'hits.jsonl');
fs.writeFileSync(coverageFile, '');

console.log(`接口总数：${endpoints.length}，开始执行接口测试…\n`);
const started = Date.now();
const run = spawnSync(process.execPath, [
  '--test', '--test-reporter=tap',
  ...fs.readdirSync(path.join(root, 'server/tests')).filter((file) => /^api.*\.test\.js$/.test(file)).map((file) => path.join(root, 'server/tests', file)),
], { cwd: root, env: { ...process.env, API_COVERAGE_FILE: coverageFile }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const output = `${run.stdout || ''}${run.stderr || ''}`;
const summaryLines = output.split('\n').filter((line) => /^# (tests|pass|fail|cancelled|skipped) /.test(line));
console.log(summaryLines.join('\n'));
const failed = output.split('\n').filter((line) => /^\s*not ok /.test(line));
if (failed.length) {
  console.log('\n失败的用例：');
  failed.forEach((line) => console.log(`  ${line.trim()}`));
  console.log('\n完整输出：');
  console.log(output.split('\n').filter((line) => !/^\s+(at |\.\.\.|---|duration_ms|location:|failureType|code:|type:|stack:)/.test(line)).slice(-120).join('\n'));
}

const hits = fs.readFileSync(coverageFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const covered = new Set();
for (const hit of hits) {
  // 同一个路径可能对上多个定义（例如 /:id 与 /export）：按定义顺序取第一个，与服务端的匹配结果一致。
  // router.all 声明的接口（如 /mcp）接受任何方法：优先按请求方法精确匹配，匹配不到再算到 ALL 的接口上，
  // 避免 ALL 的定义排在前面时把同路径的精确方法接口抢走
  const endpoint = endpoints.find((item) => item.method === hit.method && matches(item, hit.path))
    || endpoints.find((item) => item.method === 'ALL' && matches(item, hit.path));
  if (endpoint) covered.add(`${endpoint.method} ${endpoint.path}`);
}
const uncovered = endpoints.filter((item) => !covered.has(`${item.method} ${item.path}`));

console.log(`\n接口覆盖：${endpoints.length - uncovered.length} / ${endpoints.length}（请求 ${hits.length} 次，用时 ${Math.round((Date.now() - started) / 1000)} 秒）`);
if (uncovered.length) {
  const byModule = new Map();
  for (const item of uncovered) {
    if (!byModule.has(item.module)) byModule.set(item.module, []);
    byModule.get(item.module).push(`${item.method} ${item.path}`);
  }
  console.log('\n未被接口测试请求过的接口：');
  for (const [module, items] of [...byModule].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n  ${module}（${items.length}）`);
    items.forEach((item) => console.log(`    ${item}`));
  }
}
fs.rmSync(coverageDir, { recursive: true, force: true });

const testsFailed = failed.length > 0 || /(^|\n)# fail [1-9]/.test(output);
if (testsFailed) process.exit(1);
if (strict && uncovered.length) process.exit(1);
