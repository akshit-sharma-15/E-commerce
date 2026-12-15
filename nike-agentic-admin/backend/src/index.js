import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import salesRoutes from './routes/sales.js';
import aiRoutes from './routes/ai.js';
import agentRoutes from './routes/agent.js';
import auditRoutes from './routes/audit.js';
import { AppError } from './services/inventoryService.js';
import { isTransientPrismaError } from './db/prisma.js';

export function createApp() {
  const app = express();

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const isVercelOrigin = (urlStr) => {
    try {
      return /\.vercel\.app$/i.test(new URL(urlStr).hostname);
    } catch {
      return false;
    }
  };

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (env.corsOrigin === '*') return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (
          allowedOrigins.includes(normalized) ||
          normalized === 'http://localhost:5173' ||
          normalized === 'http://127.0.0.1:5173' ||
          isVercelOrigin(normalized)
        ) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked origin: ${origin}`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));

  app.get('/', (_req, res) => { res.status(200).json({ status: 'ok', service: 'nike-agentic-backend' }); });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'nike-agentic-backend',
      timestamp: new Date().toISOString(),
      geminiConfigured: Boolean(env.geminiApiKey),
      agentAuthMode: 'strict_token_exchange',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/sales', salesRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/agent', agentRoutes);
  app.use('/api/audit', auditRoutes);

  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: err.message,
        details: err.details || undefined,
      });
    }
    if (isTransientPrismaError(err)) {
      console.error('Database connectivity error:', err?.message || err);
      return res.status(503).json({
        error: 'Database Temporarily Unavailable',
        message: 'Could not reach PostgreSQL (Neon may be waking up). Please retry in a moment.',
      });
    }
    console.error('Unhandled API error:', err);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: err?.message || 'Unexpected error',
    });
  });

  return app;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  const app = createApp();
  app.listen(env.port, () => {
    console.log(`Nike Agentic Backend listening on http://localhost:${env.port}`);
  });
}
