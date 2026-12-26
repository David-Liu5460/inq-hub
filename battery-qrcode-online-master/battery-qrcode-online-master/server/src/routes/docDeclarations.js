import { Router } from 'express';
import { authenticate, companyContext, requireActiveSubscription, requirePermission } from '../middleware/auth.js';
import { asyncHandler } from '../utils.js';
import {
  createDocSignature, deleteDocSignature, getCompanyDocStamp, getProductDoc, listDocSignatures, restoreDocSignature,
  setCompanyDocStamp, setDefaultDocSignature,
} from '../services/docDeclarations.js';

// 路径前缀限定在 /:id/doc 下：中间件只作用于这些路径，不会拦到其它请求。
// 注意不要把带鉴权的 router 挂在 /api 根上——app.use('/api', router) 会匹配所有 /api/* 请求，
// 排在后面的 /api/public、/api/uploads 等公开接口都会被要求登录。
// 同一个 router 挂两处：/api/companies/:id/doc/signatures（id 为企业）、/api/products/:id/doc（id 为产品）。
const router = Router();
router.use('/:id/doc', authenticate, companyContext, (req, res, next) => (
  // 签名库的写入属于写操作：订阅到期后只读
  ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? requireActiveSubscription(req, res, next) : next()
));

/** 企业签名库列表。 */
router.get('/:id/doc/signatures', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(await listDocSignatures(req.company.id, req.query.statuses));
}));

/** 新增签名：签署人姓名 + 手写签名图。 */
router.post('/:id/doc/signatures', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.status(201).json(await createDocSignature({ companyId: req.company.id, userId: req.user.id, body: req.body }));
}));

/** 设置 / 取消企业默认签名（每家企业最多一份）。 */
router.put('/:id/doc/signatures/:signatureId/default', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(await setDefaultDocSignature({ companyId: req.company.id, id: Number(req.params.signatureId), label: req.body?.isDefault !== false }));
}));

/** 移入回收站（仍被产品选用时拒绝）。 */
router.delete('/:id/doc/signatures/:signatureId', requirePermission('edit'), asyncHandler(async (req, res) => {
  await deleteDocSignature({ companyId: req.company.id, id: Number(req.params.signatureId), userId: req.user.id });
  res.json({ message: '签名已移入回收站，可在列表筛选「已删除」恢复' });
}));

router.post('/:id/doc/signatures/:signatureId/restore', requirePermission('edit'), asyncHandler(async (req, res) => {
  await restoreDocSignature({ companyId: req.company.id, id: Number(req.params.signatureId) });
  res.json({ message: '签名已恢复，可重新在产品中选用' });
}));

/** 企业电子章（声明文件落款处盖章）。 */
router.get('/:id/doc/stamp', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(await getCompanyDocStamp(req.company.id));
}));

/** 设置 / 取消企业电子章：stamp 为透明底电子章的 PNG data URL，传空字符串取消盖章。 */
router.put('/:id/doc/stamp', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(await setCompanyDocStamp({ companyId: req.company.id, stamp: req.body?.stamp }));
}));

/** 产品声明文件预览：按产品当前保存的数据实时生成。 */
router.get('/:id/doc', requirePermission('edit'), asyncHandler(async (req, res) => {
  res.json(await getProductDoc({ productId: Number(req.params.id), companyId: req.company.id }));
}));

export default router;
