import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { hasPermission } from '../utils/rbac.js';
import { recordAudit } from '../services/auditService.js';

export function signHumanJwt(user) {
  return jwt.sign(
    {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      type: 'human',
    },
    env.jwtSecret,
    { expiresIn: '12h' }
  );
}

export function signAgentJwt(agentKey) {
  return jwt.sign(
    {
      agentKeyId: agentKey.id,
      name: agentKey.name,
      keyPrefix: agentKey.keyPrefix,
      role: agentKey.role,
      type: 'agent',
    },
    env.agentJwtSecret,
    { expiresIn: '1h' }
  );
}

export function verifyHumanJwt(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization Bearer token' });
  }
  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    if (decoded.type !== 'human') {
      return res.status(401).json({ error: 'Invalid human token type' });
    }
    req.user = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Expired or invalid JWT token' });
  }
}

export function requireRole(allowedRoles = []) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthenticated' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      await recordAudit({
        actorType: 'HUMAN',
        actorIdentifier: req.user.email,
        action: `${req.method} ${req.originalUrl}`,
        targetSku: req.body?.sku || req.params?.sku || null,
        status: 'DENIED',
        details: `Role ${req.user.role} not in [${allowedRoles.join(', ')}]`,
      });
      return res.status(403).json({
        error: 'Forbidden',
        message: `Role ${req.user.role} is not permitted for this route`,
      });
    }
    return next();
  };
}

export function requirePermission(permission) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthenticated' });
    }
    if (!hasPermission(req.user.role, permission)) {
      await recordAudit({
        actorType: 'HUMAN',
        actorIdentifier: req.user.email,
        action: `${req.method} ${req.originalUrl} (${permission})`,
        targetSku: req.body?.sku || req.params?.sku || null,
        status: 'DENIED',
        details: `Role ${req.user.role} lacks ${permission}`,
      });
      return res.status(403).json({
        error: 'Forbidden',
        message: `Role ${req.user.role} is not permitted to perform ${permission}`,
      });
    }
    return next();
  };
}

// Option B: Strict Token Exchange Only for Agent API endpoints
export function verifyAgentJwt(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    const hasRawKey = Boolean(req.headers['x-api-key']);
    return res.status(401).json({
      error: 'Unauthorized',
      message: hasRawKey
        ? 'Direct x-api-key header is disabled. Exchange your API key at POST /api/agent/login for a Bearer JWT first.'
        : 'Missing Authorization: Bearer <agent_jwt>. Call POST /api/agent/login to obtain a short-lived Agent JWT.',
    });
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, env.agentJwtSecret);
    if (decoded.type !== 'agent') {
      return res.status(401).json({ error: 'Invalid agent token type' });
    }
    req.agent = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Expired or invalid Agent Bearer JWT' });
  }
}

export const verifyAgentAuth = verifyAgentJwt;

export function requireAgentScope(requiredRole) {
  return async (req, res, next) => {
    if (!req.agent) {
      return res.status(401).json({ error: 'Unauthenticated agent' });
    }
    if (requiredRole === 'agent_manager' && req.agent.role !== 'agent_manager') {
      await recordAudit({
        actorType: 'AGENT',
        actorIdentifier: req.agent.name || req.agent.keyPrefix,
        action: `${req.method} ${req.originalUrl}`,
        targetSku: req.body?.sku || null,
        status: 'DENIED',
        details: `Insufficient agent scope (${req.agent.role}; requires agent_manager)`,
      });
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Insufficient agent scope (requires agent_manager)',
        agentRole: req.agent.role,
      });
    }
    return next();
  };
}
