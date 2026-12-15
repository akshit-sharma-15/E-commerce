import { prisma } from '../db/prisma.js';

export async function recordAudit({
  actorType,
  actorIdentifier,
  action,
  targetSku = null,
  status,
  details = null,
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorType,
        actorIdentifier,
        action,
        targetSku,
        status,
        details: details ? String(details).slice(0, 500) : null,
      },
    });
  } catch (err) {
    // Non-fatal: audit failures should not crash primary business flows
    console.warn('AuditLog write skipped:', err?.message || err);
  }
}
