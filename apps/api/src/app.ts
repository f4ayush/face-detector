import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { corsOrigins, isTest } from './config/env.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { batchesRouter } from './routes/batches.js';
import { healthRouter } from './routes/health.js';
import { imagesRouter } from './routes/images.js';

/** Build the Express app without binding a port, so tests can drive it with supertest. */
export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      // Allowed origins get CORS headers; anything else gets none, so the browser blocks the
      // cross-origin read. Requests without an Origin (same-origin, curl) are unaffected.
      origin: corsOrigins,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }),
  );
  if (!isTest) {
    app.use(
      pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/ready' },
      }),
    );
  }
  app.use(express.json({ limit: '64kb' }));
  app.use('/api', apiLimiter);

  app.use(healthRouter);
  app.use('/api/batches', batchesRouter);
  app.use('/api/images', imagesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
