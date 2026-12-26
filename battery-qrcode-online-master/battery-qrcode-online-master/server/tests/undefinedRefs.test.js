/**
 * 未声明引用检查：扫描 server/src 下全部源码，找出使用了但没有声明、也不属于运行时全局的标识符。
 *
 * 背景：路由处理函数里的变量漏写取值语句时，只有请求真正打到该分支才会抛 ReferenceError（表现为「服务器异常」），
 * 语法检查与不覆盖该分支的单测都发现不了。这里用语法解析加作用域分析，在跑测试时把这类问题全部找出来。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

const SRC_DIR = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src');

const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const SCOPE_TYPES = new Set([
  ...FUNCTION_TYPES, 'BlockStatement', 'StaticBlock', 'CatchClause', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchStatement',
]);

/** 运行时全局：globalThis 自带的，加上不在 globalThis 上的保留字与 Node 模块级变量。 */
const GLOBALS = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  'undefined', 'NaN', 'Infinity', 'arguments', 'eval', 'require', 'module', 'exports', '__dirname', '__filename', 'global', 'root',
]);

/** 节点的直接子节点（含所在的键名，用于判断标识符处于声明位还是引用位）。 */
function childEntries(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (['type', 'start', 'end', 'loc', 'range'].includes(key)) continue;
    const value = node[key];
    if (Array.isArray(value)) {
      value.forEach((child) => { if (child && typeof child.type === 'string') out.push([key, child]); });
    } else if (value && typeof value.type === 'string') {
      out.push([key, value]);
    }
  }
  return out;
}

/** 解构声明里的标识符（对象属性名、成员表达式不属于声明）。 */
function addPattern(pattern, scope) {
  if (!pattern || typeof pattern.type !== 'string') return;
  if (pattern.type === 'Identifier') scope.names.add(pattern.name);
  else if (pattern.type === 'RestElement') addPattern(pattern.argument, scope);
  else if (pattern.type === 'AssignmentPattern') addPattern(pattern.left, scope);
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((item) => addPattern(item.type === 'RestElement' ? item : item.value, scope));
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((item) => addPattern(item, scope));
}

/** 当前作用域内的声明（var 以外）。 */
function declare(node, scope) {
  if (node.type === 'VariableDeclaration') node.declarations.forEach((item) => addPattern(item.id, scope));
  else if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') { if (node.id) scope.names.add(node.id.name); }
  else if (node.type === 'ImportDeclaration') node.specifiers.forEach((item) => scope.names.add(item.local.name));
  else if (node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration') { if (node.declaration) declare(node.declaration, scope); }
}

/** var 声明提升到函数级作用域：穿过块语句继续查找，遇到函数即止。 */
function hoistVar(node, scope) {
  for (const [, child] of childEntries(node)) {
    if (FUNCTION_TYPES.has(child.type)) continue;
    if (child.type === 'VariableDeclaration' && child.kind === 'var') child.declarations.forEach((item) => addPattern(item.id, scope));
    hoistVar(child, scope);
  }
}

function collect(node, scope) {
  for (const [, child] of childEntries(node)) {
    if (SCOPE_TYPES.has(child.type)) { declare(child, scope); hoistVar(child, scope); continue; }
    declare(child, scope);
    collect(child, scope);
  }
}

/** 函数体、循环体这类块语句就是所在作用域本身，不另起一层（否则函数体顶层的声明会收集不到）。 */
function isInlineBody(node, key, child) {
  return key === 'body' && child.type === 'BlockStatement'
    && (FUNCTION_TYPES.has(node.type) || ['CatchClause', 'ForStatement', 'ForInStatement', 'ForOfStatement'].includes(node.type));
}

/** 标识符是否处于引用位（属性名、标签名、导入导出名、声明位都不算引用）。 */
function isReference(parent, key) {
  if (!parent) return true;
  switch (parent.type) {
    case 'MemberExpression':
    case 'OptionalMemberExpression':
      return parent.computed || key === 'object';
    case 'Property':
    case 'MethodDefinition':
    case 'PropertyDefinition':
      return parent.computed || key === 'value';
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
      return key !== 'label';
    case 'ExportSpecifier':
      return key === 'local';
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ImportAttribute':
    case 'ExportAttribute':
    case 'MetaProperty':
      return false;
    case 'VariableDeclarator':
      return key !== 'id';
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      return key !== 'id' && key !== 'params';
    default:
      return true;
  }
}

function visit(node, scope, parent, key) {
  if (!node || typeof node.type !== 'string') return;
  if (node.type === 'Identifier') {
    if (!isReference(parent, key)) return;
    const name = node.name;
    for (let current = scope; current; current = current.parent) {
      if (current.names.has(name)) return;
    }
    if (!GLOBALS.has(name)) problems.push({ name, file: currentFile, line: node.loc.start.line });
    return;
  }
  for (const [childKey, child] of childEntries(node)) {
    if (SCOPE_TYPES.has(child.type)) analyzeScope(child, scope);
    // 转导出（export { A, B } from '...'）里的名字是导出名，不是对本地标识符的引用
    else if (node.type === 'ExportNamedDeclaration' && node.source && childKey === 'specifiers') continue;
    else visit(child, scope, node, childKey);
  }
}

const problems = [];
let currentFile = '';

function analyzeScope(node, parentScope) {
  const scope = { names: new Set(), parent: parentScope };
  if (node.type !== 'FunctionDeclaration' && FUNCTION_TYPES.has(node.type) && node.id) scope.names.add(node.id.name);
  if (FUNCTION_TYPES.has(node.type)) node.params.forEach((param) => addPattern(param, scope));
  if (node.type === 'CatchClause') addPattern(node.param, scope);

  for (const [key, child] of childEntries(node)) {
    if (SCOPE_TYPES.has(child.type) && !isInlineBody(node, key, child)) { declare(child, scope); hoistVar(child, scope); continue; }
    declare(child, scope);
    collect(child, scope);
  }
  for (const [key, child] of childEntries(node)) {
    if (SCOPE_TYPES.has(child.type) && !isInlineBody(node, key, child)) { analyzeScope(child, scope); continue; }
    visit(child, scope, node, key);
  }
}

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.js') ? [path] : [];
  });
}

test('后端源码没有未声明的引用（漏写取值语句会让接口直接返回服务器异常）', () => {
  const files = sourceFiles(SRC_DIR);
  assert.ok(files.length > 10, '应扫描到后端源码文件');
  for (const file of files) {
    currentFile = relative(SRC_DIR, file);
    analyzeScope(parse(readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', locations: true }), null);
  }
  assert.deepEqual(problems.map((item) => `${item.file}:${item.line} ${item.name}`), []);
});
