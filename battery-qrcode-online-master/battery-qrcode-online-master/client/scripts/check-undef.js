// 构建前的白屏防线：检查 client/src 下所有源码里有没有「用了但没定义、也没导入」的变量。
// Vite / esbuild 打包不做这类检查，引用一个不存在的变量也能构建成功，上线后在渲染时抛
// ReferenceError；React 没有错误边界时整棵页面树被卸载，表现为白屏。
//
// 用法：node scripts/check-undef.js [目录]（默认 src）。发现问题时退出码为 1。
// 由 vite.config.js 在构建开始前调用：构建直接失败，不带病产物上线。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';

// @babel/traverse 在 Babel 7 里是 CommonJS 导出，8 起是默认导出
const traverse = traverseModule.default || traverseModule;

// 浏览器与页面用到的全局变量。新增了第三方脚本注入的全局（如统计 SDK）时在这里登记。
const GLOBALS = new Set([
  // window / document 及常用属性
  'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'screen', 'self', 'top', 'parent', 'frames',
  'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset', 'devicePixelRatio', 'matchMedia',
  'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  // 计时器 / 异步
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone', 'reportError',
  // 对象与类
  'console', 'fetch', 'Image', 'Audio', 'Option', 'Blob', 'File', 'FileReader', 'FormData', 'XMLHttpRequest', 'WebSocket', 'Worker', 'SharedWorker',
  'AbortController', 'AbortSignal', 'Event', 'CustomEvent', 'EventTarget', 'UIEvent', 'MouseEvent', 'KeyboardEvent', 'TouchEvent', 'PointerEvent',
  'FocusEvent', 'InputEvent', 'WheelEvent', 'DragEvent', 'ClipboardEvent', 'ClipboardItem', 'DataTransfer', 'Node', 'Element', 'HTMLElement',
  'HTMLCanvasElement', 'HTMLImageElement', 'HTMLInputElement', 'HTMLVideoElement', 'SVGElement', 'DocumentFragment', 'Range', 'Text', 'DOMRect',
  'DOMParser', 'XMLSerializer', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'PerformanceObserver', 'getSelection',
  'CanvasRenderingContext2D', 'Path2D', 'ImageData', 'OffscreenCanvas', 'ImageBitmap', 'CanvasPattern', 'CSS',
  'URL', 'URLSearchParams', 'URL.createObjectURL', 'URL.revokeObjectURL', 'TextEncoder', 'TextDecoder', 'atob', 'btoa', 'crypto', 'indexedDB',
  'alert', 'confirm', 'prompt', 'open', 'close', 'print', 'scrollTo', 'scrollIntoView', 'focus', 'blur',
  // JS 内置与模块环境
  'globalThis', 'undefined', 'NaN', 'arguments', 'require', 'process', 'module', 'exports', '__dirname', '__filename',
  ...[
    'Object', 'Function', 'Boolean', 'Symbol', 'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
    'Number', 'BigInt', 'Math', 'Date', 'String', 'RegExp', 'Array', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
    'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef',
    'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Atomics', 'JSON', 'Promise', 'Reflect', 'Proxy', 'Intl', 'FinalizationRegistry', 'Iterator',
    'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURI', 'decodeURI', 'encodeURIComponent', 'decodeURIComponent', 'eval',
  ],
]);

const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs']);

function listSources(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      out.push(...listSources(full));
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

/** 检查一个文件，返回错误信息列表（空数组表示没有问题）。 */
export function checkFile(file) {
  const code = fs.readFileSync(file, 'utf8');
  const errors = [];
  const report = (node, name) => errors.push({ file, line: node.loc.start.line, column: node.loc.start.column + 1, name });
  let ast;
  try {
    ast = parse(code, { sourceType: 'module', plugins: ['jsx'], errorRecovery: true });
  } catch (error) {
    return [{ file, line: error.loc?.line || 0, column: error.loc?.column || 0, name: '', message: `语法错误：${error.message}` }];
  }
  const isKnown = (name) => GLOBALS.has(name);
  traverse(ast, {
    ReferencedIdentifier(path) {
      const { node } = path;
      if (!path.isIdentifier() || isKnown(node.name) || path.scope.getBinding(node.name)) return;
      report(node, node.name);
    },
    // JSX 里的组件名不是 Identifier：没导入就直接写 <Foo /> 同样会在运行时报错
    JSXOpeningElement(path) {
      const name = path.node.name;
      if (name.type !== 'JSXIdentifier' || /^[a-z]/.test(name.name) || isKnown(name.name) || path.scope.getBinding(name.name)) return;
      report(name, name.name);
    },
  });
  return errors;
}

/** 检查目录下的全部源码，返回错误信息列表。 */
export function checkDirectory(dir) {
  return listSources(dir).flatMap(checkFile);
}

function format(errors) {
  return errors.map((item) => `${path.relative(process.cwd(), item.file)}:${item.line}:${item.column}  ${item.message || `'${item.name}' is not defined`}`).join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = path.resolve(process.argv[2] || 'src');
  const errors = checkDirectory(target);
  if (errors.length) {
    console.error(`[check-undef] 发现 ${errors.length} 处未定义的变量（上线后会白屏）：\n${format(errors)}`);
    process.exit(1);
  }
  console.log('[check-undef] 没有未定义的变量');
}

export { format };
