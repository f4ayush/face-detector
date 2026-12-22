import type { ErrorRequestHandler, RequestHandler } from 'express';
import { MulterError } from 'multer';
import { Prisma } from '@prisma/client';
import type { ApiErrorBody } from '@photo-validator/shared';
import { env } from '../config/env.js';
import { isHttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ApiErrorBody = {
    error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}` },
  };
  res.status(404).json(body);
};

/** Single place that turns any thrown error into the API's error envelope. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let status = 500;
  let body: ApiErrorBody = {
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' },
  };

  if (isHttpError(err)) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err instanceof MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    body = {
      error: {
        code: err.code,
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? `A file exceeds the ${Math.round(env.MAX_UPLOAD_BYTES / (1024 * 1024))} MB limit.`
            : err.code === 'LIMIT_FILE_COUNT'
              ? `At most ${env.MAX_FILES_PER_REQUEST} files per request.`
              : err.message,
      },
    };
  } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
    status = 404;
    body = { error: { code: 'NOT_FOUND', message: 'Resource not found.' } };
  } else if (err instanceof SyntaxError && 'body' in err) {
    status = 400;
    body = { error: { code: 'BAD_JSON', message: 'Request body is not valid JSON.' } };
  }

  if (status >= 500) {
    logger.error({ err, method: req.method, path: req.path }, 'unhandled error');
  } else {
    logger.debug({ status, code: body.error.code, path: req.path }, 'request failed');
  }

  if (res.headersSent) return;
  res.status(status).json(body);
};
