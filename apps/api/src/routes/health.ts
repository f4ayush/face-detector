import { Router } from 'express';
import { ALLOWED_FORMATS, type ConfigResponse } from '@photo-validator/shared';
import { validationRules } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { checkBucket } from '../storage/storage.service.js';

export const healthRouter = Router();

/** Liveness: the process is up. */
healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

/** Readiness: dependencies reachable. */
healthRouter.get('/ready', async (_req, res) => {
  const [db, storage] = await Promise.allSettled([prisma.$queryRaw`SELECT 1`, checkBucket()]);
  const ok = db.status === 'fulfilled' && storage.status === 'fulfilled';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ready' : 'degraded',
    checks: {
      database: db.status === 'fulfilled' ? 'ok' : 'error',
      storage: storage.status === 'fulfilled' ? 'ok' : 'error',
    },
  });
});

/** Effective validation rules, so the UI shows exactly what the server enforces. */
healthRouter.get('/api/config', (_req, res) => {
  const body: ConfigResponse = { rules: validationRules, allowedFormats: ALLOWED_FORMATS };
  res.json(body);
});
