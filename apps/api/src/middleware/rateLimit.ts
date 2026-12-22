import { rateLimit } from 'express-rate-limit';
import { isTest } from '../config/env.js';

const common = {
  standardHeaders: 'draft-8' as const,
  legacyHeaders: false,
  skip: () => isTest,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, slow down.' } },
};

/** Generic API ceiling per client IP. */
export const apiLimiter = rateLimit({ ...common, windowMs: 60_000, limit: 300 });

/** Uploads are expensive (memory + storage + CPU in the worker); keep a tighter cap. */
export const uploadLimiter = rateLimit({ ...common, windowMs: 15 * 60_000, limit: 60 });
