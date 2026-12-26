import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import qiniu from 'qiniu';
import { config } from '../config.js';
import { HttpError, randomToken } from '../utils.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
// 本地驱动的文件保存目录：默认是项目下的 uploads；可用 UPLOAD_DIR 指到别处（接口测试用临时目录，避免把测试文件写进项目）
const uploadRoot = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.resolve(dirname, '../../uploads');

/**
 * 还原上传文件名编码：multer / busboy 默认按 latin1 解析 multipart 文件名，
 * 浏览器上传的中文名会被解析成乱码，需按 UTF-8 重新解码。
 * 仅当「原值不含中日韩字符、且解码后能读出中文」时才采用解码结果，避免误伤正常名称。
 */
export function decodeUploadName(name) {
  const raw = String(name || '');
  if (!raw || !/[^\x00-\x7F]/.test(raw)) return raw;
  if (/[\u3400-\u9fff]/.test(raw)) return raw;
  const fixed = Buffer.from(raw, 'latin1').toString('utf8');
  if (fixed.includes('\uFFFD') || !/[\u3400-\u9fff]/.test(fixed)) return raw;
  return fixed;
}

/** 上传附件到七牛云；本地开发可使用 local 驱动。 */
export async function uploadFile(file, companyId) {
  const originalName = decodeUploadName(file.originalname);
  const ext = path.extname(originalName).toLowerCase().slice(0, 12);
  const key = `battery-qrcode/${companyId}/${Date.now()}-${randomToken(8)}${ext}`;
  if (config.storage.driver === 'qiniu') {
    if (!config.storage.accessKey || !config.storage.secretKey || !config.storage.bucket || !config.storage.domain) {
      throw new HttpError(500, '七牛云存储配置不完整');
    }
    const mac = new qiniu.auth.digest.Mac(config.storage.accessKey, config.storage.secretKey);
    const putPolicy = new qiniu.rs.PutPolicy({ scope: config.storage.bucket, expires: 3600 });
    const formUploader = new qiniu.form_up.FormUploader(new qiniu.conf.Config());
    const extra = new qiniu.form_up.PutExtra(null, { mimeType: file.mimetype });
    await new Promise((resolve, reject) => {
      formUploader.put(putPolicy.uploadToken(mac), key, file.buffer, extra, (err, body, info) => {
        if (err) reject(err);
        else if (info.statusCode !== 200) reject(new Error(`七牛上传失败：${info.statusCode}`));
        else resolve(body);
      });
    });
    return { key, url: `${config.storage.domain}/${encodeURI(key)}` };
  }
  const relative = key.split('/').join(path.sep);
  const target = path.join(uploadRoot, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, file.buffer);
  return { key, url: `/uploads/${encodeURI(key)}` };
}

export function getUploadRoot() {
  return uploadRoot;
}

/** 校验上传文件扩展名和 PDF 文件头，不能仅信任浏览器声明的 MIME。 */
export function assertPdfFile(file) {
  if (!file?.originalname?.toLowerCase().endsWith('.pdf') || file.buffer?.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new HttpError(400, '仅支持有效的 PDF 检测报告或证书');
  }
}

export const MAX_ICON_BYTES = 2 * 1024 * 1024;
// 不支持 SVG：内联渲染会引入脚本执行风险，统一要求位图格式。
const iconSignatures = {
  '.png': (buffer) => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  '.jpg': (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  '.jpeg': (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  '.webp': (buffer) => buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP',
};

/** 校验上传图片：扩展名、大小与文件头签名，不能仅信任浏览器声明的 MIME。 */
export function assertIconFile(file, { maxBytes = MAX_ICON_BYTES, label = '图标' } = {}) {
  const ext = path.extname(String(file?.originalname || '').toLowerCase());
  const test = iconSignatures[ext];
  if (!test) throw new HttpError(400, `${label}仅支持 PNG、JPG、JPEG、WEBP 图片`);
  if (!file.buffer?.length) throw new HttpError(400, `${label}文件为空`);
  if (file.size > maxBytes) throw new HttpError(400, `${label}大小不能超过 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  if (!test(file.buffer)) throw new HttpError(400, `${label}文件内容与扩展名不一致`);
  return true;
}

const docImageMimeTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/**
 * 校验符合性声明（DOC）文件：只接受 PDF 或位图图片，按扩展名 + 文件头签名判定，不信任浏览器声明的 MIME。
 * 返回落库的 MIME 类型。
 */
export function assertDocFile(file) {
  const name = String(file?.originalname || '');
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') {
    if (!file.buffer?.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new HttpError(400, '符合性声明文件内容与扩展名不一致');
    return 'application/pdf';
  }
  const mimeType = docImageMimeTypes[ext];
  if (!mimeType) throw new HttpError(400, '符合性声明仅支持 PDF 或 PNG、JPG、JPEG、WEBP 图片');
  if (!file.buffer?.length) throw new HttpError(400, '符合性声明文件为空');
  if (!iconSignatures[ext](file.buffer)) throw new HttpError(400, '符合性声明文件内容与扩展名不一致');
  return mimeType;
}

/** 生成兼容中文文件名的下载响应头，并移除响应头控制字符。 */
export function attachmentContentDisposition(disposition, filename) {
  const action = disposition === 'attachment' ? 'attachment' : 'inline';
  const original = String(filename || 'document.pdf').replace(/[\r\n]/g, '_');
  const fallback = original.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'document.pdf';
  return `${action}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(original)}`;
}

/** 将本地或七牛附件流式写入响应，支持浏览器内联预览和强制下载。 */
export async function streamStoredFile(attachment, disposition, res) {
  const safeMimeTypes = new Set([
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]);
  const setHeaders = (contentLength) => {
    res.setHeader('Content-Type', safeMimeTypes.has(attachment.mime_type) ? attachment.mime_type : 'application/octet-stream');
    res.setHeader('Content-Disposition', attachmentContentDisposition(disposition, attachment.original_name));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (contentLength > 0) res.setHeader('Content-Length', contentLength);
  };

  if (String(attachment.url).startsWith('/uploads/')) {
    const root = path.resolve(uploadRoot);
    const target = path.resolve(root, String(attachment.storage_key));
    if (!target.startsWith(`${root}${path.sep}`)) throw new HttpError(404, '附件文件不存在');
    const stat = await fs.stat(target).catch(() => { throw new HttpError(404, '附件文件不存在'); });
    if (!stat.isFile()) throw new HttpError(404, '附件文件不存在');
    setHeaders(stat.size);
    await pipeline(createReadStream(target), res);
    return;
  }

  let response;
  try {
    response = await fetch(attachment.url, { signal: AbortSignal.timeout(60000) });
  } catch {
    throw new HttpError(502, '附件暂时无法读取，请稍后重试');
  }
  if (!response.ok || !response.body) throw new HttpError(502, '附件暂时无法读取，请稍后重试');
  setHeaders(Number(response.headers.get('content-length')) || 0);
  await pipeline(Readable.fromWeb(response.body), res);
}
