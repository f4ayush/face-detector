import {
  FORMAT_EXTENSION,
  FORMAT_MIME,
  REJECTION_COPY,
  type ImageDto,
} from '@photo-validator/shared';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { ConflictError, NotFoundError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { sniffFormat } from '../processing/sniff.js';
import { enqueueValidation } from '../queue/boss.js';
import { publishBatchEvent } from '../realtime/notify.js';
import * as batchRepo from '../repositories/batch.repo.js';
import * as imageRepo from '../repositories/image.repo.js';
import { buildKey, putObject } from '../storage/storage.service.js';
import { toImageDto } from './image.mapper.js';

export interface IncomingFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Keep the display name harmless: strip path separators and control chars, cap length. */
function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'upload';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return (clean || 'upload').slice(0, 255);
}

/**
 * Accept a multipart batch of files. Each file becomes an Image row:
 *  - unreadable / disallowed formats and tiny files are recorded as REJECTED immediately and
 *    never touch object storage;
 *  - everything else is written to storage as-is and a validation job is queued.
 */
export async function uploadFiles(batchId: string, files: IncomingFile[]): Promise<ImageDto[]> {
  const batch = await batchRepo.findBatch(batchId);
  if (!batch) throw new NotFoundError('Batch', batchId);

  const existing = await imageRepo.countImagesInBatch(batchId);
  const remaining = env.MAX_IMAGES_PER_BATCH - existing;
  if (files.length > remaining) {
    throw new ConflictError(
      `This batch can hold ${env.MAX_IMAGES_PER_BATCH} images; ${Math.max(remaining, 0)} slot(s) left.`,
      { limit: env.MAX_IMAGES_PER_BATCH, existing, remaining: Math.max(remaining, 0) },
    );
  }

  // Files in one request are independent: process them concurrently.
  const results = await Promise.all(files.map((file) => ingestOne(batchId, file)));
  return results;
}

async function ingestOne(batchId: string, file: IncomingFile): Promise<ImageDto> {
  const originalFilename = sanitizeFilename(file.originalname);
  const originalMime = (file.mimetype || 'application/octet-stream').slice(0, 100);
  const format = await sniffFormat(file.buffer);

  if (!format) {
    const row = await imageRepo.createImage({
      batchId,
      status: 'REJECTED',
      originalFilename,
      originalMime,
      originalSizeBytes: file.size,
      rejectionReason: 'INVALID_FORMAT',
      rejectionDetail: REJECTION_COPY.INVALID_FORMAT.hint,
      checks: [{ name: 'format', passed: false, value: originalMime, threshold: 'jpeg|png|heic' }],
      processedAt: new Date(),
    });
    return toImageDto(row);
  }

  if (file.size < env.MIN_FILE_BYTES) {
    const row = await imageRepo.createImage({
      batchId,
      status: 'REJECTED',
      originalFilename,
      originalMime,
      originalSizeBytes: file.size,
      format,
      rejectionReason: 'TOO_SMALL',
      rejectionDetail: `${REJECTION_COPY.TOO_SMALL.hint} (${Math.round(file.size / 1024)} KB)`,
      checks: [
        { name: 'format', passed: true, value: format },
        { name: 'dimensions', passed: false, value: file.size, threshold: env.MIN_FILE_BYTES },
      ],
      processedAt: new Date(),
    });
    return toImageDto(row);
  }

  const imageId = randomUUID();
  const originalKey = buildKey(batchId, imageId, 'original', FORMAT_EXTENSION[format]);
  await putObject(originalKey, file.buffer, FORMAT_MIME[format]);

  const row = await imageRepo.createImage({
    id: imageId,
    batchId,
    status: 'UPLOADED',
    originalFilename,
    originalMime,
    originalSizeBytes: file.size,
    format,
    originalKey,
  });

  await enqueueValidation(row.id);
  await publishBatchEvent({ type: 'image_updated', batchId, imageId: row.id, status: row.status });
  logger.info({ imageId: row.id, batchId, format, bytes: file.size }, 'image uploaded and queued');
  return toImageDto(row);
}
