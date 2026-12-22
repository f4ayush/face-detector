import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { IMAGE_STATUSES } from '@photo-validator/shared';
import { env } from '../config/env.js';
import { BadRequestError } from '../lib/errors.js';
import { parseOrThrow } from '../lib/validate.js';
import { batchEventHub, openSseStream } from '../realtime/sse.js';
import * as batchService from '../services/batch.service.js';
import * as uploadService from '../services/upload.service.js';
import * as batchRepo from '../repositories/batch.repo.js';
import { NotFoundError } from '../lib/errors.js';
import { uploadLimiter } from '../middleware/rateLimit.js';

const batchIdParams = z.object({ batchId: z.uuid() });

const listQuery = z.object({
  status: z.enum(IMAGE_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

/**
 * Files are buffered in memory: they are capped (MAX_UPLOAD_BYTES × MAX_FILES_PER_REQUEST),
 * must be sniffed before anything is written, and go straight to object storage, never to
 * local disk. Switch to a presigned direct-to-S3 flow if uploads outgrow API memory.
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES,
    files: env.MAX_FILES_PER_REQUEST,
    fields: 0,
    parts: env.MAX_FILES_PER_REQUEST + 1,
  },
});

export const batchesRouter = Router();

batchesRouter.post('/', async (_req, res) => {
  const batch = await batchService.createBatch();
  res.status(201).json(batch);
});

batchesRouter.get('/:batchId', async (req, res) => {
  const { batchId } = parseOrThrow(batchIdParams, req.params, 'batch id');
  res.json(await batchService.getBatch(batchId));
});

batchesRouter.get('/:batchId/images', async (req, res) => {
  const { batchId } = parseOrThrow(batchIdParams, req.params, 'batch id');
  const query = parseOrThrow(listQuery, req.query, 'query');
  res.json(await batchService.listImages({ batchId, ...query }));
});

batchesRouter.post('/:batchId/images', uploadLimiter, upload.array('files'), async (req, res) => {
  const { batchId } = parseOrThrow(batchIdParams, req.params, 'batch id');
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0)
    throw new BadRequestError('Attach at least one file in the "files" field.');
  const images = await uploadService.uploadFiles(batchId, files);
  res.status(202).json({ images });
});

batchesRouter.get('/:batchId/events', async (req: Request, res: Response) => {
  const { batchId } = parseOrThrow(batchIdParams, req.params, 'batch id');
  if (!(await batchRepo.findBatch(batchId))) throw new NotFoundError('Batch', batchId);

  openSseStream(res);
  const unsubscribe = await batchEventHub.subscribe(batchId, res);
  req.on('close', () => {
    unsubscribe();
    res.end();
  });
});
