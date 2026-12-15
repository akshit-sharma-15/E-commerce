import express from 'express';
import { prisma } from '../db/prisma.js';
import { verifyHumanJwt, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../utils/rbac.js';

const router = express.Router();

router.get(
  '/',
  verifyHumanJwt,
  requirePermission(PERMISSIONS.VIEW_INVENTORY),
  async (_req, res, next) => {
    try {
      const logs = await prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return res.json({ logs });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
