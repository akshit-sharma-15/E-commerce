import express from 'express';
import { verifyHumanJwt, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../utils/rbac.js';
import { listSales, getAnalyticsSummary } from '../services/inventoryService.js';

const router = express.Router();

router.use(verifyHumanJwt);

router.get('/', requirePermission(PERMISSIONS.VIEW_SALES), async (req, res, next) => {
  try {
    const { channel, search } = req.query;
    const sales = await listSales({
      channel: channel ? String(channel) : '',
      search: search ? String(search) : '',
    });
    return res.json({ sales });
  } catch (err) {
    return next(err);
  }
});

router.get('/analytics', requirePermission(PERMISSIONS.VIEW_SALES), async (_req, res, next) => {
  try {
    const analytics = await getAnalyticsSummary();
    return res.json({ analytics });
  } catch (err) {
    return next(err);
  }
});

export default router;
