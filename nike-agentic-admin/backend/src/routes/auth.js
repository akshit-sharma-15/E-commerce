import express from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../db/prisma.js';
import { getPermissionsForRole } from '../utils/rbac.js';
import { signHumanJwt, verifyHumanJwt } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';

const router = express.Router();

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await prisma.user.findUnique({
      where: { email: String(email).trim().toLowerCase() },
    });
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = signHumanJwt(user);
    await recordAudit({
      actorType: 'HUMAN',
      actorIdentifier: user.email,
      action: 'HUMAN_LOGIN',
      status: 'SUCCESS',
      details: `Signed in as ${user.role}`,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        permissions: getPermissionsForRole(user.role),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', verifyHumanJwt, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }
    return res.json({
      user: {
        ...user,
        permissions: getPermissionsForRole(user.role),
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
