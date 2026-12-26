import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, companyContext } from '../middleware/auth.js';
import { serializeProduct } from '../services/products.js';
import { asyncHandler } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);

router.get('/', asyncHandler(async (req, res) => {
  const [products, traces, visits, expiring, recent] = await Promise.all([
    query("SELECT COUNT(*) AS total,SUM(status='published') AS published,SUM(status='pending') AS pending FROM products WHERE company_id=? AND deleted_at IS NULL", [req.company.id]),
    query('SELECT COUNT(*) AS total,COALESCE(SUM(total_views),0) AS views FROM traces WHERE company_id=?', [req.company.id]),
    query('SELECT COALESCE(SUM(views),0) AS today FROM trace_visit_daily v JOIN traces t ON t.id=v.trace_id WHERE t.company_id=? AND v.visit_date=CURDATE()', [req.company.id]),
    query('SELECT COUNT(*) AS total FROM attachments WHERE company_id=? AND deleted_at IS NULL AND valid_until IS NOT NULL AND valid_until<=DATE_ADD(CURDATE(),INTERVAL 30 DAY)', [req.company.id]),
    query('SELECT id,product_name,model,batch_no,status,review_status,updated_at FROM products WHERE company_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 5', [req.company.id]), // 看板最近 5 条，非分页
  ]);
  res.json({
    products: products[0], traces: traces[0], todayViews: visits[0].today,
    expiringReports: expiring[0].total, recent: recent.map(serializeProduct),
  });
}));

export default router;
