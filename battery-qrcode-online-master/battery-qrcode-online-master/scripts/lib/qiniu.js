import fs from 'node:fs';
import path from 'node:path';
import qiniu from 'qiniu';

const mimeTypes = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.txt': 'text/plain; charset=utf-8',
};

function collectFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(directory, entry.name);
    return entry.isDirectory() ? collectFiles(filePath) : [filePath];
  });
}

export class QiniuUploader {
  constructor({ accessKey, secretKey, bucket, zone = 'Zone_z2' }) {
    if (!accessKey || !secretKey || !bucket) throw new Error('七牛上传配置不完整');
    if (!qiniu.zone[zone]) throw new Error(`不支持的七牛区域：${zone}`);
    this.bucket = bucket;
    const mac = new qiniu.auth.digest.Mac(accessKey, secretKey);
    const config = new qiniu.conf.Config({ zone: qiniu.zone[zone] });
    this.bucketManager = new qiniu.rs.BucketManager(mac, config);
    this.formUploader = new qiniu.form_up.FormUploader(config);
    this.mac = mac;
  }

  removeFile(key) {
    return new Promise((resolve) => this.bucketManager.delete(this.bucket, key, () => resolve()));
  }

  uploadFile(key, filePath) {
    return new Promise((resolve, reject) => {
      const putPolicy = new qiniu.rs.PutPolicy({ scope: `${this.bucket}:${key}` });
      const token = putPolicy.uploadToken(this.mac);
      const putExtra = new qiniu.form_up.PutExtra();
      putExtra.mimeType = mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      this.formUploader.putFile(token, key, filePath, putExtra, (error, body, info) => {
        if (error) return reject(error);
        if (info.statusCode === 200) return resolve(body);
        reject(new Error(`七牛上传返回 HTTP ${info.statusCode}: ${JSON.stringify(body)}`));
      });
    });
  }
}

export async function uploadDistToQiniu(uploader, distDir, prefix) {
  const files = collectFiles(distDir).filter((file) => path.relative(distDir, file) !== 'index.html');
  let success = 0;
  let failed = 0;
  console.log(`准备上传 ${files.length} 个前端资源到 ${uploader.bucket}/${prefix}/`);
  for (const filePath of files) {
    const relativePath = path.relative(distDir, filePath).split(path.sep).join('/');
    const key = `${prefix}/${relativePath}`;
    try {
      await uploader.removeFile(key);
      await uploader.uploadFile(key, filePath);
      success += 1;
      console.log(`已上传 ${key}`);
    } catch (error) {
      failed += 1;
      console.error(`上传失败 ${key}: ${error.message}`);
    }
  }
  return { success, failed };
}
