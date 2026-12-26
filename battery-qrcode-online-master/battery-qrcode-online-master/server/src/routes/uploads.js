import { Router } from 'express';
import multer from 'multer';
import { query } from '../db.js';
import { authenticate, companyContext, requirePermission } from '../middleware/auth.js';
import { assertIconFile, decodeUploadName, uploadFile } from '../services/storage.js';
import { MAX_PRODUCT_IMAGE_BYTES } from '../../../shared/productOptions.js';
import { asyncHandler, HttpError } from '../utils.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
const productUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PRODUCT_IMAGE_BYTES, files: 1 } });

router.use(authenticate, companyContext);

/** 企业图标库：富文本里插入过的自定义图标，可跨产品重复使用。 */
router.get('/icons', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT id,original_name AS name,url,file_size AS fileSize,created_at AS createdAt
     FROM icon_assets WHERE company_id=? ORDER BY id DESC LIMIT 100`, [req.company.id]);
  res.json({ items: rows });
}));

/** 上传富文本自定义图标，同时存入企业图标库供复用。 */
router.post('/image', requirePermission('edit'), upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, '请选择图标图片文件');
  assertIconFile(req.file);
  const stored = await uploadFile(req.file, req.company.id);
  await query(
    `INSERT IGNORE INTO icon_assets(company_id,original_name,storage_key,url,file_size,mime_type,created_by)
     VALUES(?,?,?,?,?,?,?)`,
    [req.company.id, decodeUploadName(req.file.originalname).slice(0, 255), stored.key, stored.url, req.file.size, req.file.mimetype, req.user.id]);
  res.status(201).json({ url: stored.url, message: '图标已上传并保存到企业图标库' });
}));

/** 上传企业 Logo（展示在公开档案制造商板块与公开企业目录）；有企业资料权限即可上传，不进入图标库。 */
router.post('/company-logo', requirePermission('profile'), upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, '请选择 Logo 图片文件');
  assertIconFile(req.file, { label: '企业 Logo' });
  const stored = await uploadFile(req.file, req.company.id);
  res.status(201).json({ url: stored.url, message: '企业 Logo 已上传' });
}));

/** 上传产品图片（选填，最多 5 张，展示在公开档案），不进入企业图标库。 */
router.post('/product-image', requirePermission('edit'), productUpload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, '请选择产品图片文件');
  assertIconFile(req.file, { maxBytes: MAX_PRODUCT_IMAGE_BYTES, label: '产品图片' });
  const stored = await uploadFile(req.file, req.company.id);
  res.status(201).json({ url: stored.url, message: '产品图片已上传' });
}));

export default router;
