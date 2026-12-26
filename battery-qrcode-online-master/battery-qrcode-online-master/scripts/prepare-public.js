import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'client/dist');
const publicDir = path.join(root, 'server/public');
const indexFile = path.join(distDir, 'index.html');
const cdnOnly = process.argv.includes('--cdn');

if (!fs.existsSync(indexFile)) throw new Error('前端入口 HTML 不存在，请先执行构建');
fs.rmSync(publicDir, { recursive: true, force: true });
fs.mkdirSync(publicDir, { recursive: true });
if (cdnOnly) {
  fs.copyFileSync(indexFile, path.join(publicDir, 'index.html'));
  console.log('已将 CDN 版 index.html 写入 server/public');
} else {
  fs.cpSync(distDir, publicDir, { recursive: true });
  console.log('已将完整前端产物写入 server/public');
}

// PDF 在线预览的 worker 脚本必须由同源提供：前端资源走 CDN 时，组件库里的 worker 地址是跨域的，
// 浏览器不能直接建跨域 worker（会转成 blob: 地址，被 CSP 拦截）。前端固定从 /pdf.worker.min.mjs 加载，
// 这里把前端依赖里的同一份文件（与打包用的 pdfjs-dist 版本一致）放进发布目录，随前端产物一起上传。
// 服务端没有前端依赖，不能在运行时去找这个文件。
const pdfWorker = createRequire(path.join(root, 'client/package.json')).resolve('pdfjs-dist/build/pdf.worker.min.mjs');
fs.copyFileSync(pdfWorker, path.join(publicDir, 'pdf.worker.min.mjs'));
console.log('已将 PDF 预览 worker 写入 server/public/pdf.worker.min.mjs');
